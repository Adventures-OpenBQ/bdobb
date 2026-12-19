// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { logError } from "../lib/logger";
import { linkedRows, ownedRows } from '../lib/tableExecution/nativeRows';
import { sameRevision } from '../lib/tableExecution/types';
import { runPinned, SqlInputError } from '../lib/linkedSql/coordinator';
import type { SqlExecutor, SqlPreview } from '../lib/linkedSql/executor';
import { backendResultScope, currentBackendScope, onBackendChange, type BackendScope, commitReview, deriveAuthority, grant, onRevoke, requireAccess, revoke, revokeAll, revokePublication } from '../lib/linkedSql/trust';
import { parentIds, type SqlDefinition } from '../lib/linkedSql/model';
import { acquisitionConfiguration, acquisitionParams } from '../lib/widgetData/sources';
import { filterDateContext, resolveDateFilters } from "../lib/dateFilters";
import {categoryRecipe} from '../lib/tableModel/categories';
import { resolvePivotParams,composePivotParams,type PivotGroupCandidate } from '../lib/pivotParamGroups';
import { useDashboardStore } from './dashboardStore';
import { validateTableModel as validateAnalyticalModel } from '../lib/tableModel/validation';
import { activeRuntimeKeys, validateRuntimeParams, type RuntimeParams } from '../lib/tableExecution/runtimeParams';
import { validateLinkedBindings } from '../lib/tableModel/linkedBindings';
import type { TableCommitGuard } from './dashboardStore';
import type { Dashboard, DashboardCard, PivotConfig, TableSort, TableSpec } from '../lib/types';
import { isUnboundLinkedTable, fitsTableWorker, isBackendTable, isManagedTable, isWorkerTableProducer } from "../lib/tableExecution/eligibility";
import { isRecord } from '../lib/isRecord';
import { datasetFromRows } from "../lib/localTableData";
import { tableColumns, tableRows } from "../lib/tableColumns";
import { useWidgetRegistryStore } from "./widgetRegistryStore";
import { BUILTIN_BACKEND_ID, isLinkedMetricCard, LOCAL_TABLE_ID } from '../lib/builtins';
import { readLocalFile } from '../lib/localFiles';
import { DependencyGraph, validateGraph } from '../lib/widgetData/graph';
import type { SourceAdapter } from '../lib/widgetData/source';
import type { ExecutionProvider, ProviderSession, PreparedCsv, LocalWorkerExecutor, TableDefinition, SelectionSpec, Revision, ViewReady } from '../lib/tableExecution/types';
import { ExecutionProtocolError, validateTableModel } from '../lib/tableExecution/validation';
import { createManagedTableProvider, createTableProvider, resolveTableEngine, type TableEngine } from '../lib/tableExecution/rust/providerFactory';
import { useBackendsStore } from './backendsStore';
import { statementYearEnds } from '../hooks/useStatementYearEnds';
import { tableExecutorAdapter } from '../lib/tableExecution/rust/providerContract';
import { beginSubset, appendSubset, commitSubset } from '../lib/tableExecution/subsetTransfer';
import { until } from '../lib/tableExecution/workerClient';
/** Declarative model equality ignores object key insertion order. */
function sameConfig(a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (seen.get(a) === b) return true;
  seen.set(a, b);
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameConfig(left[key], right[key], seen));
}
export type ViewState = {
  status: 'pending' | 'ready' | 'empty' | 'updating' | 'blocked' | 'failed' | 'unavailable';
  requested: Revision;
  sqlRevisions?: Revision[];
  sqlCompletedAt?: number;
  active?: Revision;
  /** Exact producer revision used by this completed linked result (charts mirror it). */
  sourceRevision?: Revision;
  ready?: ViewReady;
  definition: TableDefinition;
  selection: SelectionSpec;
  stale: boolean;
  error?: string;
};
type Node = {
  edit?: number;
  waitingForSqlInput?: Node;
  inputScope?: BackendScope;
  awaitingBackend?: boolean;
  card: DashboardCard;
  runtimeParams: RuntimeParams;
  groupCandidates: readonly PivotGroupCandidate[];
  groupDiagnostics:{key:string;message:string}[];
  view: ViewState;
  executor?: LocalWorkerExecutor;
  managed?: ProviderSession;
  managedOwners?: Map<LocalWorkerExecutor, { retire: () => void; dispose: () => void }>;
  acquired: boolean;
  incomingColumns?: import('../lib/widgetData/types').DatasetColumn[];
  sourceRevision?: Revision;
  controller?: AbortController;
  probe?: AbortController;
  acquisition?: { controller: AbortController; promise: Promise<void> };
  version: number;
  promise?: Promise<void>;
};
type Runtime = {
  stopTrust?: () => void;
  nodes: Map<string, Node>;
  dependencies: DependencyGraph;
  malformed: Set<string>;
  seen: Set<string>;
  invalid?: string;
  groups?:Dashboard['groups'];
  groupsDisabled?:boolean;
  /** The dashboard's exchange: whose calendar a date filter's `bd` steps on. */
  exchange?: string;
  leases: number;
  jobs: Set<Promise<void>>;
};
export type ExecutionDependencies = {
  sqlExecutor?: SqlExecutor;
  sqlAccess?: {
    canRead: (dashboardId: string, card: DashboardCard, field: string) => boolean;
    subscribe: (listener: () => void) => () => void;
  };
  liveDashboard?: (id: string) => Dashboard | undefined;
  viewerAuthority?: {isViewer:()=>boolean;subscribe:(listener:()=>void)=>()=>void};
  managedProvider?: (card: DashboardCard) => ExecutionProvider;
  executor?: (id: string) => LocalWorkerExecutor;
  engine?: TableEngine;
  source?: (card: DashboardCard, dashboardId: string) => SourceAdapter | undefined;
  reconcileSelection?: (dashboardId: string, widgetId: string, definition: TableDefinition, selection: SelectionSpec, guard: TableCommitGuard) => Promise<boolean>;
};
/**
 * The rows each backend table card fetched, handed over by its WidgetCard so
 * the worker never fetches a second time. `ready` settles on the first rows.
 */
type BackendRows = { retired?: boolean; scope?: BackendScope; data?: unknown; finishLabels?: () => Promise<unknown>; ready: Promise<void>; resolve: () => void;
  // A translated AG Grid card hands these over WITH its rows: the spec the
  // worker builds its dataset from, and a starting pivot/sorting that apply
  // only while the card has none of its own.
  spec?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[] };
// Associate a detached runtime card with its own dashboard's row handoff.
const backendInputs = new WeakMap<DashboardCard, Map<string, BackendRows>>();
function bindBackendInput(card: DashboardCard, dashboardId: string, entry: BackendRows) {
  let inputs = backendInputs.get(card);
  if (!inputs) { inputs = new Map(); backendInputs.set(card, inputs); }
  inputs.set(dashboardId, entry);
}
const rowKey = (dashboard: string, id: string) => JSON.stringify([dashboard, id]);
function rowsEntry(backendRows: Map<string, BackendRows>, id: string) {
  let entry = backendRows.get(id);
  if (!entry) {
    let resolve!: () => void;
    const ready = new Promise<void>(r => { resolve = r; });
    entry = { ready, resolve };
    backendRows.set(id, entry);
  }
  return entry;
}
/**
 * A backend table the user never hid columns on hides its `hide: true`
 * columns, as TableRenderer's hiddenFields does in-thread. The spec is passed
 * in (the registry's for an ordinary table, the AG translator's carried spec
 * for a translated widget) so a translated card hides its translated columns.
 */
function defaultHidden(card: DashboardCard, table: TableDefinition['table'], spec: TableSpec | undefined): TableDefinition['table'] {
  if (table.hidden || !isBackendTable(card)) return table;
  const hidden = spec?.columns?.filter(c => c.hide === true).map(c => c.field) ?? [];
  return hidden.length ? { ...table, hidden } : table;
}
/**
 * The AG response's suggested pivot/sorting as a DEFAULT, exactly as
 * defaultHidden fills hidden columns: applied only while the card supplies
 * none of its own, so it is never persisted to the card, the user's own
 * choice always wins, and Reset table re-reads it. Only the AG types reach
 * here with a suggestion; an ordinary table's entry carries none.
 */
function defaultPivot(card: DashboardCard, table: TableDefinition['table'], suggestion: PivotConfig | undefined): TableDefinition['table'] {
  if (table.pivot || !suggestion || !isBackendTable(card)) return table;
  return { ...table, pivot: suggestion };
}
function defaultSorting(card: DashboardCard, table: TableDefinition['table'], suggestion: TableSort[] | undefined): TableDefinition['table'] {
  if (table.sorting || !suggestion || !isBackendTable(card)) return table;
  return { ...table, sorting: suggestion };
}
/**
 * The view definition a backend table's worker runs: the card's stored
 * definition with hidden columns, a starting pivot and a starting sort
 * defaulted from the carried AG suggestion (the registry spec otherwise).
 * Built the same way whether a definition is first created in syncDashboard
 * or rebuilt in setBackendRows once the suggestion arrives with the rows.
 */
function buildDefinition(card: DashboardCard, entry?: BackendRows): TableDefinition {
  const base = card.table ?? card.tableDefinition?.table ?? {};
  const rest = card.tableDefinition ?? { search: '' };
  if (!isBackendTable(card)) return { ...rest, table: base };
  const spec = entry?.spec ?? useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.table;
  return { ...rest, table: defaultSorting(card, defaultPivot(card, defaultHidden(card, base, spec), entry?.pivot), entry?.sorting) };
}
// V5 also accepts bare arrays for ordinary tables. A SQL source requires
// explicit evidence that the provider delivered the entire requested input.
const receiptFields = new Set(['interval', 'start_date', 'end_date', 'symbol', 'currency', 'unit', 'date',
  'fund_symbol', 'etf_kind', 'weight_basis', 'holdings_coverage', 'as_of', 'retrieved_at']);
