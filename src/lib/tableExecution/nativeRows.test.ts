// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { createWorkerHandler } from './table.worker';
import { createWorkerExecutor } from './workerClient';
import { linkedRows, ownedRows } from './nativeRows';
import type { WidgetDataset } from '../widgetData/types';
import { input, revision } from './fixtures';
import type { TableDefinition } from './types';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const fields = ['name', 'region', 'amount', 'profit'];
const data: WidgetDataset = {
  ...input,
  columns: fields.map((id, i) => ({ id, label: id, dtype: i < 2 ? 'text' : 'number' })),
  rows: [
    ['A', 'east', 100, 1],
    ['A', 'east', 110.25, 3],
    ['B', 'east', 120, 8],
    ['B', 'west', 140, -3],
  ].map((row, i) => ({ id: 'r' + i, values: Object.fromEntries(fields.map((k, j) => [k, row[j]])) })),
};
const none = { kind: 'none' } as const;
const signal = new AbortController().signal;
const query = { groupPath: [], offset: 0, limit: 4 };
const root = { search: '', table: {} };
const packed = data.rows.map((row) => [row.id, fields.map((id) => String(row.values[id])), 1]);
const registered: number[] = [];
function create() {
  return createWorkerExecutor(
    'source',
    () =>
      new (class {
        onmessage?: (event: MessageEvent) => void;
        handler = createWorkerHandler((response) => this.onmessage?.({ data: response } as MessageEvent));
        postMessage(message: { kind: string; input: WidgetDataset }) {
          if (message.kind === 'registerInput') registered.push(message.input.rows.length);
          void this.handler(message);
        }
        terminate() {}
      })() as unknown as Worker,
  );
}

it.each([true, false])('renders native collapsed rows and weighted totals, split=%s', async (split) => {
  registered.length = 0;
  vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
    const r = (args as { request: { op: string; offset: number; limit: number } }).request;
    switch (r.op) {
      case 'begin':
        return 'handle';
      case 'append':
      case 'count':
      case 'finish':
        return 4;
      case 'page':
        return packed.slice(r.offset, r.offset + r.limit);
      case 'sqlBytes':
        return 172;
      case 'detail':
        expect(r).toMatchObject({ path: [[0, 'A']], handle: 'handle' });
        return { rows: packed.slice(0, 2).slice(r.offset, r.offset + r.limit), count: 2 };
      case 'aggregate':
        return {
          cells: [
            ['r0', ['A', 'east', '210.25', '2'], 2],
            ...(split ? packed.slice(2) : [['r2', ['B', 'east', '260', '2.5'], 2]]),
          ],
          totals: split
            ? [['r0', ['A', 'east', '330.25', '4'], 3], packed[3]]
            : [['r0', ['A', 'east', '470.25', '2.25'], 4]],
        };
    }
  });
  const source = ownedRows(create);
  await source.registerInput(data, 1, signal);
  expect((await source.applyModel(root, none, revision, signal)).topLevelCount).toBe(4);
  expect((await source.rows(revision, { ...query, offset: 2 }, signal)).rows).toEqual(data.rows.slice(2));
  const linked = linkedRows(source, revision, create)!;
  const definition: TableDefinition = {
    search: '',
    table: {
      pivot: {
        enabled: true,
        grouping: ['name'],
        split: split ? ['region'] : [],
        aggregationFns: { amount: 'sum', profit: 'mean' },
        keyEncoding: 'typed-v1',
        expanded: {},
      },
    },
  };
  await linked.applyModel(definition, none, revision, signal, false);
  const actual = await linked.rows(revision, query, signal);
  const totals = await linked.totals(revision, signal);
  expect(registered).toEqual([1, split ? 3 : 2]);
  const control = create();
  await control.registerInput(data, 1, signal);
  await control.applyModel(definition, none, revision, signal, false);
  expect(totals.values).toEqual((await control.totals(revision, signal)).values);
  expect(actual).toEqual({ ...(await control.rows(revision, query, signal)), requestId: actual.requestId });
  if (!split) {
    const leaves = await linked.rows(revision, { ...query, groupPath: actual.groups[0].path }, signal);
    expect(leaves.rows.map((r) => r.id)).toEqual(['r0', 'r1']);
    expect(leaves.siblingCount).toBe(2);
    expect(registered).toEqual([1, 2, 4]);
    const selected = await linked.selection(
      revision,
      { kind: 'toggle', rowId: actual.rows[0].id },
      [actual.rows[0].id],
      signal,
    );
    expect(selected.selectedCount).toBe(1);
    const next = { ...revision, output: revision.output + 1, model: revision.model + 1 };
    await linked.applyModel(definition, selected.selection, next, signal, false);
    const snapshot = await linked.sqlSnapshot!(next, true, signal);
    expect([...snapshot.flags.selected]).toEqual([1, 1, 0, 0]);
    expect(snapshot.input.rows).toEqual(data.rows);
    expect(snapshot.presented?.rows.map((row) => row.id)).toEqual([actual.rows[0].id]);
    expect(registered).toEqual([1, 2, 4, 2]);
    await expect(
      linked.sqlSnapshot!(next, false, signal, () => {
        throw Error('SQL_INPUT_BYTES');
      }),
    ).rejects.toThrow('SQL_INPUT_BYTES');
  }
  linked.dispose();
  source.dispose();
  control.dispose();
  expect(invoke).toHaveBeenCalledWith('polars_rows', { request: { op: 'release', handle: 'handle' } });
});

