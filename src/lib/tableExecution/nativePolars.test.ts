// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, it, vi } from 'vitest';
import { input, revision } from './fixtures';
import { prepareNativeGroups } from './nativePolars';
import { calculateView } from './engine';
import { createWorkerHandler } from './table.worker';
import { resolveTableEngine } from './rust/providerFactory';
import type { ExecutionResponse, TableDefinition } from './types';

const definition: TableDefinition = {
  table: { pivot: { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } } },
  search: '',
};
const reply = () => new Int32Array([2, 30, 0, 0, 1, 1, 90, 0, 2]).buffer;
const selection = { kind: 'none' as const };
const register = { kind: 'registerInput', requestId: 'r', revision, inputRevision: 1, input };
const apply = { kind: 'applyModel', requestId: 'a', revision, definition, selection };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('defaults only the native Mac build to Polars and respects TypeScript rollback', () => {
  vi.stubEnv('VITE_TABLE_ENGINE', '');
  vi.stubGlobal('isTauri', true);
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubEnv('VITE_TABLE_ENGINE', 'polars');
  vi.stubEnv('VITE_NATIVE_ROWS', '1');
  vi.stubEnv('TAURI_ENV_PLATFORM', 'macos');
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null });
  expect(resolveTableEngine()).toBe('polars');
  storage.set('bdobb.mac.tableEngine', 'typescript');
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubEnv('VITE_TABLE_ENGINE', 'typescript');
  storage.set('bdobb.mac.tableEngine', 'polars');
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubEnv('VITE_TABLE_ENGINE', 'polars');
  expect(resolveTableEngine()).toBe('polars');
  for (const platform of ['windows', 'linux', 'android', '']) {
    vi.stubEnv('TAURI_ENV_PLATFORM', platform);
    expect(resolveTableEngine()).toBe('typescript');
  }
  vi.stubEnv('TAURI_ENV_PLATFORM', 'ios');
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubEnv('TAURI_ENV_PLATFORM', 'macos');
  vi.stubGlobal('isTauri', false);
  expect(resolveTableEngine()).toBe('typescript');
});

it('keeps complete group identity, order, details, exclusions, facets and totals', async () => {
  const run = vi.fn(async (bytes: Uint8Array | null) => {
    if (!bytes) throw Error("Missing input");
    expect([...new Int32Array(bytes.buffer)]).toEqual([0, 10, 0, 20, 1, 90]);
    return reply();
  });
  const prepared = await prepareNativeGroups(input, definition, run);
  expect(prepared?.groups.map(g => g.value)).toEqual([30, 90]);
  const control = calculateView(input, definition, selection);
  const spec = { kind: 'allMatching' as const, excludedIds: [control.groups[0].id] };
  const result = calculateView(input, definition, spec, true, undefined, [], undefined, undefined, prepared);
  expect(result).toEqual(calculateView(input, definition, spec));
  expect(run).toHaveBeenCalledOnce();
});

it('does not send incomplete, SQL, exact integer, filtered or unsupported plans to native code', async () => {
  const run = vi.fn(async () => reply());
  for (const source of [
    { ...input, completeness: { ...input.completeness, kind: 'paged' as const } },
    { ...input, completeness: { ...input.completeness, totalRowCount: 4 } },
    { ...input, provenance: { ...input.provenance, sourceKind: 'sql' } },
    { ...input, columns: input.columns.map(c => ({ ...c, sqlInteger: 'uint64' as const })) },
    ...[1.5, 1n, null, 2147483648, -0].map(revenue => ({ ...input, rows: [{ id: 'r', values: { revenue, region: 'A' } }] })),
  ]) expect(await prepareNativeGroups(source, definition, run)).toBeUndefined();
  for (const plan of [
    { ...definition, search: 'B' }, { ...definition, analytical: {} },
    { table: {}, search: '' },
    { table: { pivot: { ...definition.table.pivot!, split: ['team'] } }, search: '' },
    { table: { pivot: { ...definition.table.pivot!, grouping: ['region', 'team'] } }, search: '' },
  ]) expect(await prepareNativeGroups(input, plan, run)).toBeUndefined();
  expect(run).not.toHaveBeenCalled();
});

it('rejects incorrect totals, missing, reordered, duplicate and cross-group positions', async () => {
  for (const [offset, value] of [[1, 31], [0, 0], [3, 1], [4, 0], [4, 2], [8, 99]]) {
    const data = new Int32Array(reply());
    data[offset] = value;
    expect(await prepareNativeGroups(input, definition, async () => data.buffer)).toBeUndefined();
  }
});

it('falls back to the full registered dataset after native rejection', async () => {
  const responses: ExecutionResponse[] = [];
  const nativeAggregate = vi.fn(async () => { throw Error('command unavailable'); });
  const handler = createWorkerHandler(data => responses.push(data), { nativeAggregate });
  await handler(register);
  await handler(apply);
  await handler({ kind: 'rows', requestId: 'rows', revision, request: { offset: 0, limit: 5, groupPath: [] } });
  const rows = responses.at(-1);
  expect(rows?.kind).toBe('rows');
  if (rows?.kind === 'rows') expect(rows.rows.map(r => r.values.revenue)).toEqual([30, 90]);
  expect(nativeAggregate).toHaveBeenCalledOnce();
});

