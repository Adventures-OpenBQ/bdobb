// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it, vi } from 'vitest';
import { pivotColumns, pivotSummary } from './pivotFrame';
import { calculateOwnedView } from './engine';
import type { TableDefinition } from './types';
import { createWorkerExecutor } from './workerClient';
import { createWorkerHandler } from './table.worker';
import { input, revision } from './fixtures';
import type { WidgetDataset } from '../widgetData/types';

const metadata: WidgetDataset = { ...input, columns: [
  {id: 'region', label: 'Region', dtype: 'text'},
  {id: 'revenue', label: 'Revenue', dtype: 'number'},
], rows: [] };

function frame(value = -0) {
  const enc = new TextEncoder();
  const word = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
  const text = (s: string) => {
    const bytes = enc.encode(s);
    return [...word(0), ...word(bytes.length + 4), ...word(bytes.length), ...bytes];
  };
  const totals = enc.encode(JSON.stringify([['r', ['東', '0'], 2]]));
  const numeric = new ArrayBuffer(8);
  new DataView(numeric).setFloat64(0, value, true);
  return new Uint8Array([...enc.encode('PVT1'), ...word(1), ...word(2), ...word(totals.length),
    ...totals, ...word(2), ...text('r'), ...text('東'), ...word(1), ...word(8), ...new Uint8Array(numeric)]).buffer;
}

it('preserves group counts, multibyte text, negative zero and own prototype-named fields', () => {
  const b = frame();
  const summary = pivotSummary(b, metadata, [0]);
  expect(summary.counts?.get('東')).toBe(2);
  expect(summary.totals).toEqual([['r', ['東', '0'], 2]]);
  const columns = pivotColumns(b, {...metadata, columns: [{...metadata.columns[0], id:'__proto__'}, metadata.columns[1]]});
  expect(columns.ids).toEqual(['r']);
  expect(columns.read(0,'__proto__')).toBe('東');
  expect(columns.read(0,'revenue')).toBe(-0);
});

it('rejects truncation, invalid sizes, nonfinite numbers, bad tags and trailing data', () => {
  const b = frame();
  for (let i=0;i<b.byteLength;i++) expect(() => pivotColumns(b.slice(0,i),metadata)).toThrow();
  for (const i of [0,4,8,12,b.byteLength-16,b.byteLength-12]) {
    const bad=b.slice(0);
    new DataView(bad).setUint32(i,0xffffffff,true);
    expect(() => pivotColumns(bad,metadata)).toThrow();
  }
  expect(() => pivotColumns(frame(Infinity),metadata)).toThrow();
  expect(() => pivotColumns(new Uint8Array([...new Uint8Array(b),0]).buffer,metadata)).toThrow();
});

it('keeps numeric values in the frame and rejects duplicate field names', () => {
  const bytes = frame(42);
  const columns = pivotColumns(bytes, metadata);
  new DataView(bytes).setFloat64(bytes.byteLength - 8, 17, true);
  expect(columns.read(0, 'revenue')).toBe(17);
  expect(columns.read(0, 'constructor')).toBeUndefined();
  expect(() => pivotColumns(bytes, {...metadata, columns: [
    metadata.columns[0], {...metadata.columns[1], id:'region'},
  ]})).toThrow();
});

it.each([[], ['team']].map(split => ({split})))('matches grouped output without input or detail rows for split $split', ({split}) => {
  const data: WidgetDataset = {...metadata, columns: [...metadata.columns, {id:'team', label:'Team', dtype:'text'}]};
  const rows = input.rows.map(({id,values}) => ({id, values:{...values}}));
  const def: TableDefinition = {search:'', table:{pivot:{
    enabled:true, grouping:['region'], split, aggregationFns:{revenue:'sum'}, keyEncoding:'typed-v1',
  }}};
  const reference = calculateOwnedView({...data,rows}, def, {kind:'none'});
  const indexed = {ids: rows.map(row => row.id), read: (i:number, field:string) => rows[i].values[field] as string | number};
  const calculate = (model: TableDefinition) => calculateOwnedView(data, model, {kind:'none'}, true,
    undefined, [], undefined, undefined, undefined, indexed);
  const view = calculate(def);
  expect(view.columns).toEqual(reference.columns);
  expect(view.selectionEligibleRows).toEqual(reference.selectionEligibleRows);
  expect(view.detailMembership).toEqual(reference.detailMembership);
  const compact = calculateOwnedView(data, def, {kind:'none'}, true, undefined, [], undefined,
    undefined, undefined, {...indexed, groupsOnly:true});
  expect(compact.detailMembership).toBeUndefined();
  expect(compact.selectionEligibleRows).toEqual(view.selectionEligibleRows);
  expect(view.logicalRows).toEqual(view.selectionEligibleRows);
  expect(data.rows).toEqual([]);
  expect(() => calculate({...def, search:'A'})).toThrow();
  expect(() => calculate({search:'', table:{}})).toThrow();
});

it('transfers the original buffer and reloads only after a worker restart', async () => {
  const workers: Stub[] = [];
  class Stub {
    onmessage?: (e:MessageEvent)=>void;
    onerror?: ()=>void;
    handler = createWorkerHandler(data => this.onmessage?.({data} as MessageEvent));
    postMessage(message: unknown, transfer: Transferable[] = []) {
      const packet=structuredClone(message,{transfer}) as {pivotFrame?:ArrayBuffer};
      if (packet.pivotFrame) {
        expect(pivotColumns(packet.pivotFrame,metadata).read(0,'revenue')).toBe(42);
      }
      void this.handler(packet);
    }
    terminate() {}
  }
  const executor=createWorkerExecutor('source',()=>{
    const w=new Stub(); workers.push(w);
    return w as unknown as Worker;
  });
  const signal=new AbortController().signal;
  const original=frame(42);
  const reload=vi.fn(async()=>frame(42));
  try {
    await executor.registerPivotFrame!(metadata,original,reload,1,signal);
    expect(original.byteLength).toBe(0);
    await executor.applyModel({table:{pivot:{enabled:true,grouping:['region'],split:[],aggregationFns:{revenue:'sum'},keyEncoding:'typed-v1'}},search:''},{kind:'none'},revision,signal);
    const read=async()=> (await executor.rows(revision,{groupPath:[],offset:0,limit:1},signal)).rows[0];
    expect((await read()).values.revenue).toBe(42);
    expect(reload).not.toHaveBeenCalled();
    workers[0].onerror?.();
    expect((await read()).values.revenue).toBe(42);
    expect(reload).toHaveBeenCalledOnce();
    expect(workers.length).toBe(2);
    await executor.applyModel({table:{pivot:{enabled:true,grouping:['region'],split:[],aggregationFns:{revenue:'sum'},keyEncoding:'typed-v1'}},search:''},{kind:'none'},revision,signal);
    expect((await read()).values.revenue).toBe(42);
    expect(reload).toHaveBeenCalledTimes(2);
  } finally { executor.dispose(); }
});
