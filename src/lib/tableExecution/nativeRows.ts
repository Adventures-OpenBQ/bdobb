// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { groupIdentity } from '../widgetData/identity';
import { pivotValueKey, KEY_SEP } from '../pivotKeys';
import { collectSnapshot, INPUT_LIMIT } from '../linkedSql/transfer';
import { selectionSummary, selectedPartitions, selectPresentedRows } from './selection';
import type { SubsetBatch, ViewReady } from './types';
import { nativeHierarchy, type ChildPage, type Directory } from './nativeHierarchy';
import { pivotSummary, pivotPlan } from './pivotFrame';
import { columnFrame } from './columnFrame';
import { invoke } from '@tauri-apps/api/core';
import type { DatasetRow, WidgetDataset } from '../widgetData/types';
import { sameRevision, type LocalWorkerExecutor, type Revision, type TableDefinition } from './types';

type Apply = Parameters<LocalWorkerExecutor['applyModel']>;
type Packed = [string, string[], number];
type Filter = { index: number; min?: string; max?: string };
type Source = {
  handle: string;
  metadata: WidgetDataset;
  size: number;
  current: () => boolean;
};
type Link = { source: Source; upstream: Revision; filter?: Filter; count: number };
const links = new WeakMap<LocalWorkerExecutor, Link>();
const batch = 2048;
const request = <T>(op: string, args: object) => invoke<T>('polars_rows', { request: { op, ...args } });
const release = (handle: string) => void request('release', { handle }).catch(() => undefined);
const cancelled = () => new DOMException('Native source superseded', 'AbortError');

function snapshot(data: WidgetDataset) {
  const { columns, rows, completeness } = data;
  if (
    data.provenance.sourceKind === 'sql' ||
    completeness.kind !== 'complete' ||
    [completeness.acquiredRowCount, completeness.totalRowCount].some((n) => n !== undefined && n !== rows.length) ||
    !rows.length ||
    rows.length > 1_000_000 ||
    !columns.length ||
    columns.length > 64 ||
    rows.length * columns.length > 12_000_000 ||
    new Set(columns.map((c) => c.id)).size !== columns.length ||
    columns.some((c) => !['text', 'number'].includes(c.dtype ?? '') || c.sqlInteger || c.analytical || c.splitPath)
  )
    return;
  // Capture scalar references synchronously so caller mutations during upload cannot change a batch.
  const ids: string[] = [],
    fields = columns.map((): (string | number)[] => []);
  for (const row of rows) {
    if (
      typeof row.id !== 'string' ||
      !row.id ||
      Object.keys(row).some((k) => k !== 'id' && k !== 'values') ||
      Object.keys(row.values).length !== columns.length
    )
      return;
    ids.push(row.id);
    for (let i = 0; i < columns.length; i++) {
      const c = columns[i],
        value = row.values[c.id];
      if (!Object.hasOwn(row.values, c.id)) return;
      if (typeof value === 'number' && c.dtype === 'number' && Number.isFinite(value)) fields[i].push(value);
      else if (typeof value === 'string' && c.dtype === 'text') fields[i].push(value);
      else return;
    }
  }
  return { metadata: structuredClone({ ...data, rows: [] }) as WidgetDataset, ids, fields };
}

function rootFilter(def: TableDefinition, data: WidgetDataset): Filter | null | false {
  if (Object.keys(def.table).some((k) => k !== 'columnFilters')) return false;
  const filters = def.table.columnFilters;
  if (!filters?.length) return null;
  const { id, value } = filters[0];
  if (
    filters.length !== 1 ||
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).some((k) => k !== 'min' && k !== 'max')
  )
    return false;
  const index = data.columns.findIndex((c) => c.id === id && c.dtype === 'number');
  const { min, max } = value as { min?: number; max?: number };
  if (index < 0 || [min, max].some((v) => v !== undefined && !Number.isFinite(v))) return false;
  return { index, min: min?.toString(), max: max?.toString() };
}

function decode(data: WidgetDataset, rows: Packed[]): DatasetRow[] {
  // Native arrays have the source schema's order. Avoid a temporary
  // [key, value] tuple per field and the array holding them for every row.
  const columns = data.columns;
  return rows.map(([id, v]) => {
    const values: DatasetRow['values'] = {};
    for (let i = 0; i < columns.length; i++) {
      const column = columns[i];
      const value = column.dtype === 'number' ? Number(v[i]) : v[i];
      if (column.id === '__proto__') {
        Object.defineProperty(values, column.id, { value, enumerable: true, writable: true, configurable: true });
      } else values[column.id] = value;
    }
    return { id, values };
  });
}

