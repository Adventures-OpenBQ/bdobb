// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import type { TableModelV1 } from "../tableModel/types";

import { expect, it } from 'vitest';
import { createWorkerHandler } from '../tableExecution/table.worker';
import { createWorkerExecutor } from '../tableExecution/workerClient';
import { createWasmTestExecutor } from '../tableExecution/testing/wasmExecutor';
import type { SubsetBatch, TableDefinition, TableExecutor, SelectionSpec } from '../tableExecution/types';
import { calculateView } from '../tableExecution/engine';
import { LABEL_FIELD } from '../pivotTable';
import { decodeResult, encodeSource } from './arrow';
import { membership } from './snapshot';
import { holdings, allMatching } from './fixtures';
import { collectSnapshot, readSnapshot, snapshotBatches } from './transfer';

const revision = { widgetId: 'trace', input: 1, model: 1, output: 1 };
const signal = new AbortController().signal;
const pivot = (grouping = ['sector','lot_id'], split: string[] = []): TableDefinition => ({
  table: { pivot: { enabled: true, grouping, split, expanded: {}, aggregationFns: { quantity: 'sum' } } }, search: '',
});
async function apply(e: TableExecutor, data = holdings, definition = pivot(), selection: SelectionSpec = allMatching) {
  await e.registerInput(data,1,signal);
  await e.applyModel(definition,selection,revision,signal);
}

function localExecutor() {
  return createWorkerExecutor('trace', () => {
    const worker = { onmessage: null as null | ((e: MessageEvent) => void), terminate() {},
      postMessage(value: unknown) { void handle(structuredClone(value)); } };
    const handle = createWorkerHandler(data => worker.onmessage?.({ data: structuredClone(data) } as MessageEvent));
    return worker as unknown as Worker;
  });
}

it('keeps a typed empty pivot when the last group is unchecked', async () => {
  const local = localExecutor();
  try {
    await apply(local, holdings, pivot(['sector']), { kind: 'explicit', ids: [] });
    const snapshot = await readSnapshot(local, revision, true, signal);
    const empty = decodeResult(encodeSource(snapshot).presented!, 1);
    expect(empty.rows).toEqual([]);
    expect(empty.columns).toContainEqual(expect.objectContaining({ id: LABEL_FIELD, dtype: 'text' }));
    const untyped = { ...snapshot.input, rows: [], columns: [{ id: LABEL_FIELD, label: 'raw' }] };
    const collision = await readSnapshot({ ...local, sqlSnapshot: async () => ({
      ...snapshot, input: untyped, flags: { filtered: new Uint8Array(), selected: new Uint8Array() },
      presented: { ...snapshot.presented!, columns: untyped.columns },
    }) }, revision, true, signal);
    expect(collision.presented?.columns[0].dtype).toBeUndefined();
    expect(() => encodeSource(collision)).toThrow(/Unsupported SQL/);
  } finally { local.dispose(); }
});

it('engineParity', async () => {
  const wasm = await createWasmTestExecutor();
  const local = localExecutor();
  try {
    await apply(wasm);
    await apply(local);
    const rust = await readSnapshot(wasm,revision,true,signal);
    const ts = await readSnapshot(local,revision,false,signal);
    expect(ts.presented).toBeUndefined();
    expect(rust.input.rows).toEqual(holdings.rows);
    const ordinary = { rows: [] as typeof holdings.rows };
    for await (const b of wasm.presented(revision,signal)) ordinary.rows.push(...b.rows);
    expect(rust.flags).toEqual(ts.flags);
    expect(rust.presented?.rows).toEqual(ordinary.rows);
    const mixedRevision = readSnapshot(wasm,{...revision,output:2},false,signal);
    await expect(mixedRevision).rejects.toThrow(/revision/i);
    const paged = readSnapshot({ ...local, sqlSnapshot: async () => ({ ...ts, input: { ...ts.input, completeness: { kind:'paged', warnings:[] } } }) }, revision,false,signal);
    await expect(paged).rejects.toThrow(/complete/i);
  } finally { wasm.dispose(); local.dispose(); }
});