it('does not publish a cancelled upload and releases the late reservation', async () => {
  const rootExecutor = ownedRows(create);
  const controller = new AbortController();
  let resolve!: (id: string) => void;
  vi.mocked(invoke)
    .mockReset()
    .mockResolvedValue(undefined)
    .mockImplementationOnce(
      () =>
        new Promise<string>((ok) => {
          resolve = ok;
        }),
    );
  const registration = rootExecutor.registerInput(data, 1, controller.signal);
  controller.abort();
  resolve('stale');
  await expect(registration).rejects.toMatchObject({ name: 'AbortError' });
  expect(invoke).toHaveBeenCalledWith('polars_rows', { request: { op: 'release', handle: 'stale' } });
  rootExecutor.dispose();
});

it('restores the complete immutable input if the registry refuses an upload', async () => {
  const source = ownedRows(create);
  vi.mocked(invoke).mockReset().mockRejectedValueOnce(Error('source limit'));
  const target = structuredClone(data);
  const upload = source.registerInput(target, 1, signal);
  target.rows[0].values.name = 'mutated';
  await upload;
  expect((await source.applyModel(root, none, revision, signal)).topLevelCount).toBe(4);
  expect((await source.rows(revision, query, signal)).rows).toEqual(data.rows);
  expect(linkedRows(source, revision, create)).toBeUndefined();
  source.dispose();
});

it('cancels an authorized CSV upload and releases the reservation without publishing', async () => {
  const calls: string[] = [];
  vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
    const { op } = (args as { request: { op: string } }).request;
    calls.push(op);
    return 'handle';
  });
  const source = ownedRows(create);
  const stop = new AbortController();
  await expect(
    source.registerCsv!(
      {
        metadata: data,
        size: 4,
        async load(handle, names) {
          expect(handle).toBe('handle');
          expect(names).toEqual(fields);
          stop.abort();
          return 4;
        },
      },
      1,
      stop.signal,
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(calls).toEqual(['begin', 'release']);
  source.dispose();
});

it('holds the previous reservation only through a trusted refresh and drops both handles on denial', async () => {
  const releases: string[] = [];
  let next = 0;
  vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
    const { op, handle } = (args as { request: { op: string; handle: string } }).request;
    if (op === 'begin') return String(++next);
    if (op === 'finish') return 4;
    if (op === 'page') return packed.slice(0, 1);
    if (op === 'release') releases.push(handle);
    return 0;
  });
  const source = ownedRows(create);
  const previous: (string | undefined)[] = [];
  const csv = {
    metadata: data,
    size: 4,
    revalidate: true,
    async load(handle: string, _names: string[], _signal: AbortSignal, prior?: string) {
      previous.push(prior);
      if (prior) expect(releases).not.toContain(prior);
      if (handle === '3') throw Error('denied');
      return 4;
    },
  };
  await source.registerCsv!(csv, 1, signal);
  await source.registerCsv!(csv, 2, signal);
  expect(releases).toEqual(['1']);
  await expect(source.registerCsv!(csv, 3, signal)).rejects.toThrow('denied');
  expect(releases.sort()).toEqual(['1', '2', '3']);
  await source.registerCsv!(csv, 4, signal);
  expect(previous).toEqual([undefined, '1', '2', undefined]);
  source.dispose();
  expect(releases).toEqual(['1', '2', '3', '4']);
});

it('decodes prototype-named fields as own values and preserves negative zero', async () => {
  const sample: WidgetDataset = {
    ...input,
    columns: [
      { id: '__proto__', label: 'Label', dtype: 'text' },
      { id: 'constructor', label: 'Amount', dtype: 'number' },
    ],
    rows: [{ id: 'r', values: { ['__proto__']: 'original', ['constructor']: 1 } }],
  };
  vi.mocked(invoke).mockImplementation(async (_, args) => {
    const { op } = (args as { request: { op: string } }).request;
    if (op === 'begin') return 'handle';
    if (op === 'page') return [['r', ['decoded', '-0'], 1]];
    return 1;
  });
  const capture = vi.fn(async (_dataset: WidgetDataset) => {});
  const source = ownedRows(() => ({ ...create(), registerInput: capture }));
  try {
    await source.registerInput(sample, 1, signal);
    const values = capture.mock.calls[0][0].rows[0].values;
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
    expect(Object.hasOwn(values, '__proto__')).toBe(true);
    expect(values['__proto__']).toBe('decoded');
    expect(values['constructor']).toBe(-0);
  } finally {
    source.dispose();
  }
});