it.each(['cancel','dispose','replace','newer'])('discards a delayed native reply after %s', async action => {
  const responses: ExecutionResponse[] = [];
  let release!: (data: ArrayBuffer) => void;
  const handler = createWorkerHandler(data => responses.push(data), {
    nativeAggregate: () => new Promise(resolve => { release = resolve; }),
  });
  await handler(register);
  const pending = handler(apply);
  if (action === 'replace') await handler({ ...register, requestId: 'replace', revision: { ...revision, input: 2 }, inputRevision: 2 });
  else if (action === 'newer') await handler({ ...apply, requestId: 'newer', definition: { table: {}, search: '' }, revision: { ...revision, model: 2, output: 2 } });
  else await handler({ kind: action, revision, requestId: action, ...(action === 'cancel' && { targetRequestId: 'a' }) });
  release(reply());
  await pending;
  expect(responses.some(r => r.kind === 'error' || r.requestId === 'a')).toBe(false);
  if (action === 'newer') expect(responses.at(-1)?.kind).toBe('viewReady');
});

it('uploads once per immutable projection and reuses the verified result on selection changes', async () => {
  const calls: [number, string][] = [];
  const cache = {};
  const command = async (bytes: Uint8Array | null, op: string) => {
    calls.push([bytes?.length ?? 0, op]);
    const data = new Int32Array(reply());
    data[1] = op === 'min' ? 10 : op === 'max' ? 20 : 30;
    return data.buffer;
  };
  for (const operation of ['sum', 'min', 'max', 'max'] as const) {
    const plan = { table: { pivot: { ...definition.table.pivot!, aggregationFns: { revenue: operation } } }, search: '' };
    const prepared = await prepareNativeGroups(input, plan, command, cache);
    expect(prepared?.operation).toBe(operation);
    expect(calculateView(input, plan, selection, true, undefined, [], undefined, undefined, prepared))
      .toEqual(calculateView(input, plan, selection));
  }
  await prepareNativeGroups(structuredClone(input), definition, command, cache);
  expect(calls).toEqual([[24, 'sum'], [0, 'min'], [0, 'max'], [24, 'sum']]);
});

it('re-registers after a missed handle and when the grouping field changes', async () => {
  const cache = {};
  await prepareNativeGroups(input, definition, async () => reply(), cache);
  const min = { table: { pivot: { ...definition.table.pivot!, aggregationFns: { revenue: 'min' as const } } }, search: '' };
  const miss = vi.fn(async () => null);
  expect(await prepareNativeGroups(input, min, miss, cache)).toBeUndefined();
  expect(miss).toHaveBeenCalledWith(null, 'min');
  const upload = vi.fn(async () => reply());
  await prepareNativeGroups(input, definition, upload, cache);
  expect(upload).toHaveBeenCalledWith(expect.any(Uint8Array), 'sum');
  const changed = { table: { pivot: { ...definition.table.pivot!, grouping: ['team'] } }, search: '' };
  const other = vi.fn(async () => new Int32Array([1, 10, 0, 0, 1, 20, 0, 1, 1, 90, 0, 2]).buffer);
  expect((await prepareNativeGroups(input, changed, other, cache))?.groups).toHaveLength(3);
  expect(other).toHaveBeenCalledWith(expect.any(Uint8Array), 'sum');
});

it('uses the parsed local CSV without changing its schema and declines mixed values', async () => {
  const { datasetFromBytes } = await import('../localTableData');
  const csv = new TextEncoder().encode('region,revenue\nA,10\nA,20\nB,90\n');
  const data = await datasetFromBytes('qa.csv', csv, 'source', 1);
  const original = structuredClone(data);
  const run = vi.fn(async () => reply());
  const prepared = await prepareNativeGroups(data, definition, run);
  expect(prepared?.groups.map(g => g.value)).toEqual([30, 90]);
  expect(calculateView(data, definition, selection, true, undefined, [], undefined, undefined, prepared))
    .toEqual(calculateView(data, definition, selection));
  expect(data).toEqual(original);
  data.rows[2].values.revenue = '90';
  expect(await prepareNativeGroups(data, definition, run)).toBeUndefined();
  expect(run).toHaveBeenCalledOnce();
});

it('falls back to TypeScript when the Mac preference is unreadable, invalid or disabled', () => {
  vi.stubGlobal('isTauri', true);
  vi.stubEnv('VITE_TABLE_ENGINE', 'polars');
  vi.stubEnv('TAURI_ENV_PLATFORM', 'darwin');
  vi.stubEnv('VITE_NATIVE_ROWS', '1');
  vi.stubGlobal('localStorage', { getItem: () => { throw Error('Storage blocked'); } });
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubGlobal('localStorage', { getItem: () => 'unknown' });
  expect(resolveTableEngine()).toBe('typescript');
  vi.stubGlobal('localStorage', { getItem: () => 'polars' });
  expect(resolveTableEngine()).toBe('polars');
  vi.stubEnv('VITE_NATIVE_ROWS', '0');
  expect(resolveTableEngine()).toBe('typescript');
});