const explicit = (...ids: string[]): SelectionSpec => ({ kind: 'explicit', ids });
const none = { kind: 'none' } as const;
async function parity(def: TableDefinition, selection: SelectionSpec, data = holdings) {
  const wasm = await createWasmTestExecutor();
  try {
    await apply(wasm,data,def,selection);
    const result = await readSnapshot(wasm,revision,false,signal);
    expect(result.flags).toEqual(membership(calculateView(data,def,selection),data));
    return result.flags;
  } finally { wasm.dispose(); }
}

it('Rust expands overlapping parents, excludes descendants and retains hidden choices', async () => {
  const def = pivot();
  const groups = calculateView(holdings,def,none).groups;
  const tech = groups.find(g => g.rows[0].groupPath![0].value === 'Tech')!;
  const energy = groups.find(g => g !== tech)!;
  const a2 = tech.children.find(g => g.rows[0].groupPath![1].value === 'A2')!;
  await parity(def,none);
  await parity(def,explicit(tech.id,a2.id));
  await parity(def,{kind:'allMatching',excludedIds:[energy.id,a2.id]});
  await parity({...def,search:'A1'},explicit(tech.id));
  await parity({table:{},search:'A1'},explicit('A1','A2'));
  def.table.pivot!.expanded = true;
  await parity(def,explicit(tech.id));
});

it('Rust uses repeated structural captions, null measures and empty split groups', async () => {
  const data = structuredClone(holdings);
  for (const row of data.rows) row.values.symbol = 'same';
  data.rows[1].values.quantity = null;
  const def = pivot(['sector','symbol'],['lot_id']);
  const tech = calculateView(data,def,none).groups.find(g => g.rows[0].groupPath![0].value === 'Tech')!;
  await parity(def,explicit(tech.children[0].id),data);
  const split = pivot([],['sector']);
  await parity(split,allMatching,data);
  await parity({...split,search:'no-match'},allMatching,data);
});

it('Rust analytical qualification includes null contributors and omits decorative totals', async () => {
  const data = structuredClone(holdings);
  data.rows[1].values.quantity = null;
  const analytical: TableModelV1 = {
    schemaVersion: 1, enabled: true, params: { promotePage: false, filters: [] },
    categories: [{ id: 's', name: 'Industry', sourceFieldId: 'sector', transform: 'native' }],
    measures: [{ id: 'q', sourceFieldId: 'quantity', aggregation: 'sum' }],
    layout: { rows: ['s'], columns: [], values: ['q'] }, formulas: [], checklists: [],
    resultFilters: [{ id: 'small', categoryId: 's', target: { kind: 'measure', id: 'q' }, predicate: 'lt', value: 3 }],
    subtotals: { grandTotal: true, groups: true },
  };
  await parity({ table:{},search:'',analytical },allMatching,data);
  analytical.layout = { rows:[],columns:['s'],values:['q'] };
  await parity({ table:{},search:'',analytical },none,data);
  await parity({ table:{},search:'',analytical },allMatching,data);
});

it('Rust validates continuation batches and empty schema', async () => {
  const data = structuredClone(holdings);
  data.rows = Array.from({length:1100},(_,i) => ({id:String(i),values:{ ...holdings.rows[i%3].values }}));
  data.completeness = { kind:'complete',warnings:[] };
  await parity({table:{},search:''},explicit('503','1099'),data);
  data.rows = [];
  const wasm = await createWasmTestExecutor();
  try {
    await apply(wasm,data,{table:{},search:''},none);
    const empty = await readSnapshot(wasm,revision,true,signal);
    expect(empty.input.columns).toEqual(holdings.columns);
    expect(empty.input.rows).toEqual([]);
    expect(empty.flags).toEqual({filtered:new Uint8Array(),selected:new Uint8Array()});
    expect(empty.presented?.columns).toEqual(holdings.columns);
    expect(empty.presented?.rows).toEqual([]);
  } finally { wasm.dispose(); }
});