function completeBackendSnapshot(data: unknown) {
  return isRecord(data) && data.completeness === 'complete' && !!tableRows(data.rows)
    && Object.keys(data).every(key => ['rows', 'receipt', 'completeness'].includes(key))
    && isRecord(data.receipt) && Object.keys(data.receipt).length > 0
    && Object.entries(data.receipt).every(([key, value]) => receiptFields.has(key)
      && typeof value === 'string' && value.length <= 4096 && value.trim().length > 0);
}
export function backendTableSource(card: DashboardCard, dashboardId?: string): SourceAdapter {
  return { async acquire() {
    const inputs = backendInputs.get(card);
    const bound = dashboardId === undefined ? inputs?.values().next().value : inputs?.get(dashboardId);
    const entry = bound && !bound.retired ? bound : rowsEntry(new Map(), card.id);
    await entry.ready;
    if (entry.scope && !currentBackendScope(entry.scope)) throw Error('Backend changed. Refresh the table.');
    // The card's own fetch failed: its children must not keep the previous rows.
    if (entry.data instanceof Error) throw entry.data;
    const data = isRecord(entry.data) && Object.hasOwn(entry.data, 'completeness') && Array.isArray(entry.data.rows)
      ? entry.data.rows : entry.data;
    if (!fitsTableWorker(data)) throw new Error('This table is too large for the table engine');
    // The AG translator's carried spec (group paths, currency formats) over the
    // registry's; an ordinary table has no carried spec and uses the registry.
    const spec = entry.spec ?? useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.table;
    // Copied: datasetFromRows fills absent keys, and these rows are also on screen.
    const rows = (tableRows(data, spec) ?? []).map(row => ({ ...row }));
    const columns = spec ? tableColumns(rows, spec).map(c => ({ id: c.field, label: c.header, ...(c.cellDataType ? { dtype: c.cellDataType } : {}), ...(c.format ? { format: c.format } : {}) })) : [];
    return { kind: 'dataset', dataset: datasetFromRows(rows, card.id, 0, 'backend', undefined, columns) };
  } };
}
/** Only this store owns acquisition and activation; UI caches consume exact active revisions. */
export function createTableExecutionStore(deps: ExecutionDependencies) {
  const backendRefreshers = new Map<string, () => void>();
  const backendRefreshPending = new Map<string, { ready: Promise<void>; resolve: () => void }>();
  function retireBackendRefresh(d: string, id: string) {
    const key = JSON.stringify([d, id]);
    const pending = backendRefreshPending.get(key);
    backendRefreshPending.delete(key);
    pending?.resolve();
  }
  const backendRows = new Map<string, BackendRows>();
  function releaseBackendRows(d: string, id: string) {
    const key = rowKey(d, id), entry = backendRows.get(key);
    if (entry) {
      entry.retired = true;
      delete entry.data; delete entry.spec; delete entry.pivot; delete entry.sorting;
      delete entry.scope; delete entry.finishLabels;
    }
    backendRows.delete(key);
  }
  function sourceFor(d: string, card: DashboardCard) {
    const backend = isBackendTable(card);
    if (backend) bindBackendInput(card, d, rowsEntry(backendRows, rowKey(d, card.id)));
    return deps.source?.(card, d) ?? (backend ? backendTableSource(card, d) : undefined);
  }
  function makeExecutor(id: string, sqlResult = false) {
    if (deps.executor) return deps.executor(id);
    const engine = deps.engine ?? resolveTableEngine();
    // DuckDB already produced this table. Preserve its exact types in the existing worker.
    if (!sqlResult && engine==='polars' && import.meta.env.VITE_NATIVE_ROWS==='1')
      return ownedRows(()=>createTableProvider(id,'typescript'), undefined, ()=>createTableProvider(id,'polars'));
    return createTableProvider(id, sqlResult && engine === 'polars' ? 'typescript' : engine);
  }
  const managedProvider = deps.managedProvider ?? ((card: DashboardCard) => {
    const backend=useBackendsStore.getState().backends.find(b=>b.id===card.backendId);
    if(!backend) throw new Error('Managed connection unavailable; reconnect or rebind the source');
    return createManagedTableProvider(backend);
  });
  async function openManaged(node: Node, inputRevision: number, signal: AbortSignal) {
    const source=node.card.managedSource;
    if(!source || source.version!==1 || !source.sourceId) throw new Error('Source unavailable; re-upload or rebind a source');
    return managedProvider(node.card).open({kind:'remote',sourceId:source.sourceId,snapshotId:'',managed:{version:1,inputRevision}},
      {protocolVersion:1,widgetId:node.card.id,locale:new Intl.Collator().resolvedOptions().locale,signal});
  }
  /** A replaced derived session remains alive for already admitted consumers. */
  function adaptManaged(node: Node, session: ProviderSession): LocalWorkerExecutor {
    const adapter = tableExecutorAdapter(session);
    let leases = 0, retired = false, disposed = false;
    const dispose = () => { if (disposed) return; disposed = true; adapter.dispose(); node.managedOwners?.delete(executor); };
    const retain = () => {
      if (disposed || retired) throw new Error('Table result session was replaced; retry with the current result');
      leases++;
      let released = false;
      return () => { if (released) return; released = true; leases--; if (retired && leases === 0) dispose(); };
    };
    const executor: LocalWorkerExecutor = {
      ...adapter,
      importFile: async () => { throw new Error('Managed sources require upload or registration'); },
      identityWitness: (...args) => adapter.identityWitness!(...args),
      async chartData(...args) { const release = retain(); try { return await adapter.chartData(...args); } finally { release(); } },
      presented(...args) {
        // Async generator bodies start on next(), but ownership begins at acquisition.
        const release = retain(), signal = args[1];
        const finish = () => { signal.removeEventListener('abort', abort); release(); };
        const iterator = (async function* () {
          try { yield* adapter.presented(...args); } finally { finish(); }
        })();
        const close = iterator.return.bind(iterator);
        iterator.return = async value => { try { return await close(value); } finally { finish(); } };
        const fail = iterator.throw.bind(iterator);
        iterator.throw = async error => { try { return await fail(error); } finally { finish(); } };
        const abort = () => { void iterator.return(undefined).catch(() => { /* caller observes read cancellation */ }); };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
        return iterator;
      },
      dispose,
    };
    // An older server has no source export: without the method the card offers no pivot item.
    if (session.capabilities.features.includes('sourceExport')) executor.sourceRows = (revision, signal) => executor.presented(revision, signal, false, true);
    node.managedOwners ??= new Map();
    node.managedOwners.set(executor, { dispose, retire: () => { retired = true; if (leases === 0) dispose(); } });
    return executor;
  }
  function retireExecutor(node: Node, executor: LocalWorkerExecutor | undefined) {
    if (!executor) return;
    const owner = node.managedOwners?.get(executor);
    if (owner) owner.retire(); else executor.dispose();
  }
  function disposeNode(node: Node) {
    node.probe?.abort();
    node.executor?.dispose();
    for (const owner of node.managedOwners?.values() ?? []) owner.dispose();
  }
  const dashboards = new Map<string, Runtime>(), listeners = new Set<() => void>(), missingViews = new Map<string, ViewState>();
  const emit = () => listeners.forEach(fn => fn());
  const get = (d: string, id: string) => dashboards.get(d)?.nodes.get(id);
  const emptyCandidates=Object.freeze([]) as readonly PivotGroupCandidate[];
  const emptyRuntime=Object.freeze({}) as RuntimeParams;
  const snapshotRuntime=(value:RuntimeParams):RuntimeParams=>{const copy=structuredClone(value);for(const entry of Object.values(copy)){if(entry.source==='viewer'&&entry.memberKeys)Object.freeze(entry.memberKeys);Object.freeze(entry);}return Object.freeze(copy);};
  const snapshotCandidates=(candidates:readonly PivotGroupCandidate[])=>{const copy=structuredClone(candidates);for(const candidate of copy){Object.freeze(candidate.entry);Object.freeze(candidate);}return Object.freeze(copy);};
  const viewer=()=>deps.viewerAuthority?.isViewer()===true;
  function prune(node:Node,next:TableDefinition,sourceChanged=false):boolean {
    const previous=validateAnalyticalModel(node.view.definition.analytical).model;
    const model=validateAnalyticalModel(next.analytical).model;
    const active=model?activeRuntimeKeys(model):new Map<string,string>();
    const prior=previous?activeRuntimeKeys(previous):new Map<string,string>();
    const retained=Object.fromEntries(Object.entries(node.runtimeParams).filter(([key])=>!sourceChanged&&active.has(key)&&active.get(key)===prior.get(key)&&categoryRecipe(model!.categories.find(c=>c.id===active.get(key))!)===categoryRecipe(previous!.categories.find(c=>c.id===prior.get(key))!)));
    if(sameConfig(node.runtimeParams,retained))return false;
    node.runtimeParams=snapshotRuntime(retained);return true;
  }
  function invalidate(runtime: Runtime, id: string, acquire = false) {
    invalidateMany(runtime, new Map([[id, acquire]]));
  }

  function invalidateMany(runtime: Runtime, changes: ReadonlyMap<string, boolean>) {
    const affected = runtime.dependencies.affected(changes.keys());
    for (const id of affected) {
      const node = runtime.nodes.get(id);
      if (!node) continue;
      // A SQL model edit can coincide with an input change in the same batch.
      const acquire = changes.get(id) || (node.card.linkedSql && runtime.dependencies.hasChangedInput(id, affected));
      node.controller?.abort();
      node.waitingForSqlInput=undefined;
      node.version++;
      node.promise = undefined;
      if (acquire) {
        node.probe?.abort();
        node.probe = undefined;
        node.acquisition?.controller.abort();
        node.acquisition = undefined;
        node.acquired = false;
        node.sourceRevision = undefined;
      }
      node.view = { ...node.view, status: node.view.active ? 'updating' : 'pending', stale: !!node.view.active, error: undefined, requested: { ...node.view.requested, model: node.view.requested.model + 1, output: node.view.requested.output + 1 } };
    }
  }
  function unavailable(node: Node, status: 'blocked' | 'unavailable' | 'failed', error: string) {
    node.view = { ...node.view, status, error, stale: !!node.view.active };
    emit();
  }
  function acquireInput(d: string, runtime: Runtime, node: Node, source: SourceAdapter, prepared?: PreparedCsv): Promise<void> {
    if (node.acquired)
      return Promise.resolve();
    if (node.acquisition)
      return node.acquisition.promise;
    const acquisition = { controller: new AbortController(), promise: Promise.resolve() };
    node.acquisition = acquisition;
    const executor = node.executor!;
    const inputRevision = node.view.requested.input + 1;
    node.view = { ...node.view, requested: { ...node.view.requested, input: inputRevision } };
    const entry = backendInputs.get(node.card)?.values().next().value;
    const ownsAcquisition = () => !acquisition.controller.signal.aborted && node.acquisition === acquisition && runtime.nodes.get(node.card.id) === node && !runtime.invalid;
    acquisition.promise = (async () => {
      // Model generations may change while this shared acquisition remains valid.
      if (source.nativeCsv && executor.registerCsv) {
        try {
          if (prepared) await prepared.commit(inputRevision, acquisition.controller.signal);
          else await executor.registerCsv(source.nativeCsv, inputRevision, acquisition.controller.signal);
        } catch (error) {
          if (source.nativeCsv.revalidate && ownsAcquisition()) {
            purgeInputs(runtime, new Set([node.card.id]), 'Source verification failed');
            revoke(node.card.id, d);
            emit();
          }
          throw error;
        }
        if (!ownsAcquisition()) throw new DOMException('Acquisition cancelled', 'AbortError');
        node.inputScope = entry?.scope;
        node.acquired = true;
        return;
      }
      const acquired = await acquireWithCancellation(source, acquisition.controller.signal);
      if (!ownsAcquisition())
        throw new DOMException('Acquisition cancelled', 'AbortError');
      if (acquired.kind === 'file') {
        // Statement rows are relabelled in the worker: a first import names their reporters, the
        // main thread asks the card's year-end backend, and a second import relabels with the answers.
        // ponytail: the file is parsed twice when it holds statement rows; keep the parse if it shows.
        const reporters = await executor.importFile(acquired.name, acquired.bytes, inputRevision, acquisition.controller.signal, {});
        if (reporters?.length && acquired.yearEnds) {
          const yearEnds = await acquired.yearEnds(reporters);
          if (!ownsAcquisition())
            throw new DOMException('Acquisition cancelled', 'AbortError');
          await executor.importFile(acquired.name, acquired.bytes, inputRevision, acquisition.controller.signal, yearEnds);
        }
      } else
        await executor.registerInput(acquired.dataset, inputRevision, acquisition.controller.signal);
      if (!ownsAcquisition())
        throw new DOMException('Acquisition cancelled', 'AbortError');
      node.inputScope = entry?.scope;
      node.acquired = true;
    })().finally(() => {
      if (node.acquisition === acquisition)
        node.acquisition = undefined;
    });
    return acquisition.promise;
  }
  // Keep a settled linked tree live while the host verifies its source. A
  // changed body is already registered and must not be downloaded twice.
  function verifyRefresh(d: string, runtime: Runtime, node: Node): boolean {
    const executor = node.executor;
    if (!executor?.prepareCsv || !executor.registerCsv || !node.acquired || node.acquisition ||
        runtime.invalid || node.card.linkedSql || node.card.linkedSource || isBackendTable(node.card)) return false;
    const id = node.card.id;
    const settledTree = () => {
      for (const key of runtime.dependencies.affected([id])) {
        const item = runtime.nodes.get(key);
        if (!item || item.promise || item.card.linkedSql || !item.view.active || item.view.stale ||
            !['ready', 'empty'].includes(item.view.status)) return false;
        // Relative dates can move independently of the dataset.
        const filters = item.view.definition.table.columnFilters;
        if (filters?.length && !sameConfig(filters, resolveDateFilters(filters, filterDateContext(runtime.exchange)))) return false;
      }
      return true;
    };
    if (!settledTree()) return false;
    const source = sourceFor(d, node.card);
    if (!source?.nativeCsv?.revalidate) return false;
    const csv = source.nativeCsv;
    node.probe?.abort();
    const probe = new AbortController();
    node.probe = probe;
    const current = () => !probe.signal.aborted && node.probe === probe && node.executor === executor &&
      dashboards.get(d) === runtime && runtime.nodes.get(id) === node && !runtime.invalid;
    const job = executor.prepareCsv(csv, probe.signal).then(async prepared => {
      try {
        if (!current()) return;
        // Concurrent model edits already own their invalidations. Never replace them on a 304.
        if (prepared.unchanged) return;
        node.probe = undefined;
        invalidate(runtime, id, true);
        const acquisition = acquireInput(d, runtime, node, source, prepared);
        emit();
        void ensure(d, id);
        await acquisition;
      } finally {
        prepared.dispose();
      }
    }).catch(() => {
      if (!current()) return;
      purgeInputs(runtime, new Set([id]), 'Source verification failed');
      revoke(id, d);
      emit();
    }).finally(() => {
      if (node.probe === probe) node.probe = undefined;
      runtime.jobs.delete(job);
    });
    runtime.jobs.add(job);
    return true;
  }

  function prepareSql(d: string, id: string, definition: SqlDefinition, preview: SqlPreview, signal: AbortSignal, automatic = false) {
    const runtime = dashboards.get(d), node = get(d, id);
    if (!runtime || runtime.invalid || !node) throw Error('Dashboard unavailable');
    const query = structuredClone(definition);
    parentIds({ ...node.card, linkedSql: query });
    const version = node.version;
    const edit = automatic ? undefined : node.edit = (node.edit ?? 0) + 1;
    const current = () => {
      if (get(d, id) !== node || runtime.invalid || node.version !== version || (!automatic && (node.edit !== edit || viewer()))) return false;
      if (!deps.liveDashboard) return true;
      const cards = deps.liveDashboard(d)?.tabs.flatMap(t => t.cards);
      const live = cards?.find(c => c.id === id);
      return !!cards && !!live && sameConfig(acquisitionConfiguration(live), acquisitionConfiguration(node.card)) &&
        sameConfig([live.tableDefinition, live.table, live.tableSelection], [node.card.tableDefinition, node.card.table, node.card.tableSelection]) &&
        parentIds({ ...node.card, linkedSql: query }).every(source => {
          const p = get(d, source)?.card, liveParent = cards.find(c => c.id === source);
          return p && liveParent && sameConfig([p.tableDefinition, p.table, p.tableSelection],
            [liveParent.tableDefinition, liveParent.table, liveParent.tableSelection]) && api.sourceMatches(d, source, cards);
        });
    };
    return runPinned(query, preview, signal, () => sqlAuthority(d, id, query), current, (source, alias) => {
      const parent = get(d, source), revision = parent?.view.active, ready = parent?.view.ready;
      if (!parent?.executor || !ready || !revision || !['ready', 'empty'].includes(parent.view.status) ||
        !isWorkerTableProducer(parent.card) || !checkSqlPath(d, source))
        throw new SqlInputError(alias,'unavailable');
      const epoch = parent.version, executor = parent.executor;
      return {
        executor, revision: { ...revision }, columns: ready.inspection.inputColumns,
        isCurrent: () => get(d, source) === parent && parent.version === epoch && parent.executor === executor &&
          parent.view.active === revision && !parent.view.stale && checkSqlPath(d, source)
      };
    }, deps.sqlExecutor);
  }

  async function publishSql(d: string, node: Node, query: SqlDefinition, signal: AbortSignal, automatic: boolean) {
    const runtime = dashboards.get(d)!, id = node.card.id;
    const candidate = await prepareSql(d, id, query, false, signal, automatic);
    let staged: LocalWorkerExecutor | undefined;
    try {
      const check = () => { if (!candidate.isCurrent()) throw new DOMException('Linked SQL changed. Retry.', 'AbortError'); };
      check();
      const changed = !sameConfig(node.card.linkedSql, query);
      const revisions = parentIds({ ...node.card, linkedSql: query }).map(source => ({ ...get(d, source)!.view.active! }));
      const selection: SelectionSpec = { kind: 'none' };
      const stored = node.view.definition, filters = stored.table.columnFilters;
      validateLinkedBindings(stored, candidate.dataset.columns);
      const applied = filters?.length ? { ...stored, table: { ...stored.table, columnFilters: resolveDateFilters(filters, filterDateContext(runtime.exchange)) } } : stored;
      const composed = composePivotParams(node.groupCandidates, node.runtimeParams);
      const requested = { ...node.view.requested, input: node.view.requested.input + 1 };
      if (!automatic) { requested.model++; requested.output++; }
      staged = makeExecutor(id, true);
      await staged.registerInput(candidate.dataset, requested.input, candidate.signal);
      check();
      const ready = await staged.applyModel(applied, selection, requested, candidate.signal, true, undefined, [], composed.runtime);
      check();
      if (!sameRevision(ready.revision, requested) || ready.completeness.kind !== 'complete') throw Error('Invalid SQL table result');
      if (deps.sqlAccess && ready.inspection.inputColumns.some(c => !deps.sqlAccess!.canRead(d, node.card, c.id)))
        throw Error('Linked SQL field access unavailable');
      ready.diagnostics.push(...[...node.groupDiagnostics, ...composed.diagnostics].slice(0, 64).map(d => ({ code: 'PIVOT_GROUP_REFUSED', severity: 'warning' as const, message: d.message })));
      const save = !viewer() && (changed || node.card.tableSelection && node.card.tableSelection.kind !== 'none');
      const guard: TableCommitGuard = {
        expected: structuredClone(node.card), linkedSql: query, isCurrent: candidate.isCurrent,
        beforePublish: () => {
          check();
          const authority = sqlAuthority(d, id, query);
          if (!automatic) invalidate(runtime, id, true);
          const previous = node.executor;
          node.card = { ...node.card, linkedSql: query, ...(save && { table: stored.table, tableDefinition: stored, tableSelection: selection }) };
          runtime.dependencies.bind(id, parentIds(node.card));
          node.waitingForSqlInput = undefined;
          node.executor = staged;
          staged = undefined;
          node.acquired = true;
          node.incomingColumns = candidate.dataset.columns;
          node.view = {
            ...node.view, requested, active: requested, sqlRevisions: revisions, ready, selection,
            sqlCompletedAt: candidate.dataset.freshness.lastSuccessAt ?? Date.now(),
            status: ready.topLevelCount === 0 ? 'empty' : 'ready', stale: false, error: undefined
          };
          if (changed) commitReview(authority);
          retireExecutor(node, previous);
        },
      };
      if (save && deps.reconcileSelection) {
        if (!await deps.reconcileSelection(d, id, stored, selection, guard)) throw Error('Linked SQL save refused. Retry.');
      } else guard.beforePublish();
      emit();
      if (!automatic) wakeChildren(runtime, d, id);
    } finally {
      staged?.dispose();
      candidate.dispose();
    }
  }

  function wakeChildren(runtime: Runtime, d: string, id: string) {
    for (const childId of runtime.dependencies.childrenOf(id)) {
      const child = runtime.nodes.get(childId);
      if (child && (child.waitingForSqlInput ? child.waitingForSqlInput.card.id === id : ['pending', 'updating'].includes(child.view.status)))
        void ensure(d, child.card.id);
    }
  }

  function ensure(d: string, id: string): Promise<void> {
    const runtime = dashboards.get(d), node = get(d, id);
    if (!runtime || !node)
      return Promise.resolve();
    const backendPending = backendRefreshPending.get(JSON.stringify([d, id]));
    if (backendPending)
      return backendPending.ready.then(() => ensure(d, id));
    if (runtime.invalid) {
      unavailable(node, 'blocked', runtime.invalid);
      return Promise.resolve();
    }
    try {
      // Validate the original imported intent before defaults/toolkit overlays can mask it.
      if (node.card.tableDefinition !== undefined || node.card.tableSelection !== undefined)
        validateTableModel(node.card.tableDefinition === undefined ? { table: node.card.table ?? {}, search: '' } : node.card.tableDefinition,
          node.card.tableSelection === undefined ? { kind: 'none' } : node.card.tableSelection);
      validateTableModel(node.view.definition, node.view.selection);
    }
    catch (error) {
      node.controller?.abort();
      node.acquisition?.controller.abort();
      disposeNode(node); node.executor = undefined; node.managed=undefined; node.acquired = false;
      unavailable(node, 'blocked', error instanceof Error ? error.message : 'Invalid table definition');
      return Promise.resolve();
    }
    if (isUnboundLinkedTable(node.card) || node.card.linkedSql?.sources.some(s=>'missing' in s)) {
      const alias=node.card.linkedSql?.sources.find(s=>'missing' in s)?.alias;
      unavailable(node,'blocked',alias ? alias+' missing. Choose a replacement source.' : 'Choose a table source.');
      return Promise.resolve();
    }
    if (!node.card.linkedChart && !isLinkedMetricCard(node.card) && !isWorkerTableProducer(node.card)) {
      unavailable(node, 'unavailable', 'This presentation is unavailable as a table source; restore Table view');
      return Promise.resolve();
    }
    if (node.awaitingBackend && isBackendTable(node.card)) return Promise.resolve();
    if (node.promise)
      return node.promise;
    if (node.view.status === 'ready' || node.view.status === 'empty')
      return Promise.resolve();
    node.waitingForSqlInput=undefined;
    const version = node.version, controller = new AbortController();
    node.controller = controller;
    // Noncooperative acquisition/transport must still never activate an obsolete generation.
    const current = () => !controller.signal.aborted && dashboards.get(d) === runtime && runtime.nodes.get(id) === node && node.version === version;
    const job = (async () => {
      let candidate: {session: ProviderSession; executor: LocalWorkerExecutor; upstream: Revision; columns: import('../lib/widgetData/types').DatasetColumn[]} | undefined;
      try {
        const sourceId = node.card.linkedSource?.sourceWidgetId;
        if (node.card.linkedSql) {
          if (!node.acquired) {
            const query=node.card.linkedSql;
            const parents=parentIds(node.card);
            // Only consume acquired inputs. The ordinary graph owns acquisition
            // and wakes this consumer on completion, even across dashboard tabs.
            await Promise.resolve();
            if (!current()) return;
            for (const [index,source] of parents.entries()) {
              const parent=get(d,source);
              if (!parent || (!parent.waitingForSqlInput && !['pending','updating'].includes(parent.view.status))) continue;
              node.waitingForSqlInput=parent;
              if (!parent.view.active) {
                unavailable(node,'blocked',query.sources[index].alias+' is not ready. Open the source tab and run the table.');
              }
              return;
            }
            for (const [index,source] of parents.entries()) {
              const parent=get(d,source);
              if (!parent || !['ready','empty'].includes(parent.view.status)) {
                unavailable(node,'blocked',query.sources[index].alias+' unavailable. Restore the source and retry.');
                return;
              }
            }
            await publishSql(d,node,query,controller.signal,true);
            return;
          }
        }
        else if (sourceId) {
          const parent = runtime.nodes.get(sourceId);
          if (!parent) {
            unavailable(node, 'unavailable', `Source ${sourceId} unavailable; choose a source`);
            return;
          }
          await ensure(d, sourceId);
          if (!current())
            return;
          if(parent.waitingForSqlInput) {
            node.waitingForSqlInput=parent;
            if(!node.view.active) unavailable(node,'blocked',parent.view.error ?? 'Waiting for linked SQL inputs');
            return;
          }
          if (!parent.view.active || !['ready', 'empty'].includes(parent.view.status)) {
            unavailable(node, parent.view.status === 'unavailable' ? 'unavailable' : 'blocked', `Source ${sourceId}: ${parent.view.error ?? parent.view.status}`);
            return;
          }
          if (!checkSqlPath(d, sourceId)) return;
          const upstream = { ...parent.view.active };
          if (node.card.linkedChart || isLinkedMetricCard(node.card)) {
            node.view = { ...node.view, status: parent.view.status, active: upstream, requested: upstream, sourceRevision: upstream, ready: parent.view.ready, stale: false, error: undefined };
            emit();
            return;
          }
          if (!node.acquired || !node.sourceRevision || !sameRevision(node.sourceRevision, upstream)) {
            const native=parent.executor && linkedRows(parent.executor,upstream,()=>createTableProvider(id,'typescript'));
            if (native) {
              node.executor?.dispose();
              node.executor=native;
              node.view={...node.view,requested:{...node.view.requested,input:node.view.requested.input+1}};
              node.acquired=true;
              node.sourceRevision=upstream;
              node.incomingColumns=parent.view.ready!.columns;
            } else if (parent.managed) {
              if (parent.managed.consistency?.kind !== 'snapshot' || !parent.managed.capabilities.linkedDerivation || !parent.managed.deriveLinked)
                throw new Error('This server does not support linked result derivation');
              const inputRevision = node.view.requested.input + 1;
              node.view = { ...node.view, requested: { ...node.view.requested, input: inputRevision } };
              const session = await parent.managed.deriveLinked(upstream, { protocolVersion: 1, widgetId: id, inputRevision,
                locale: new Intl.Collator().resolvedOptions().locale, signal: controller.signal });
              if (!current()) { session.result.dispose(); return; }
              candidate = { session, executor: adaptManaged(node, session), upstream, columns: parent.view.ready!.columns };
            } else {
            let transaction: ReturnType<typeof beginSubset> | undefined;
            for await (const batch of parent.executor!.presented(upstream, controller.signal)) {
              if (!current() || parent.view.active !== undefined && !sameRevision(parent.view.active, upstream))
                return;
              transaction ??= beginSubset(batch.transferId, upstream);
              appendSubset(transaction, batch);
            }
            if (!current() || !transaction)
              return;
            // No child registration/calculation until the entire exact producer revision arrives.
            const data = commitSubset(transaction);
            node.executor ??= makeExecutor(id);
            node.view = { ...node.view, requested: { ...node.view.requested, input: node.view.requested.input + 1 } };
            await node.executor.registerInput(data, node.view.requested.input, controller.signal);
            if (!current()) return;
            node.acquired = true;
            node.sourceRevision = upstream;
            node.incomingColumns = data.columns;
            }
          }
        }
        else if (isManagedTable(node.card)) {
          if (!node.acquired) {
            const inputRevision=node.view.requested.input+1;
            node.view={...node.view,requested:{...node.view.requested,input:inputRevision}};
            if(!node.managed) {
              const session=await openManaged(node,inputRevision,controller.signal);
              if(!current()){session.result.dispose();return;}
              node.managed=session;
              node.executor=adaptManaged(node,session);
            }
            node.acquired=true;
          }
        }
        else {
          const source = sourceFor(d, node.card);
          if (!source) {
            revoke(id, d);
            unavailable(node, 'unavailable', 'Source unavailable; choose a source');
            return;
          }
          node.executor ??= makeExecutor(id);
          await acquireInput(d, runtime, node, source);
        }
        if (!current())
          return;
        const incomingColumns = candidate?.columns ?? node.incomingColumns;
        if ((node.card.linkedSql || node.card.linkedSource) && incomingColumns) validateLinkedBindings(node.view.definition, incomingColumns);
        // Only the root's private full input can prove a linked identity vanished.
        const provenAbsentIds: string[] = [];
        let witnessUnavailable = false;
        if (node.card.linkedSource && node.view.selection.kind !== 'none') {
          const path: Node[] = [node];
          while (path[0].card.linkedSource) {
            const ancestor = runtime.nodes.get(path[0].card.linkedSource!.sourceWidgetId);
            if (!ancestor) break;
            path.unshift(ancestor);
          }
          const root = path[0], rootRevision = root.view.active;
          const candidates = [...new Set(node.view.selection.kind === 'explicit' ? node.view.selection.ids : node.view.selection.excludedIds)];
          const generations = path.map(ancestor => ancestor.version);
          const witnessCurrent = () => current() && path.every((ancestor, i) => runtime.nodes.get(ancestor.card.id) === ancestor && ancestor.version === generations[i])
            && !!rootRevision && !!root.view.active && sameRevision(rootRevision, root.view.active);
          witnessUnavailable = path.length > 64;
          if (path.length <= 64 && rootRevision && root.executor?.identityWitness) {
            for (let offset = 0; offset < candidates.length; offset += 1200) {
              const ids = candidates.slice(offset, offset + 1200);
              const proof = await root.executor.identityWitness(rootRevision, path.map(ancestor => ancestor.view.definition), ids, controller.signal);
              if (!witnessCurrent()) return;
              if (!sameRevision(proof.revision, rootRevision)) return;
              // Bind answers to their query: incomplete/duplicate answers prove nothing.
              for (const id of ids) {
                const answers = proof.identities.filter(witness => witness.id === id);
                if (answers.length === 1 && answers[0].state === 'absent') provenAbsentIds.push(id);
              }
            }
          }
        }
        const composed=composePivotParams(node.groupCandidates,node.runtimeParams);
        // A date filter's expression (T-1bd ...) is stored as text and resolved
        // to its day here, every time the model is applied -- so each refresh
        // moves it. The stored definition keeps the text.
        const stored = node.view.definition, filters = stored.table.columnFilters;
        const applied = filters?.length ? { ...stored, table: { ...stored.table, columnFilters: resolveDateFilters(filters, filterDateContext(runtime.exchange)) } } : stored;
        const requested = { ...node.view.requested }, ready = await (candidate?.executor ?? node.executor)!.applyModel(applied, node.view.selection, requested, controller.signal, !node.card.linkedSource, node.view.ready?.selectionNamespace, provenAbsentIds, composed.runtime);
        if (!current() || !sameRevision(ready.revision, requested))
          return;
        ready.diagnostics.push(...[...node.groupDiagnostics,...composed.diagnostics].slice(0,64).map(d=>({code:'PIVOT_GROUP_REFUSED',severity:'warning' as const,message:d.message})));
        if (witnessUnavailable) ready.diagnostics.push({ code: 'IDENTITY_WITNESS_UNAVAILABLE', severity: 'info', message: 'Selection identities retained because this source chain exceeds the identity proof limit.' });
        if (ready.selection && !sameConfig(ready.selection, node.view.selection)) {
          const selection = structuredClone(ready.selection), definition = structuredClone(node.view.definition);
          const guard: TableCommitGuard = {
            expected: structuredClone(node.card), isCurrent: current,
            beforePublish: () => {
              if (!current()) return;
              node.card = { ...node.card, table: definition.table, tableDefinition: definition, tableSelection: selection };
              node.view = { ...node.view, selection };
            },
          };
          if (deps.reconcileSelection && !viewer()) {
            const accepted = await deps.reconcileSelection(d, id, definition, selection, guard);
            if (!current()) return;
            if (!accepted) { unavailable(node, 'failed', 'Selection reconciliation could not be saved; retry the table.'); return; }
          } else if(viewer()) node.view={...node.view,selection};
          else guard.beforePublish();
        }
        if (!checkSqlPath(d, id) || !current()) return;
        if (candidate) {
          const previous = node.executor;
          node.executor = candidate.executor; node.managed = candidate.session;
          node.sourceRevision = candidate.upstream; node.incomingColumns = candidate.columns; node.acquired = true;
          candidate = undefined;
          retireExecutor(node, previous);
        }
        if (ready.completeness.kind !== 'complete' || (deps.sqlAccess &&
            ready.inspection.inputColumns.some(c => deps.sqlAccess!.canRead(d, node.card, c.id) !== true))) revoke(id, d);
        if (!current()) return;
        node.view = { ...node.view, active: requested, sourceRevision: node.sourceRevision, ready, status: ready.topLevelCount === 0 ? 'empty' : 'ready', stale: false, error: undefined };
        emit();
      }
      catch (error) {
        if (current() && !node.acquired && !node.card.linkedSql) revoke(id, d);
        if (current())
          unavailable(node, error instanceof ExecutionProtocolError && error.descriptor.code === 'MISSING_FIELD' ? 'blocked' : 'failed', error instanceof Error ? error.message : 'Table execution failed');
      } finally { candidate?.executor.dispose(); }
    })().finally(() => {
      runtime.jobs.delete(job);
      if (current()) {
        node.promise = undefined;
        const waiting=node.waitingForSqlInput;
        if(!waiting) wakeChildren(runtime,d,id);
        // The last parent may have settled between our readiness check and
        // this finally callback, while our promise still prevented a wake.
        else if(!waiting.waitingForSqlInput && !['pending','updating'].includes(waiting.view.status)) void ensure(d,id);
      }
    });
    node.promise = job;
    runtime.jobs.add(job);
    return job;
  }
  function sqlAuthority(d: string, id: string, definition: SqlDefinition) {
    const runtime = dashboards.get(d);
    if (!runtime || runtime.invalid) throw new Error('Dashboard unavailable');
    const live = deps.liveDashboard?.(d);
    const cards = deps.liveDashboard ? live?.tabs.flatMap(t => t.cards) ?? []
      : [...runtime.nodes.values()].map(node => node.card);
    return deriveAuthority(d, id, definition, viewer(), cards, card => {
      const node = runtime.nodes.get(card.id), ready = node?.view.ready;
      if (!node?.view.active || !ready || node.managed
          || !sameConfig(acquisitionConfiguration(node.card, runtime), acquisitionConfiguration(card, live ?? runtime))
          || !sameConfig(node.card.linkedSql, card.linkedSql)) return;
      // The local worker receives the entire file or authorized backend response.
      // A provider with finer ACLs must also prove every acquired field.
      const local = card.widgetId === LOCAL_TABLE_ID || card.linkedSource || card.linkedSql
        || (isBackendTable(card) && node.inputScope && currentBackendScope(node.inputScope)
          && node.inputScope.backendId === (useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.backendId ?? card.backendId));
      return { backend: node.inputScope, columns: ready.inspection.inputColumns, complete: !!local && ready.completeness.kind === 'complete',
        canRead: field => deps.sqlAccess ? deps.sqlAccess.canRead(d, card, field) : true };
    });
  }

  function checkSqlPath(d: string, id: string) {
    const seen = new Set<string>();
    let node = get(d, id);
    while (node && !seen.has(node.card.id)) {
      const card = node.card;
      seen.add(card.id);
      if (card.linkedSql) {
        try { requireAccess(sqlAuthority(d, card.id, card.linkedSql)); }
        catch { revokePublication(d, card.id); return false; }
      }
      node = card.linkedSource ? get(d, card.linkedSource.sourceWidgetId) : undefined;
    }
    return true;
  }

  function purgeInputs(runtime: Runtime, ids: ReadonlySet<string>, error: string) {
    if (!ids.size) return;
    // Rejected SQL documents have unknown inputs. Always purge them and their consumers.
    const affected = runtime.dependencies.affected([...ids, ...runtime.malformed]);
    for (const id of affected) {
      const node = runtime.nodes.get(id);
      if (!node) continue;
      node.waitingForSqlInput=undefined;
      node.version++;
      node.controller?.abort();
      node.acquisition?.controller.abort();
      node.acquisition = undefined;
      node.promise = undefined;
      disposeNode(node);
      node.executor = undefined;
      node.managed = undefined;
      node.acquired = false;
      node.sourceRevision = undefined;
      node.incomingColumns = undefined;
      node.inputScope = undefined;
      node.runtimeParams = emptyRuntime;
      node.view = { ...node.view, active: undefined, sourceRevision: undefined, ready: undefined,
        sqlCompletedAt: undefined, sqlRevisions: undefined, status: 'blocked', stale: false, error };
    }
  }

  function watchTrust(d: string, runtime: Runtime) {
    const stop = onRevoke(d, ids => {
      if (!ids.size) return;
      purgeInputs(runtime, ids, 'Local linked SQL review required');
      emit();
    });
    const stopBackend = onBackendChange(backendId => {
      const sources = new Set<string>();
      for (const [id, node] of runtime.nodes) {
        const key = rowKey(d, id);
        const entry = backendRows.get(key);
        const owner = entry?.scope?.backendId ?? node.inputScope?.backendId
          ?? backendResultScope(entry?.data)?.backendId ?? node.card.backendId;
        if (owner !== backendId || (!entry && !node.inputScope && !node.card.managedSource)) continue;
        releaseBackendRows(d, id);
        backendInputs.delete(node.card);
        node.awaitingBackend = true;
        sources.add(id);
      }
      if (!sources.size) return;
      // Remove the source and every ordinary or SQL descendant before
      // notifying preview and export consumers, even on inactive tabs.
      purgeInputs(runtime, sources, 'Backend changed. Refresh the source table.');
      for (const id of sources) revoke(id, d);
      emit();
    });
    const unsubscribe = deps.sqlAccess?.subscribe(() => {
      for (const { card, view } of runtime.nodes.values())
        if (view.ready?.inspection.inputColumns.some(c => deps.sqlAccess!.canRead(d, card, c.id) !== true))
          revoke(card.id, d);
    });
    return () => { stopBackend(); stop(); unsubscribe?.(); };
  }

  const api = {
    /** The mounted card or off-tab runner owns the backend request, not its worker cache. */
    bindBackendRefresh(d: string, id: string, refresh: () => void) {
      const key = JSON.stringify([d, id]);
      backendRefreshers.set(key, refresh);
      return () => {
        if (backendRefreshers.get(key) !== refresh) return;
        backendRefreshers.delete(key);
        // React may transfer ownership from a visible card to its off-tab runner in this commit.
        queueMicrotask(() => {
          if (backendRefreshers.has(key) || !backendRefreshPending.has(key)) return;
          const node = get(d, id);
          if (node && isBackendTable(node.card))
            api.setBackendRows(d, id, new Error('Source request owner unavailable; restore the source and refresh again.'));
          else retireBackendRefresh(d, id);
        });
      };
    },
    sqlAuthority,
    async prepareSql(d:string,id:string,definition:SqlDefinition,preview:SqlPreview,signal:AbortSignal) {
      return prepareSql(d,id,definition,preview,signal);
    },
    async applySql(d:string,id:string,definition:SqlDefinition,signal=new AbortController().signal) {
      const node=get(d,id);
      if(!node) throw Error('Table unavailable');
      const query=structuredClone(definition);
      parentIds({...node.card,linkedSql:query});
      api.grantSql(d,id,query);
      await publishSql(d,node,query,signal,false);
    },
    grantSql(d: string, id: string, definition: SqlDefinition) {
      const node=get(d,id),runtime=dashboards.get(d);
      const applied=sameConfig(node?.card.linkedSql,definition);
      grant(sqlAuthority(d, id, definition), applied);
      if(applied && node && runtime && !node.acquired && !node.promise) invalidate(runtime,id,true);
      emit();
    },
    revokeSql(d: string, id: string) { revoke(id, d); },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    syncDashboard(dashboard: Dashboard) {
      const runtime: Runtime = dashboards.get(dashboard.id) ?? { nodes: new Map(), dependencies: new DependencyGraph(), malformed: new Set(), seen: new Set(), leases: 0, jobs: new Set() };
      runtime.stopTrust ??= watchTrust(dashboard.id, runtime);
      const previousGroups = { groups: runtime.groups, groupsDisabled: runtime.groupsDisabled };
      dashboards.set(dashboard.id, runtime);runtime.groups=structuredClone(dashboard.groups);runtime.groupsDisabled=dashboard.groupsDisabled;runtime.exchange=dashboard.exchange;
      const allCards = dashboard.tabs.flatMap(tab => tab.cards);
      const cards = allCards.filter(c => c.linkedSql !== undefined || isUnboundLinkedTable(c) || c.widgetId === LOCAL_TABLE_ID || c.linkedSource || isBackendTable(c) || isManagedTable(c));
      const ids = new Set(cards.map(c => c.id));
      const changes = new Map<string, boolean>();
      const unavailableSources: Node[] = [];
      const inputs = new Map<string, string[]>();
      // A previously owned deleted source is unavailable, whereas foreign persisted references are invalid.
      try {
        const onDashboard = new Map(allCards.map(c => [c.id, c]));
        const graph = cards.map(c => {
          const sources = parentIds(c);
          inputs.set(c.id, sources);
          // Omit a locally orphaned edge only. A placeholder node here would
          // also admit foreign references to the same absent ID.
          const missing = c.linkedSource?.localMissingId;
          return { id: c.id, producer: !c.linkedChart && !isLinkedMetricCard(c),
            sources: missing && !onDashboard.has(missing) ? sources.filter(id => id !== missing) : sources };
        });
        const missing = new Set<string>();
        for (const card of cards) {
          if (typeof card.id !== 'string' || !card.id) throw new Error('Invalid table identity');
          const source = card.linkedSource;
          if (source !== undefined && (!source || source.kind !== 'widget' || typeof source.sourceWidgetId !== 'string' || !source.sourceWidgetId))
            throw new Error(`Invalid source reference on ${card.id}; choose a source in this dashboard`);
        }
        // Only tables feed linked tables: a backend chart or metric is on the dashboard yet not a source (#21).
        for (const node of graph) for (const source of node.sources) {
          if (ids.has(source)) continue;
          const card = onDashboard.get(source);
          // Keep an undiscovered provider as a graph leaf only. No execution
          // node exists until discovery, so only its consumers are unavailable.
          if (card && card.backendId !== BUILTIN_BACKEND_ID && !card.linkedChart && !isLinkedMetricCard(card) &&
              !useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)) missing.add(source);
          else if (card) throw new Error(`Card ${source} cannot feed a linked table; only a table can`);
          else if (runtime.seen.has(source)) missing.add(source);
        }
        validateGraph([...graph, ...Array.from(missing, id => ({ id }))]);
        runtime.invalid = undefined;
      }
      catch (error) {
        runtime.invalid = (error as Error).message;
      }
      for (const [id, node] of runtime.nodes)
        if (!ids.has(id)) {
          revoke(id, dashboard.id);
          node.controller?.abort();
          node.acquisition?.controller.abort();
          node.acquisition = undefined;
          disposeNode(node);
          retireBackendRefresh(dashboard.id, id);
          backendRefreshers.delete(JSON.stringify([dashboard.id, id]));
          runtime.nodes.delete(id);
          releaseBackendRows(dashboard.id, id);
          runtime.dependencies.bind(id, []);
          runtime.malformed.delete(id);
          changes.set(id, true);
        }
      for (const card of cards) {
        const previous = runtime.nodes.get(card.id)?.card;
        if (previous && !sameConfig([previous.backendId, previous.widgetId, previous.params, previous.linkedSource, previous.managedSource], [card.backendId, card.widgetId, card.params, card.linkedSource, card.managedSource]))
          retireBackendRefresh(dashboard.id, card.id);
        const existing = runtime.nodes.get(card.id), definition:TableDefinition = buildDefinition(card, backendRows.get(rowKey(dashboard.id, card.id))), selection = card.tableSelection ?? { kind: 'none' };
        const baseline=resolvePivotParams(validateAnalyticalModel(definition.analytical).model,card.bindings,dashboard.groups,dashboard.groupsDisabled);
        if (!existing)
          runtime.nodes.set(card.id, { card: structuredClone(card), runtimeParams:emptyRuntime, groupCandidates:snapshotCandidates(baseline.candidates),groupDiagnostics:baseline.diagnostics, acquired: false, version: 0, view: { status: 'pending', requested: { widgetId: card.id, input: 0, model: 1, output: 1 }, definition: structuredClone(definition), selection: structuredClone(selection), stale: false } });
        else {
          const requestChanged = existing.card.widgetId !== card.widgetId || existing.card.backendId !== card.backendId
            || !sameConfig(acquisitionParams(existing.card, previousGroups), acquisitionParams(card, runtime));
          if (requestChanged) releaseBackendRows(dashboard.id, card.id);
          const sourceChanged = requestChanged
            || !sameConfig(existing.card.linkedSql, card.linkedSql)
            || !sameConfig(existing.card.linkedSource, card.linkedSource) || !sameConfig(existing.card.managedSource, card.managedSource)
            || isWorkerTableProducer(existing.card) !== isWorkerTableProducer(card);
          if (sourceChanged) revoke(card.id, dashboard.id);
          // Compare against the last persisted card, separately from live runtime edits.
          const definitionChanged = !sameConfig(existing.card.tableDefinition, card.tableDefinition);
          const tableChanged = !sameConfig(existing.card.table, card.table);
          const selectionChanged = !sameConfig(existing.card.tableSelection, card.tableSelection);
          const nextDefinition = definitionChanged ? definition : tableChanged
            ? { ...existing.view.definition, table: definition.table } : existing.view.definition;
          const nextSelection = selectionChanged ? selection : existing.view.selection;
          const modelChanged = !sameConfig(existing.view.definition, nextDefinition) || !sameConfig(existing.view.selection, nextSelection);
          const runtimeChanged=prune(existing,nextDefinition,sourceChanged);
          const liveBaseline=resolvePivotParams(validateAnalyticalModel(nextDefinition.analytical).model,card.bindings,dashboard.groups,dashboard.groupsDisabled);
          const groupsChanged=!sameConfig(existing.groupCandidates,liveBaseline.candidates)||!sameConfig(existing.groupDiagnostics,liveBaseline.diagnostics);
          existing.groupCandidates=snapshotCandidates(liveBaseline.candidates);existing.groupDiagnostics=liveBaseline.diagnostics;
          existing.card = structuredClone(card);
          if (modelChanged) {
            existing.view = { ...existing.view, definition: structuredClone(nextDefinition), selection: structuredClone(nextSelection) };
          }
          if(sourceChanged && existing.managed){disposeNode(existing);existing.executor=undefined;existing.managed=undefined;}
          if (sourceChanged) releaseBackendRows(dashboard.id, card.id);
          if (sourceChanged || modelChanged || runtimeChanged || groupsChanged)
            changes.set(card.id, sourceChanged);
          if (!card.linkedSql && !isUnboundLinkedTable(card) && !card.linkedChart && !isLinkedMetricCard(card) && !isWorkerTableProducer(card)) {
            unavailableSources.push(existing);
          }
        }
        if (isBackendTable(card)) bindBackendInput(card, dashboard.id, rowsEntry(backendRows, rowKey(dashboard.id, card.id)));
        // Validation may have stopped early. Preserve revocation for rejected documents.
        try {
          runtime.dependencies.bind(card.id, inputs.get(card.id) ?? parentIds(card));
          runtime.malformed.delete(card.id);
        } catch {
          runtime.dependencies.bind(card.id, []);
          runtime.malformed.add(card.id);
        }
        runtime.seen.add(card.id);
      }
      invalidateMany(runtime, changes);
      for (const node of unavailableSources) {
        disposeNode(node);
        node.executor = undefined;
        unavailable(node, 'unavailable', 'This presentation is unavailable as a table source; restore Table view');
      }
      if (runtime.invalid)
        for (const node of runtime.nodes.values()) {
          node.controller?.abort();
          node.acquisition?.controller.abort();
          node.acquisition = undefined;
          disposeNode(node);
          node.executor = undefined;
          node.managed = undefined;
          node.acquired = false;
          node.promise = undefined;
          unavailable(node, 'blocked', runtime.invalid);
        }
      emit();
      for (const node of runtime.nodes.values())
        if (!runtime.invalid && node.card.linkedSource && !runtime.nodes.has(node.card.linkedSource.sourceWidgetId))
          unavailable(node, 'unavailable', `Source ${node.card.linkedSource.sourceWidgetId} unavailable; choose a source`);
      if (runtime.leases || [...runtime.nodes.values()].some(n => n.executor))
        for (const card of cards)
          void ensure(dashboard.id, card.id);
    },
    /**
     * A backend table card's newly fetched rows, with the starting spec/pivot/
     * sorting a translated AG card carries. A change re-acquires the table.
     */
    setBackendRows(d: string, id: string, data: unknown, defaults?: { spec?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[]; finishLabels?: () => Promise<unknown> }): (() => void) | void {
      const request = backendResultScope(data);
      if (request && !currentBackendScope(request)) return;
      const pendingKey = JSON.stringify([d, id]);
      const pending = backendRefreshPending.get(pendingKey);
      backendRefreshPending.delete(pendingKey);
      pending?.resolve();
      const finishLabels = defaults?.finishLabels;
      const key = rowKey(d, id);
      const entry = rowsEntry(backendRows, key);
      entry.finishLabels = finishLabels;
      // The component normally publishes corrected rows itself. Once detached,
      // it can finish only the dataset still owned by this dashboard and card.
      const onDetach = finishLabels && (() => {
        const current = () => backendRows.get(key) === entry && entry.data === data && entry.finishLabels === finishLabels;
        // React may replace this hand-off during the same effect flush.
        queueMicrotask(async () => {
          if (!current()) return;
          try {
            const corrected = await finishLabels();
            if (current() && corrected !== data) api.setBackendRows(d, id, corrected);
          } catch (error) {
            if (current()) void logError(`Could not finish fiscal labels for table ${id}: ${String(error)}`);
          } finally {
            if (current()) entry.finishLabels = undefined;
          }
        });
      });
      const defaultsSame = sameConfig(entry.spec, defaults?.spec) && sameConfig(entry.pivot, defaults?.pivot) && sameConfig(entry.sorting, defaults?.sorting);
      if ('data' in entry && entry.data === data && defaultsSame) return onDetach;
      const scope = completeBackendSnapshot(data) ? request : undefined;
      if (data instanceof Error || (entry.scope && !sameConfig(entry.scope, scope))) revoke(id, d);
      entry.scope = scope;
      const replaced = 'data' in entry;
      entry.data = data;
      entry.spec = defaults?.spec; entry.pivot = defaults?.pivot; entry.sorting = defaults?.sorting;
      const runtime = dashboards.get(d), node = runtime?.nodes.get(id);
      // The definition was built before any rows, so a just-arrived default
      // pivot/sorting/spec is applied by rebuilding it here. On a first arrival
      // the acquisition already pending on `ready` reads this fresh definition
      // once resolved, so no invalidation (which would abort it) is needed.
      if (node) {
        const rebuilt = buildDefinition(node.card, entry);
        if (!sameConfig(node.view.definition, rebuilt)) node.view = { ...node.view, definition: rebuilt };
      }
      entry.resolve();
      // A node that failed on the previous rows (too large, fetch error) retries on new ones.
      if (!runtime || !node || (!node.awaitingBackend && (!replaced || (!node.acquired && !node.acquisition && !node.view.error)))) return onDetach;
      node.awaitingBackend = false;
      invalidate(runtime, id, true);
      emit();
      void ensure(d, id);
      return onDetach;
    },
    ensureTable(d: string, id: string) {
      void ensure(d, id);
    },
    readGroupCandidates(d:string,id:string):readonly PivotGroupCandidate[] {return get(d,id)?.groupCandidates??emptyCandidates;},
    readRuntimeParams(d:string,id:string):RuntimeParams {return get(d,id)?.runtimeParams??emptyRuntime;},
    setViewerParam(d:string,id:string,key:string,memberKeys:string[]|null) {
      if(!viewer())throw new Error('Viewer authority is required');
      const node=get(d,id),runtime=dashboards.get(d);if(!node||!runtime)throw new Error('Table unavailable');
      if(typeof key!=='string')throw new Error('Invalid runtime key');
      const next=validateRuntimeParams({...node.runtimeParams,[key]:{source:'viewer',memberKeys}},node.view.definition);
      if(sameConfig(node.runtimeParams,next))return;
      node.runtimeParams=snapshotRuntime(next);invalidate(runtime,id,false);emit();void ensure(d,id);
    },
    resetViewerParams(d:string,id:string,key?:string) {
      if(!viewer())throw new Error('Viewer authority is required');
      const node=get(d,id),runtime=dashboards.get(d);if(!node||!runtime)return;
      const next={...node.runtimeParams};if(key===undefined){for(const name of Object.keys(next))delete next[name];}else delete next[key];
      if(sameConfig(node.runtimeParams,next))return;
      node.runtimeParams=snapshotRuntime(next);invalidate(runtime,id,false);emit();void ensure(d,id);
    },
    /** Set durable only from a successful commit's beforePublish callback. */
    updateDefinition(d: string, id: string, definition: TableDefinition, selection: SelectionSpec, durable = false) {
      const runtime = dashboards.get(d), node = get(d, id);
      if (!node || !runtime)
        return;
      if (durable) node.card = { ...node.card, table: structuredClone(definition.table), tableDefinition: structuredClone(definition), tableSelection: structuredClone(selection) };
      const runtimeChanged=prune(node,definition);
      const baseline=resolvePivotParams(validateAnalyticalModel(definition.analytical).model,node.card.bindings,runtime.groups,runtime.groupsDisabled);
      node.groupCandidates=snapshotCandidates(baseline.candidates);node.groupDiagnostics=baseline.diagnostics;
      if (!runtimeChanged && sameConfig(node.view.definition, definition) && sameConfig(node.view.selection, selection)) {
        void ensure(d, id);
        return;
      }
      node.view = { ...node.view, definition: structuredClone(definition), selection: structuredClone(selection) };
      invalidate(runtime, id);
      emit();
      void ensure(d, id);
    },
    refresh(d: string, id: string) {
      const runtime = dashboards.get(d);
      if (!runtime)
        return;
      let node = runtime.nodes.get(id);
      const seen = new Set<string>();
      while (node?.card.linkedSource) {
        if (seen.has(node.card.id))
          return;
        seen.add(node.card.id);
        node = runtime.nodes.get(node.card.linkedSource.sourceWidgetId);
      }
      if (!node || verifyRefresh(d, runtime, node))
        return;
      const key = JSON.stringify([d, node.card.id]);
      const refetch = isBackendTable(node.card) && backendRefreshers.get(key);
      if (refetch) {
        if (!backendRefreshPending.has(key)) {
          let resolve!: () => void;
          const ready = new Promise<void>(done => { resolve = done; });
          backendRefreshPending.set(key, { ready, resolve });
          runtime.jobs.add(ready);
          void ready.then(() => runtime.jobs.delete(ready));
        }
        invalidate(runtime, node.card.id, true);
        emit();
        refetch();
        void ensure(d, node.card.id);
        return;
      }
      invalidate(runtime, node.card.id, true);
      emit();
      void ensure(d, node.card.id);
    },
    refreshDashboard(d: string) {
      const runtime = dashboards.get(d);
      if (!runtime) return;
      const changes = new Map<string, boolean>();
      for (const node of runtime.nodes.values())
        // A backend table refreshes when its card's refetch hands over new rows.
        if (!node.card.linkedSource && !isBackendTable(node.card) && !verifyRefresh(d, runtime, node))
          changes.set(node.card.id, true);
      if (!changes.size) return;
      invalidateMany(runtime, changes);
      emit();
      for (const id of changes.keys()) void ensure(d, id);
    },
    readView(d: string, id: string): ViewState {
      const node = get(d, id);
      if (node && (!node.view.active || checkSqlPath(d, id)))
        return node.view;
      const key = JSON.stringify([d, id]);
      if (!missingViews.has(key))
        missingViews.set(key, unavailableView(id));
      return missingViews.get(key)!;
    },
    /** Explicit repair inspection: retained invalid intent is never applied to an executor. */
    async repairColumns(d: string, id: string, signal: AbortSignal) {
      const runtime = dashboards.get(d), node = get(d, id);
      if (!runtime || !node || runtime.invalid) throw new Error('Table source unavailable');
      const expected = node.view;
      const current = () => !signal.aborted && get(d, id) === node && node.view === expected;
      const sourceId = node.card.linkedSource?.sourceWidgetId;
      if (sourceId) {
        await ensure(d, sourceId);
        const parent = get(d, sourceId);
        if (!current() || !parent?.view.ready || !['ready', 'empty'].includes(parent.view.status)) throw new Error('Source schema unavailable; restore the source before repairing');
        return structuredClone(parent.view.ready.columns);
      }
      if(node.card.linkedSql) {
        const candidate=await prepareSql(d,id,node.card.linkedSql,false,signal);
        try {
          if(!current() || !candidate.isCurrent()) throw new DOMException('Inspection changed','AbortError');
          return structuredClone(candidate.dataset.columns);
        } finally {candidate.dispose();}
      }
      if(isManagedTable(node.card)) {
        const session=await openManaged(node,1,signal);
        try {
          if(!session.result.previewDefinition)throw new Error('Source schema inspection unavailable');
          const preview=await session.result.previewDefinition({widgetId:id,input:1,model:1,output:1},{table:{},search:''},signal);
          if(!current())throw new DOMException('Inspection changed','AbortError');
          return preview.columns;
        }finally{session.result.dispose();}
      }
      const source = sourceFor(d, node.card);
      if (!source) throw new Error('Source schema unavailable');
      const executor = makeExecutor(id);
      try {
        const acquired = await acquireWithCancellation(source, signal);
        if (!current()) throw new DOMException('Inspection changed', 'AbortError');
        if (acquired.kind === 'file') await executor.importFile(acquired.name, acquired.bytes, 1, signal);
        else await executor.registerInput(acquired.dataset, 1, signal);
        if (!executor.inputSchema) throw new Error('Source schema inspection unavailable');
        const schema = await executor.inputSchema(signal);
        if (!current()) throw new DOMException('Inspection changed', 'AbortError');
        return schema.columns;
      } finally { executor.dispose(); }
    },
    /** Compare live authoring ownership with detached cards actually accepted by this runtime.
     * Metadata only: never reads source rows or reaches behind a presented linked input. */
    sourceMatches(d: string, id: string, liveCards: readonly DashboardCard[], ownActivation?: {view:ViewState;executor:LocalWorkerExecutor}): boolean {
      const runtime=dashboards.get(d); if(!runtime||runtime.invalid)return false;
      const liveScope = deps.liveDashboard?.(d) ?? runtime;
      const seen=new Set<string>(),pending=[id];
      while(pending.length) {
        const currentId=pending.pop()!;
        if(seen.has(currentId))continue;
        seen.add(currentId);
        const node=runtime.nodes.get(currentId),live=liveCards.find(card=>card.id===currentId);
        if(!node||!live||!sameConfig(node.card.params, live.params)
          ||!sameConfig(acquisitionConfiguration(node.card, runtime),acquisitionConfiguration(live, liveScope)))return false;
        // Only the coordinator's exact own activation may queue another functional
        // edit over already acquired input. Acquisition and every upstream stay strict.
        const ownRecalculation=currentId===id&&node.view.status==='updating'&&node.acquired&&!node.acquisition
          &&ownActivation?.view===node.view&&ownActivation.executor===node.executor
          &&node.view.active?.input===node.view.requested.input;
        if(['pending','updating'].includes(node.view.status)&&!ownRecalculation||currentId!==id&&!['ready','empty'].includes(node.view.status))return false;
        // Upstream authored changes can invalidate a child's presented input before sync.
        if(currentId!==id&&!sameConfig([node.card.tableDefinition,node.card.table,node.card.tableSelection],[live.tableDefinition,live.table,live.tableSelection]))return false;
        if(node.card.linkedSql) {
          if(!node.view.sqlRevisions || !checkSqlPath(d,currentId))return false;
          for(const rev of node.view.sqlRevisions) {
            const parent=runtime.nodes.get(rev.widgetId);
            if(!parent?.view.active || !sameRevision(rev,parent.view.active))return false;
            pending.push(rev.widgetId);
          }
        }
        const parentId=node.card.linkedSource?.sourceWidgetId;
        if(parentId&&node.acquired) {
          const parent=runtime.nodes.get(parentId);
          if(!parent?.view.active||!['ready','empty'].includes(parent.view.status)||!node.sourceRevision||!sameRevision(node.sourceRevision,parent.view.active))return false;
        }
        if(parentId) pending.push(parentId);
      }
      return true;
    },
    reopen(d: string,id: string) {
      const runtime=dashboards.get(d),node=get(d,id);if(!runtime||!node)return;
      retireExecutor(node,node.executor);node.executor=undefined;node.managed=undefined;
      invalidate(runtime,id,true);emit();void ensure(d,id);
    },
    readCapabilities(d: string,id: string) { return get(d,id)?.managed?.capabilities; },
    readExecutor(d: string, id: string) {
      const node=get(d,id);
      if(node?.view.stale) {
        let root:Node|undefined=node;
        const seen=new Set<string>();
        while(root?.card.linkedSource && !seen.has(root.card.id)) {
          seen.add(root.card.id);
          root=get(d,root.card.linkedSource.sourceWidgetId);
        }
        if(root?.card.linkedSql) return;
      }
      return checkSqlPath(d, id) ? node?.executor : undefined;
    },
    async settled(d: string) {
      const runtime = dashboards.get(d);
      while (runtime?.jobs.size)
        await Promise.all([...runtime.jobs]);
    },
    acquireDashboard(dashboard: Dashboard) {
      api.syncDashboard(dashboard);
      const runtime = dashboards.get(dashboard.id)!;
      runtime.leases++;
      for (const id of runtime.nodes.keys())
        void ensure(dashboard.id, id);
      let released = false;
      return () => {
        if (released)
          return;
        released = true;
        runtime.leases--;
        queueMicrotask(() => {
          if (runtime.leases === 0 && dashboards.get(dashboard.id) === runtime)
            api.disposeDashboard(dashboard.id);
        });
      };
    },
    disposeDashboard(d: string) {
      for (const key of backendRefreshers.keys()) if (JSON.parse(key)[0] === d) backendRefreshers.delete(key);
      for (const key of [...backendRefreshPending.keys()]) {
        const [dashboardId, id] = JSON.parse(key) as [string, string];
        if (dashboardId === d) retireBackendRefresh(d, id);
      }
      const runtime = dashboards.get(d);
      if (!runtime)
        return;
      revokeAll(d);
      runtime.stopTrust?.();
      dashboards.delete(d);
      for (const node of runtime.nodes.values()) {
        node.controller?.abort();
        node.acquisition?.controller.abort();
        node.acquisition = undefined;
        disposeNode(node);
        releaseBackendRows(d, node.card.id);
      }
      runtime.nodes.clear();
      runtime.dependencies = new DependencyGraph();
      runtime.malformed.clear();
      runtime.seen.clear();
      emit();
    },
  };
  let previousViewer=viewer();
  deps.viewerAuthority?.subscribe(()=>{
    const currentViewer=viewer();if(previousViewer&&!currentViewer){for(const [d,runtime]of dashboards){for(const [id,node]of runtime.nodes){if(Object.keys(node.runtimeParams).length){node.runtimeParams=emptyRuntime;invalidate(runtime,id,false);void ensure(d,id);}}}emit();}previousViewer=currentViewer;
  });
  return api;
}
function unavailableView(id: string): ViewState {
  return { status: 'unavailable', requested: { widgetId: id, input: 0, model: 0, output: 0 }, definition: { table: {}, search: '' }, selection: { kind: 'none' }, stale: false, error: 'Table unavailable' };
}
export const tableExecutionStore = createTableExecutionStore({
  // Pin one engine for the lifetime of this window, including newly opened dashboards.
  ...(import.meta.env.VITE_TABLE_ENGINE === 'polars' ? { engine: resolveTableEngine() } : {}),
  liveDashboard: id => useDashboardStore.getState().dashboards.find(dashboard => dashboard.id === id),
  viewerAuthority:{isViewer:()=>useDashboardStore.getState().viewer,subscribe:listener=>useDashboardStore.subscribe(listener)},
  reconcileSelection: async (d, id, definition, selection, guard) => {
    const { useDashboardStore } = await import('./dashboardStore');
    return useDashboardStore.getState().commitTableDefinition(d, id, definition, selection, guard);
  }, source: (card, dashboardId) => card.widgetId === LOCAL_TABLE_ID && !card.linkedSource ? { async acquire(signal) {
      const bytes = await readLocalFile(card.params.file);
      if (signal.aborted)
        throw new DOMException('Aborted', 'AbortError');
      const backendId = card.params.fiscalYearEndBackend;
      const backend = backendId ? useBackendsStore.getState().backends.find(b => b.id === backendId) : undefined;
      return { kind: 'file', name: card.params.file, bytes, ...(backend ? { yearEnds: (symbols: string[]) => statementYearEnds(backend, symbols) } : {}) };
    } } : isBackendTable(card) ? backendTableSource(card, dashboardId) : undefined });
export type TableExecutionStore = ReturnType<typeof createTableExecutionStore>;

/** Release store waiters immediately even when a native read ignores cancellation. */
const acquisitionCancelled = () => new DOMException('Acquisition cancelled', 'AbortError');
async function acquireWithCancellation(source: SourceAdapter, signal: AbortSignal): ReturnType<SourceAdapter['acquire']> {
  if (signal.aborted) throw acquisitionCancelled();
  return until(source.acquire(signal), signal, acquisitionCancelled);
}