export function linkedRows(parent: LocalWorkerExecutor, upstream: Revision, create: () => LocalWorkerExecutor) {
  const link = links.get(parent);
  if (!link || !sameRevision(upstream, link.upstream) || !link.source.current()) return;
  return ownedRows(create, link);
}

/** Rust owns all input columns. Workers shape only the collapsed group cells.
 * Any operation requiring detail uses a complete, revision-bound worker replay. */
export function ownedRows(create: () => LocalWorkerExecutor, link?: Link, fileWorker?: () => LocalWorkerExecutor): LocalWorkerExecutor {
  let worker = create(),
    epoch = 0,
    upload = 0,
    disposed = false,
    source = link?.source;
  let registered: number | undefined;
  let active: Apply | undefined, counts: Map<string, number> | undefined;
  let hierarchy: ReturnType<typeof nativeHierarchy> | undefined;
  let groupedReady: ViewReady | undefined;
  let selectionIndex: ReturnType<ReturnType<typeof nativeHierarchy>['selectionView']> | undefined;
  function currentSelection() {
    return (selectionIndex ??= hierarchy!.selectionView(active![1]));
  }
  function discardHierarchy() {
    if (hierarchy && source?.current())
      void request('dropHierarchy', { handle: source.handle, token: hierarchy.token }).catch(() => undefined);
    hierarchy = undefined;
    groupedReady = undefined;
    selectionIndex = undefined;
  }
  let totals: Record<string, number> | undefined;
  let hydration: Promise<Awaited<ReturnType<LocalWorkerExecutor['applyModel']>>> | undefined,
    full = false;
  function clear() {
    upload++;
    epoch++;
    links.delete(api);
    discardHierarchy();
    if (source && !link) release(source.handle);
    registered = undefined;
    source = undefined;
    active = undefined;
    counts = undefined;
    totals = undefined;
    hydration = undefined;
    full = false;
  }
  function check(ticket: number, signal: AbortSignal) {
    if (disposed || epoch !== ticket || signal.aborted || (source && !source.current())) throw cancelled();
  }
  function metadata(s: Source) {
    if (!link) return s.metadata;
    const { upstream: u } = link;
    const provenance = s.metadata.provenance;
    return {
      ...s.metadata,
      resultRevision: u.model,
      outputRevision: u.output,
      provenance: {
        ...provenance,
        presentation: { scope: 'presented' as const, rowCount: link.count, revision: u },
        lineage: [
          ...(provenance.lineage ?? []),
          { widgetId: u.widgetId, resultRevision: u.model, outputRevision: u.output },
        ],
      },
    };
  }
  async function hydrate(signal: AbortSignal) {
    if (!source || full) return;
    if (hydration) return hydration;
    const s = source,
      ticket = epoch,
      previous = active;
    if (!previous) throw cancelled();
    const work = async () => {
      const rows: DatasetRow[] = [];
      for (let offset = 0; offset < (link?.count ?? s.size); offset += batch) {
        check(ticket, signal);
        const page = await request<Packed[]>('page', {
          handle: s.handle,
          filter: link?.filter,
          offset,
          limit: batch,
        });
        rows.push(...decode(s.metadata, page));
      }
      check(ticket, signal);
      if (rows.length !== (link?.count ?? s.size)) throw Error('Incomplete native source');
      const next = create();
      try {
        await next.registerInput({ ...metadata(s), rows }, previous[2].input, signal);
        const replay: Apply = [...previous];
        replay[3] = signal;
        const ready = await next.applyModel(...replay);
        check(ticket, signal);
        worker.dispose();
        worker = next;
        discardHierarchy();
        full = true;
        return ready;
      } catch (error) {
        next.dispose();
        throw error;
      }
    };
    const pending = work();
    hydration = pending;
    try {
      return await pending;
    } finally {
      if (pending === hydration) hydration = undefined;
    }
  }
  async function activate(
    id: string,
    metadata: WidgetDataset,
    size: number,
    revision: number,
    ticket: number,
    signal: AbortSignal,
  ) {
    // A previous fallback may own a complete worker copy.
    worker.dispose();
    worker = create();
    const sample = await request<Packed[]>('page', { handle: id, offset: 0, limit: 1 });
    check(ticket, signal);
    await worker.registerInput({ ...metadata, rows: decode(metadata, sample) }, revision, signal);
    check(ticket, signal);
    registered = revision;
    source = { handle: id, metadata, size, current: () => source?.handle === id && !disposed };
  }
  // The SQL contract still materializes its charged result. Stream from the
  // native source directly so no duplicate worker registration is required.
  async function* rawSnapshot(revision: Revision, signal: AbortSignal): AsyncGenerator<SubsetBatch> {
    const ticket = epoch,
      s = source!,
      data = metadata(s),
      tree = hierarchy;
    const filter = links.get(api)?.filter;
    const size = link?.count ?? s.size;
    const selected = tree && active![1].kind !== 'none' ? selectedPartitions(currentSelection()) : undefined;
    const choice = active![1];
    const flat = !tree && choice.kind !== 'none' && active![0].table.pivot;
    const ids = new Set(
      choice.kind === 'explicit' ? choice.ids : choice.kind === 'allMatching' ? choice.excludedIds : [],
    );
    const transferId = crypto.randomUUID();
    for (let offset = 0, sequence = 0; offset < size || !sequence; offset += 1024, sequence++) {
      check(ticket, signal);
      const packed = await request<Packed[]>('page', { handle: s.handle, filter: link?.filter, offset, limit: 1024 });
      check(ticket, signal);
      const rows = decode(data, packed);
      if (rows.length !== Math.min(size - offset, 1024)) throw Error('Incomplete native SQL page');
      const masks = rows.map((row) => {
        if (filter) {
          const value = Number(row.values[data.columns[filter.index].id]);
          if (
            (filter.min !== undefined && value < Number(filter.min)) ||
            (filter.max !== undefined && value > Number(filter.max))
          )
            return 0;
        }
        if (flat) {
          const field = flat.grouping[0];
          const id = groupIdentity(pivotValueKey(row.values[field]), JSON.stringify([[field, 'native']]));
          return ids.has(id) === (choice.kind === 'explicit') ? 3 : 1;
        }
        return tree && selected?.has(tree.key(tree.fields.map((k) => String(row.values[k])))) ? 3 : 1;
      });
      yield {
        kind: 'subset',
        revision,
        requestId: transferId,
        transferId,
        sequence,
        rows,
        masks,
        inputCount: size,
        final: offset + 1024 >= size,
        completeness: data.completeness,
        diagnostics: data.diagnostics ?? [],
        ...(sequence ? {} : { columns: data.columns, provenance: data.provenance, freshness: data.freshness }),
      };
    }
  }
  async function* nestedPresentation(
    revision: Revision,
    signal: AbortSignal,
    ignoreSelection = false,
  ): AsyncGenerator<SubsetBatch> {
    const ticket = epoch,
      tree = hierarchy!,
      ready = groupedReady!,
      data = metadata(source!);
    const selection = ignoreSelection ? { kind: 'none' as const } : active![1];
    const chosen =
      selection.kind === 'none'
        ? undefined
        : new Set(selectPresentedRows(currentSelection(), selection).map((row) => row.id));
    const count = chosen?.size ?? tree.count;
    const transferId = crypto.randomUUID();
    async function* read(groupPath: string[]): AsyncGenerator<DatasetRow> {
      for (let offset = 0; ; offset += 512) {
        check(ticket, signal);
        const page = await api.rows(revision, { groupPath, offset, limit: 512 }, signal);
        check(ticket, signal);
        for (const [i, row] of page.rows.entries()) {
          if (chosen?.has(row.id) ?? groupPath.length + 1 === tree.fields.length) yield row;
          else if (groupPath.length + 1 < tree.fields.length) yield* read(page.groups[i].path);
        }
        if (offset + 512 >= page.siblingCount) break;
      }
    }
    let rows: DatasetRow[] = [],
      sequence = 0,
      seen = 0;
    const next = (final: boolean): SubsetBatch => ({
      kind: 'subset',
      requestId: transferId,
      revision,
      transferId,
      completeness: ready.completeness,
      diagnostics: ready.diagnostics,
      rows,
      final,
      ...(sequence
        ? {}
        : {
            columns: ready.columns,
            provenance: {
              ...data.provenance,
              inputMayContainAggregates: true,
              presentation: { scope: 'presented' as const, revision, rowCount: count },
            },
            freshness: data.freshness,
          }),
      sequence: sequence++,
    });
    for await (const row of read([])) {
      if (rows.length === 512) {
        yield next(false);
        rows = [];
      }
      rows.push(row);
      seen++;
    }
    check(ticket, signal);
    if (seen !== count) throw Error('Incomplete hierarchy presentation');
    yield next(true);
  }
  const api: LocalWorkerExecutor = {
    dispose() {
      disposed = true;
      clear();
      worker.dispose();
    },
    importFile(...args) {
      clear();
      link = undefined;
      // Keep the existing parser, fiscal relabelling and full file in the
      // worker. Only an eligible projection can cross the native bridge.
      if (fileWorker && !disposed) {
        worker.dispose();
        worker = fileWorker();
      }
      return worker.importFile(...args);
    },
    async prepareCsv(input, signal) {
      const generation = ++upload;
      const previous = input.revalidate && !link ? source : undefined;
      const current = () => {
        if (signal.aborted || generation !== upload || disposed || (previous && source !== previous)) throw cancelled();
      };
      current();
      const { size } = input;
      const metadata: WidgetDataset = structuredClone({ ...input.metadata, rows: [] });
      const { columns, completeness } = metadata;
      const names = columns.map((c) => c.id);
      if (
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > 1_000_000 ||
        !columns.length ||
        columns.length > 64 ||
        columns.length * size > 12_000_000 ||
        metadata.provenance.sourceKind === 'sql' ||
        completeness.kind !== 'complete' ||
        [completeness.totalRowCount, completeness.acquiredRowCount].some((n) => n !== undefined && n !== size) ||
        new Set(names).size !== columns.length ||
        names.some((n) => !n || n === 'id') ||
        columns.some((c) => c.sqlInteger || c.analytical || c.splitPath || !['text', 'number'].includes(c.dtype ?? ''))
      )
        throw Error('Invalid native CSV schema');
      const handle = await request<string>('begin', { numeric: columns.map((c) => c.dtype === 'number'), size });
      let pending = true;
      const dispose = () => {
        if (pending) release(handle);
        pending = false;
      };
      signal.addEventListener('abort', dispose, { once: true });
      try {
        current();
        if ((await input.load(handle, names, signal, previous?.handle)) !== size)
          throw Error('Incomplete native upload');
        current();
        if ((await request<number>('finish', { handle })) !== size) throw Error('Incomplete native registration');
        current();
        const unchanged =
          !!previous &&
          previous.size === size &&
          JSON.stringify(previous.metadata) === JSON.stringify(metadata) &&
          (await request<number>('sameSource', { handle, previous: previous.handle })) === 1;
        current();
        return {
          unchanged,
          dispose,
          async commit(revision, activation) {
            current();
            if (!pending || activation.aborted) throw cancelled();
            clear();
            link = undefined;
            await activate(handle, metadata, size, revision, epoch, activation);
            pending = false;
          },
        };
      } catch (error) {
        dispose();
        throw error;
      } finally {
        signal.removeEventListener('abort', dispose);
      }
    },
    async registerCsv(input, revision, signal) {
      const preparing = api.prepareCsv!(input, signal);
      const generation = upload;
      const prepared = await preparing.catch((error) => {
        if (!signal.aborted && generation === upload) clear();
        throw error;
      });
      try {
        await prepared.commit(revision, signal);
      } finally {
        prepared.dispose();
      }
    },
    async registerInput(data, revision, signal) {
      clear();
      link = undefined;
      const ticket = epoch;
      check(ticket, signal);
      const packed = snapshot(data);
      if (!packed) return worker.registerInput(data, revision, signal);
      const { metadata, ids, fields } = packed;
      let handle: string | undefined;
      try {
        handle = await request<string>('begin', {
          numeric: metadata.columns.map((c) => c.dtype === 'number'),
          size: ids.length,
        });
        if (import.meta.env.VITE_NATIVE_BINARY === '1') {
          for (let offset = 0; offset < ids.length; ) {
            check(ticket, signal);
            const { bytes, count } = columnFrame(handle, offset, ids, fields);
            if ((await invoke<number>('polars_columns', bytes)) !== offset + count)
              throw Error('Column acknowledgement mismatch');
            offset += count;
          }
        } else
          for (let offset = 0; offset < ids.length; offset += batch) {
            check(ticket, signal);
            const end = offset + batch;
            await request('append', {
              handle,
              offset,
              ids: ids.slice(offset, end),
              columns: fields.map((c) =>
                c.slice(offset, end).map((value) => (Object.is(value, -0) ? '-0' : String(value))),
              ),
            });
          }
        if ((await request<number>('finish', { handle })) !== ids.length) throw Error('Incomplete native registration');
        check(ticket, signal);
        const id = handle;

        await activate(id, metadata, ids.length, revision, ticket, signal);
      } catch {
        if (handle) release(handle);
        check(ticket, signal);
        const rows = ids.map((id, j) => ({
          id,
          values: Object.fromEntries(metadata.columns.map((c, i) => [c.id, fields[i][j]])),
        }));
        await worker.registerInput({ ...metadata, rows }, revision, signal);
      }
    },
    async applyModel(...args) {
      const [def, selection, rev, signal] = args;
      const ticket = ++epoch;
      links.delete(api);
      discardHierarchy();
      counts = undefined;
      totals = undefined;
      hydration = undefined;
      check(ticket, signal);
      if (!source || full) return worker.applyModel(...args);
      if (registered !== undefined && rev.input !== registered) throw Error('Native source revision mismatch');
      registered = rev.input;
      active = [
        structuredClone(def),
        structuredClone(selection),
        { ...rev },
        signal,
        args[4],
        args[5],
        structuredClone(args[6]),
        structuredClone(args[7]),
      ];
      const s = source,
        data = metadata(s),
        handle = s.handle;
      const simple =
        (selection.kind === 'none' || (!!link && !!def.table.pivot?.enabled)) &&
        !def.search &&
        def.analytical === undefined &&
        !Object.keys(args[7] ?? {}).length;
      const filter = simple && !link ? rootFilter(def, data) : false;
      const group = simple && link ? pivotPlan(def, data) : undefined;
      if (filter !== false) {
        const count = await request<number>('count', { handle, filter });
        check(ticket, signal);
        const ready = await worker.applyModel(...args);
        check(ticket, signal);
        links.set(api, { source: s, upstream: { ...rev }, filter: filter ?? undefined, count });
        return { ...ready, topLevelCount: count };
      }
      if (group && link) {
        const grouping = def.table.pivot!.grouping;
        const nested = grouping.length >= 2;
        const splitKey = group.keys[grouping.length];
        const params = { handle, filter: link.filter, ...group };
        if (nested) {
          const directory =
            import.meta.env.VITE_NATIVE_BINARY === '1' && worker.registerPivotFrame
              ? await request<Directory>('hierarchy', {
                  ...params,
                  keys: group.keys.slice(0, grouping.length),
                  split: splitKey,
                }).catch(() => undefined)
              : undefined;
          if (!directory) {
            const ready = await hydrate(signal);
            check(ticket, signal);
            if (!ready) throw cancelled();
            return ready;
          }
          try {
            check(ticket, signal);
            hierarchy = nativeHierarchy(
              directory,
              [...grouping],
              group.measures.map((m) => data.columns[m.index].id),
              splitKey !== undefined,
            );
          } catch (error) {
            void request('dropHierarchy', { handle, token: directory.token }).catch(() => undefined);
            throw error;
          }
          // Compute parents independently in source order for exact weighted means and totals.
          params.keys = splitKey === undefined ? [group.keys[0]] : [group.keys[0], splitKey];
        }
        let summary: { totals: Packed[]; counts?: Map<string, number> } | undefined;
        if (import.meta.env.VITE_NATIVE_BINARY === '1' && worker.registerPivotFrame) {
          const reload = () => invoke<ArrayBuffer>('polars_pivot_frame', { request: { op: 'aggregate', ...params } });
          const frame = await reload().catch(() => undefined);
          check(ticket, signal);
          if (frame) {
            summary = pivotSummary(frame, data, params.keys);
            await worker.registerPivotFrame(data, frame, reload, rev.input, signal);
          }
        }
        if (!summary && !nested) {
          // Older hosts and custom executors retain the existing wire format.
          let pivot = await request<{ cells: Packed[]; totals: Packed[] }>('aggregate', params).catch(() => undefined);
          check(ticket, signal);
          if (pivot) {
            const nextCounts = group.keys.length === 1 ? new Map<string, number>() : undefined;
            if (nextCounts) {
              for (const [, values, n] of pivot.cells) nextCounts.set(values[group.keys[0]], n);
            }
            summary = { totals: pivot.totals, counts: nextCounts };
            const rows = decode(data, pivot.cells);
            pivot = undefined;
            if (worker.registerOwnedRows) await worker.registerOwnedRows(data, rows, rev.input, signal);
            else await worker.registerInput({ ...data, rows }, rev.input, signal);
          }
        }
        if (summary) {
          const split = params.keys[1];
          const rollup = new Map(summary.totals.map(([, v]) => [v[split], v]));
          check(ticket, signal);
          const model: Apply = [...args];
          if (nested) model[1] = { kind: 'none' };
          const ready = await worker.applyModel(...model);
          check(ticket, signal);
          totals = Object.fromEntries(
            ready.columns.flatMap((c) => {
              const index = data.columns.findIndex((col) => col.id === (c.sourceBindingId ?? c.id));
              if (!group.measures.some((m) => m.index === index)) return [];
              const row = rollup.get(c.splitPath?.[0].value as string);
              return row ? [[c.id, Number(row[index])]] : [];
            }),
          );
          groupedReady = ready;
          if (!hierarchy && ready.selection) active[1] = structuredClone(ready.selection);
          if (hierarchy) {
            if (selection.kind !== 'none') {
              const index = currentSelection();
              const known = new Set([
                ...index.selectionHierarchy.keys(),
                ...index.selectionEligibleRows.map((r) => r.id),
              ]);
              const kept = (ids: string[]) =>
                [...new Set(ids)].filter(
                  (id) =>
                    known.has(id) ||
                    (args[4] === false &&
                      !args[6]?.includes(id) &&
                      id.startsWith('["group",' + JSON.stringify(ready.selectionNamespace) + ',')),
                );
              if (selection.kind === 'explicit') {
                const ids = kept(selection.ids);
                const covered = new Set(ids.flatMap((id) => index.selectionHierarchy.get(id) ?? []));
                index.selection = ids.length
                  ? { kind: 'explicit', ids: ids.filter((id) => !covered.has(id)) }
                  : { kind: 'none' };
              } else index.selection = { kind: 'allMatching', excludedIds: kept(selection.excludedIds) };
              active[1] = index.selection;
              ready.selection = structuredClone(index.selection);
            }
          }
          counts = hierarchy
            ? new Map(Array.from(hierarchy.parents, ([key, children]) => [key, children.length]))
            : summary.counts;
          return ready;
        }
      }
      const ready = await hydrate(signal);
      check(ticket, signal);
      if (!ready) throw cancelled();
      return ready;
    },
    async rows(...args) {
      const [rev, r, signal, mode] = args;
      const root = links.get(api);
      if (
        source &&
        !full &&
        active &&
        sameRevision(active[2], rev) &&
        (!r.groupPath.length || hierarchy || (counts && groupedReady && r.groupPath.length === 1)) &&
        r.limit > 0 &&
        r.limit <= batch &&
        r.offset >= 0 &&
        Number.isSafeInteger(r.offset) &&
        Number.isSafeInteger(r.limit)
      ) {
        const ticket = epoch;
        check(ticket, signal);
        const tree = hierarchy;
        // Obtain a validated response envelope without hydrating detail rows.
        const response = r.groupPath.length
          ? await worker.rows(rev, { offset: r.offset, limit: 1, groupPath: [] }, signal, mode)
          : await worker.rows(...args);
        check(ticket, signal);
        if (tree && response.selection) response.selection.eligibleCount = tree.count;
        if (r.groupPath.length) {
          const fields = active[0].table.pivot!.grouping;
          let path = tree?.detail(r.groupPath);
          if (!tree) {
            const [tag, signature, raw] = JSON.parse(r.groupPath[0]);
            const text = JSON.parse(raw)[1] ?? '';
            if (
              tag !== 'group' ||
              signature !== JSON.stringify([[fields[0], 'native']]) ||
              !counts?.has(text) ||
              groupIdentity(pivotValueKey(text), signature) !== r.groupPath[0]
            )
              throw Error('Unknown group');
            path = [text];
          }
          if (path) {
            const detail = await request<{ rows: Packed[]; count: number }>('detail', {
              handle: source.handle,
              filter: link?.filter,
              offset: r.offset,
              limit: r.limit,
              path: path.map((text, i) => [source!.metadata.columns.findIndex((c) => c.id === fields[i]), text]),
            });
            check(ticket, signal);
            const shown = new Set(groupedReady!.columns.map((c) => c.id));
            response.groupPath = [...r.groupPath];
            response.groups = [];
            response.siblingCount = detail.count;
            response.rows = decode(source.metadata, detail.rows).map((row) => ({
              id: row.id,
              values:
                mode === 'headings'
                  ? {}
                  : Object.fromEntries(Object.entries(row.values).filter(([id]) => shown.has(id))),
            }));
            if (response.selection)
              response.selection.rows = response.rows.map((row) => ({
                rowId: row.id,
                selectable: false,
                checked: false,
                indeterminate: false,
              }));
            return response;
          }
          if (!tree) throw Error('Unknown group');
          const indices = tree.page(r);
          const requested = tree.cellsFor(indices);
          const cells: ChildPage = { values: [] };
          for (let i = 0; i < requested.length; i += batch) {
            const part = await request<ChildPage>('children', {
              handle: source.handle,
              token: tree.token,
              indices: requested.slice(i, i + batch),
            });
            check(ticket, signal);
            cells.values.push(...part.values);
          }
          tree.project(response, r, indices, cells, mode === 'headings');
          if (active[1].kind !== 'none' && mode !== 'headings')
            response.selection = selectionSummary(
              currentSelection(),
              { kind: 'summary' },
              response.rows.map((row) => row.id),
            );
          return response;
        }
        if (root) {
          const page = await request<Packed[]>('page', {
            handle: source.handle,
            filter: root.filter,
            offset: r.offset,
            limit: r.limit,
          });
          check(ticket, signal);
          const rows = decode(source.metadata, page);
          if (mode === 'headings') for (const row of rows) row.values = {};
          return {
            ...response,
            rows,
            siblingCount: root.count,
            selection: response.selection && {
              ...response.selection,
              eligibleCount: root.count,
              rows: rows.map((row) => ({ rowId: row.id, selectable: true, checked: false, indeterminate: false })),
            },
          };
        }
        check(ticket, signal);
        if (tree && active[1].kind !== 'none' && mode !== 'headings')
          response.selection = selectionSummary(
            currentSelection(),
            { kind: 'summary' },
            response.rows.map((row) => row.id),
          );
        if (counts)
          response.groups.forEach((g, i) => {
            g.childCount = counts!.get(String(response.rows[i].groupPath?.[0].value ?? '')) ?? g.childCount;
          });
        return response;
      }
      await hydrate(signal);
      return worker.rows(...args);
    },
    async inputSchema(signal) {
      return worker.inputSchema!(signal);
    },
    async previewDefinition(...args) {
      await hydrate(args[2]);
      return worker.previewDefinition!(...args);
    },
    async identityWitness(...args) {
      const [rev, path, ids, signal] = args;
      const target = path[1];
      const pivot = target?.table.pivot;
      if (
        source &&
        !full &&
        !link &&
        links.has(api) &&
        active &&
        sameRevision(active[2], rev) &&
        path.length === 2 &&
        !path[0].table.pivot?.enabled &&
        !path[0].analytical &&
        !target.analytical &&
        !source.metadata.provenance.inputMayContainAggregates &&
        pivot &&
        pivotPlan(target, source.metadata) &&
        [...pivot.grouping, ...pivot.split].every(
          (id) =>
            !path[0].table.hidden?.includes(id) &&
            source!.metadata.columns.some(
              (c) =>
                c.id === id &&
                !c.measureId &&
                !c.sourceBindingId &&
                !c.aggregation &&
                (!c.sourceFieldId || c.sourceFieldId === id),
            ),
        )
      ) {
        const ticket = epoch,
          handle = source.handle;
        const envelope = await worker.identityWitness(rev, path, [], signal);
        check(ticket, signal);
        const signature = JSON.stringify(pivot.grouping.map((k) => [k, 'native']));
        const keys = pivot.grouping.map((k) => source!.metadata.columns.findIndex((c) => c.id === k));
        const identities: typeof envelope.identities = [];
        const paths: string[][] = [],
          slots: number[] = [];
        for (const id of new Set(ids)) {
          let texts: string[];
          try {
            const [tag, ns, raw] = JSON.parse(id);
            texts = raw.split(KEY_SEP).map((part: string) => JSON.parse(part)[1] ?? '');
            if (
              tag !== 'group' ||
              ns !== signature ||
              texts.length > keys.length ||
              !texts.every((v) => typeof v === 'string') ||
              groupIdentity(texts.map(pivotValueKey).join(KEY_SEP), signature) !== id
            )
              throw Error();
          } catch {
            identities.push({ id, state: 'unknown' });
            continue;
          }
          paths.push(texts);
          slots.push(identities.length);
          identities.push({ id, state: 'unknown' });
        }
        if (paths.length) {
          const answer = await request<{ present: boolean[] }>('witness', { handle, keys, paths });
          check(ticket, signal);
          if (answer.present.length !== slots.length || !answer.present.every((v) => typeof v === 'boolean'))
            throw Error('Incomplete native witness');
          slots.forEach((slot, i) => (identities[slot].state = answer.present[i] ? 'present' : 'absent'));
        }
        return { ...envelope, identities };
      }
      await hydrate(args[3]);
      return worker.identityWitness(...args);
    },
    async selection(...args) {
      if (!hierarchy && totals && !full && active && sameRevision(active[2], args[0])) return worker.selection(...args);
      if (hierarchy && active && !full && sameRevision(active[2], args[0])) {
        const ticket = epoch;
        const envelope = await worker.selection(args[0], { kind: 'summary' }, [], args[3]);
        check(ticket, args[3]);
        return { ...envelope, ...structuredClone(selectionSummary(currentSelection(), args[1], args[2])) };
      }
      await hydrate(args[3]);
      return worker.selection(...args);
    },
    async facets(...args) {
      await hydrate(args[2]);
      return worker.facets(...args);
    },
    async totals(...args) {
      // The admitted flat definition has no aggregation functions.
      if (!full && links.has(api) && active && sameRevision(active[2], args[0])) return worker.totals(...args);
      if (!full && totals && active && sameRevision(active[2], args[0])) {
        const ticket = epoch;
        const result = await worker.totals(...args);
        check(ticket, args[1]);
        return { ...result, values: { ...totals } };
      }
      await hydrate(args[1]);
      return worker.totals(...args);
    },
    async chartData(...args) {
      await hydrate(args[2]);
      return worker.chartData(...args);
    },
    async inspect(...args) {
      await hydrate(args[2]);
      return worker.inspect!(...args);
    },
    async bindFormula(...args) {
      await hydrate(args[2]);
      return worker.bindFormula!(...args);
    },
    async memberDomain(...args) {
      await hydrate(args[2]);
      return worker.memberDomain!(...args);
    },
    async sqlSnapshot(...args) {
      const [rev, presented, signal, charge] = args;
      if (
        source &&
        !full &&
        active &&
        sameRevision(active[2], rev) &&
        (hierarchy || totals || (!presented && links.has(api)))
      ) {
        const ticket = epoch,
          revision = { ...rev };
        check(ticket, signal);
        const minimum = await request<number>('sqlBytes', { handle: source.handle, filter: link?.filter });
        check(ticket, signal);
        if (!Number.isSafeInteger(minimum) || minimum < 0 || minimum > INPUT_LIMIT) throw Error('SQL_INPUT_BYTES');
        const result = await collectSnapshot(
          revision,
          rawSnapshot(revision, signal),
          presented
            ? hierarchy
              ? nestedPresentation(revision, signal)
              : worker.presented(revision, signal)
            : undefined,
          signal,
          charge,
        );
        check(ticket, signal);
        return result;
      }
      await hydrate(args[2]);
      return worker.sqlSnapshot!(...args);
    },
    async *presented(...args) {
      if (!args[3] && hierarchy && !full && active && sameRevision(active[2], args[0])) {
        yield* nestedPresentation(args[0], args[1], args[2]);
        return;
      }
      if (!args[3] && totals && !full && active && sameRevision(active[2], args[0])) {
        yield* worker.presented(...args);
        return;
      }
      await hydrate(args[1]);
      yield* worker.presented(...args);
    },
    async *sourceRows(...args) {
      await hydrate(args[1]);
      yield* worker.sourceRows!(...args);
    },
  };
  return api;
}