it('rejects missing capabilities, invalid masks, identity collisions and every incomplete kind', async () => {
  const wasm = await createWasmTestExecutor();
  try {
    await expect(readSnapshot({...wasm,sqlSnapshot:undefined},revision,false,signal)).rejects.toThrow(/authorized/i);
    await expect(readSnapshot(wasm,revision,false,AbortSignal.abort())).rejects.toMatchObject({ name:'AbortError' });
    for (const kind of ['partial','sample','bounded','paged','unknown'] as const) {
      const input = { ...holdings, completeness:{kind,warnings:[]} };
      const e = await createWasmTestExecutor();
      try {
        await apply(e,input);
        await expect(readSnapshot(e,revision,false,signal)).rejects.toThrow(/complete/i);
      } finally { e.dispose(); }
    }
    await apply(wasm);
    const result = await readSnapshot(wasm,revision,false,signal);
    const override = { ...wasm, sqlSnapshot: async () => result };
    result.flags.filtered[0] = 0;
    await expect(readSnapshot(override,revision,false,signal)).rejects.toThrow(/mask/i);
    result.flags.filtered[0] = 1;
    result.input.rows[0].id = result.input.rows[1].id;
    await expect(readSnapshot(override,revision,false,signal)).rejects.toThrow(/identity/i);
  } finally { wasm.dispose(); }
});

it('refuses malformed continuations, masks, counts and early or absent final flags', async () => {
  const flags = membership(calculateView(holdings,pivot(),allMatching),holdings);
  const [full] = snapshotBatches(holdings,flags,{revision,requestId:'q',completeness:holdings.completeness,diagnostics:[]},'id');
  const first = {...full,rows:full.rows.slice(0,1),masks:[3],final:false};
  const last = {...full,rows:full.rows.slice(1),masks:[3,3],sequence:1,columns:undefined,provenance:undefined,freshness:undefined};
  async function* stream(...items: SubsetBatch[]) { yield* items; }
  for (const corrupt of [{sequence:2},{transferId:'other'},{requestId:'other'},{revision:{...revision,model:2}},
    {masks:[3,2]},{masks:[3]},{inputCount:4},{final:false},{columns:full.columns}]) {
    await expect(collectSnapshot(revision,stream(first,{...last,...corrupt}),undefined,signal)).rejects.toThrow();
  }
  await expect(collectSnapshot(revision,stream({...first,final:true}),undefined,signal)).rejects.toThrow();
  await expect(collectSnapshot(revision,stream(first),undefined,signal)).rejects.toThrow();
  await expect(collectSnapshot(revision,stream(first,last,last),undefined,signal)).rejects.toThrow();
});

it('charges raw and presented batches across aliases and stops before the next read', async () => {
  const { snapshotBudget } = await import('./transfer');
  const flags = membership(calculateView(holdings,pivot(),allMatching),holdings);
  const [full] = snapshotBatches(holdings,flags,{revision,requestId:'q',completeness:holdings.completeness,diagnostics:[]},'id');
  const budget = snapshotBudget(1024);
  async function* input() { yield full; }
  await collectSnapshot(revision, input(), undefined, signal, budget);
  let next = false;
  async function* presented() {
    yield { ...full, masks: undefined, inputCount: undefined, final: false,
      provenance: {...full.provenance!, presentation: {scope:'presented' as const,revision,rowCount:4}},
      rows: full.rows.map(row => ({...row, values: {...row.values, symbol: '€'.repeat(95)}})) };
    next = true;
  }
  await expect(collectSnapshot(revision, input(), presented(), signal, budget)).rejects.toThrow('SQL_INPUT_BYTES');
  expect(next).toBe(false);
});
