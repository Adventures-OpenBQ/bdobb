// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTableResult, TABLE_BLOCK_SIZE, TABLE_CACHE_BLOCKS } from './useTableResult';
import { createTableExecutionStore } from '../stores/tableExecutionStore';
import { createWorkerExecutor } from '../lib/tableExecution/workerClient';
import { Boundary } from '../test/tableWorkerBoundary';
import { holdings, sqlCard } from '../lib/linkedSql/fixtures';
import { input } from '../lib/tableExecution/fixtures';
import { ExecutionProtocolError } from '../lib/tableExecution/validation';
import type { Dashboard } from '../lib/types';
import type { RowBlock, TotalResult } from '../lib/tableExecution/types';
afterEach(() => vi.restoreAllMocks());
async function setup(dataset = input) {
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new Boundary() as unknown as Worker), source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(dataset) }) }) });
  store.syncDashboard({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [{ id: 'w', widgetId: 'local_table', backendId: 'builtin', params: { file: 'x' }, layout: { x: 0, y: 0, w: 1, h: 1 } }] }] } as Dashboard);
  store.ensureTable('d', 'w'); await store.settled('d');
  return store;
}
it('totalAndRowsActivateTogether and oldRowsStayVisibleWhileUpdating', async () => {
  const store = await setup();
  const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const old = hook.result.current.blocks[0];
  const e = store.readExecutor('d', 'w')!;
  const totals = e.totals.bind(e); let release!: (t: TotalResult) => void;
  e.totals = async (...args) => { const t = await totals(...args); return new Promise(r => { release = () => r(t); }); };
  await act(async () => { store.updateDefinition('d', 'w', { table: {}, search: 'A' }, { kind: 'none' }); await store.settled('d'); });
  expect(hook.result.current.blocks[0]).toBe(old);
  expect(hook.result.current.view.status).toBe('updating');
  await act(async () => release(undefined as never));
  await waitFor(() => expect(hook.result.current.blocks[0].rows).toHaveLength(2));
  expect(hook.result.current.totals?.revision).toEqual(hook.result.current.blocks[0].revision);
});
it('lateExpandedBlockCannotAttachToNewSchema', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const e = store.readExecutor('d', 'w')!; const rows = e.rows.bind(e); let release!: () => void;
  e.rows = async (...args) => { const b = await rows(...args); if (args[1].offset !== 0) return new Promise<RowBlock>(r => { release = () => r(b); }); return b; };
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
  await waitFor(() => expect(release).toBeDefined());
  await act(async () => { store.updateDefinition('d', 'w', { table: { hidden: ['team'] }, search: '' }, { kind: 'none' }); await store.settled('d'); });
  await waitFor(() => expect(hook.result.current.view.ready?.columns.some(c => c.id === 'team')).toBe(false));
  await act(async () => release());
  expect(hook.result.current.hierarchy?.pages).toEqual(new Set(['[[],0]']));
  expect(hook.result.current.blocks).toHaveLength(1);
});
it('selectAllDoesNotEnumerateCachedRows', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  await act(async () => { store.updateDefinition('d', 'w', store.readView('d', 'w').definition, { kind: 'allMatching', excludedIds: [] }); await store.settled('d'); });
  expect(store.readView('d', 'w').selection).toEqual({ kind: 'allMatching', excludedIds: [] });
});

it('cache evicts old blocks and caps each read without materializing the full result', async () => {
  const dataset = { ...input, rows: Array.from({ length: 2000 }, (_, i) => ({ id: `r${i}`, values: { revenue: i, region: 'A', team: String(i), date: '2026-01-01' } })) };
  const store = await setup(dataset); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  for (let offset = 100; offset < 1600; offset += 100) {
    act(() => hook.result.current.requestRows({ groupPath: [], offset, limit: 2000 }));
    await waitFor(() => expect(hook.result.current.blocks.some(b => b.offset === offset)).toBe(true));
  }
  expect(hook.result.current.blocks).toHaveLength(TABLE_CACHE_BLOCKS);
  expect(hook.result.current.blocks.every(b => b.rows.length <= TABLE_BLOCK_SIZE)).toBe(true);
  expect(hook.result.current.blocks.some(b => b.offset === 0)).toBe(false);
  expect(hook.result.current.view.ready?.topLevelCount).toBe(2000);
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 0, limit: 100 }));
  await waitFor(() => expect(hook.result.current.blocks.some(b => b.offset === 0)).toBe(true));
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 100, limit: 100 }));
  await waitFor(() => expect(hook.result.current.blocks.some(b => b.offset === 100)).toBe(true));
  hook.unmount(); store.disposeDashboard('d');
});
it('bounds outstanding scroll reads when the worker is slow', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const signals: AbortSignal[] = [];
  store.readExecutor('d', 'w')!.rows = async (_revision, _request, signal) => {
    signals.push(signal); return new Promise<RowBlock>(() => {});
  };
  act(() => { for (let offset = 100; offset < 5000; offset += 100) hook.result.current.requestRows({ groupPath: [], offset, limit: 100 }); });
  expect(signals.filter(s => !s.aborted).length).toBeLessThanOrEqual(TABLE_CACHE_BLOCKS);
  hook.unmount();
  expect(signals.every(signal => signal.aborted)).toBe(true);
  store.disposeDashboard('d');
});
it('successful block retry clears its delivery error', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const executor = store.readExecutor('d', 'w')!, rows = executor.rows.bind(executor);
  let fail = true;
  executor.rows = async (...args) => { if (fail) { fail = false; throw new Error('transport failure'); } return rows(...args); };
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
  await waitFor(() => expect(hook.result.current.view.error).toBe('Could not load table rows'));
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(2));
  expect(hook.result.current.view.error).toBeUndefined();
  hook.unmount(); store.disposeDashboard('d');
});
it('a read superseded by a newer view shows no error', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const executor = store.readExecutor('d', 'w')!;
  executor.rows = async () => { throw new ExecutionProtocolError('REVISION_MISMATCH', 'Table view superseded'); };
  act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
  await new Promise(r => setTimeout(r, 20));
  expect(hook.result.current.view.error).toBeUndefined();
  hook.unmount();
  store.disposeDashboard('d');
});

it('publishes width metadata without rereading rows or totals or discarding cached blocks', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(2));
    const before = hook.result.current, admitted = store.readView('d', 'w');
    const executor = store.readExecutor('d', 'w')!;
    const rows = vi.spyOn(executor, 'rows'), totals = vi.spyOn(executor, 'totals');
    for (const widths of [{ revenue: 210 }, { revenue: 320 }, undefined]) {
      await act(async () => { store.updateDefinition('d', 'w', { ...admitted.definition, table: widths ? { widths } : {} }, admitted.selection); });
      const current = store.readView('d', 'w');
      expect(current.active).toBe(admitted.active);
      expect(hook.result.current.view.ready).toBe(current.ready);
      expect(hook.result.current.view.ready!.inspection.definition.table.widths).toEqual(widths);
      expect(hook.result.current.blocks).toBe(before.blocks);
      expect(hook.result.current.totals).toBe(before.totals);
    }
    expect(rows).not.toHaveBeenCalled(); expect(totals).not.toHaveBeenCalled();
    expect(admitted.ready!.inspection.definition.table.widths).toBeUndefined();
  } finally { hook.unmount(); store.disposeDashboard('d'); }
});

it('keeps an in-flight scroll block valid across a width-only publication', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const executor = store.readExecutor('d', 'w')!, original = executor.rows.bind(executor);
    let signal: AbortSignal | undefined;
    const rows = vi.spyOn(executor, 'rows').mockImplementation(async (...args) => {
      const block = await original(...args);
      if (args[1].offset === 2) { signal = args[2]; await gate; }
      return block;
    });
    const totals = vi.spyOn(executor, 'totals');
    act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
    await waitFor(() => expect(signal).toBeDefined());
    const view = store.readView('d', 'w');
    await act(async () => { store.updateDefinition('d', 'w', { ...view.definition, table: { widths: { revenue: 210 } } }, view.selection); });
    expect(signal!.aborted).toBe(false);
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(2));
    expect(hook.result.current.blocks[1].offset).toBe(2);
    expect(hook.result.current.view.ready!.inspection.definition.table.widths).toEqual({ revenue: 210 });
    expect(rows).toHaveBeenCalledTimes(1); expect(totals).not.toHaveBeenCalled();
  } finally { release(); hook.unmount(); store.disposeDashboard('d'); }
});

it('joins initial rows and delayed totals with the latest width metadata without restarting reads', async () => {
  const store = await setup(), executor = store.readExecutor('d', 'w')!;
  const original = executor.totals.bind(executor);
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  const totals = vi.spyOn(executor, 'totals').mockImplementation(async (...args) => { const result = await original(...args); await gate; return result; });
  const rows = vi.spyOn(executor, 'rows');
  const hook = renderHook(() => useTableResult('d', 'w', store));
  try {
    await waitFor(() => expect(totals).toHaveBeenCalledTimes(1));
    expect(hook.result.current.blocks).toHaveLength(0);
    const view = store.readView('d', 'w');
    await act(async () => { store.updateDefinition('d', 'w', { ...view.definition, table: { widths: { revenue: 250 } } }, view.selection); });
    expect(hook.result.current.blocks).toHaveLength(0);
    expect(rows).toHaveBeenCalledTimes(1); expect(totals).toHaveBeenCalledTimes(1);
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    expect(hook.result.current.view.ready).toBe(store.readView('d', 'w').ready);
    expect(hook.result.current.view.ready!.inspection.definition.table.widths).toEqual({ revenue: 250 });
    expect(hook.result.current.totals!.revision).toEqual(hook.result.current.blocks[0].revision);
  } finally { release(); hook.unmount(); store.disposeDashboard('d'); }
});

it('still joins fresh rows and totals after filters, selection, Refresh and source replacement', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const executor = store.readExecutor('d', 'w')!;
    const rows = vi.spyOn(executor, 'rows'), totals = vi.spyOn(executor, 'totals');
    const changes = [
      () => store.updateDefinition('d', 'w', { table: {}, search: 'A' }, { kind: 'none' }),
      () => store.updateDefinition('d', 'w', store.readView('d', 'w').definition, { kind: 'allMatching', excludedIds: [] }),
      () => store.refresh('d', 'w'),
      () => store.syncDashboard({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [{ id: 'w', widgetId: 'local_table', backendId: 'builtin', params: { file: 'replacement' }, layout: { x: 0, y: 0, w: 1, h: 1 }, tableDefinition: store.readView('d', 'w').definition, tableSelection: store.readView('d', 'w').selection }] }] } as Dashboard),
    ];
    for (const change of changes) {
      const previous = hook.result.current;
      rows.mockClear(); totals.mockClear();
      await act(async () => { change(); await store.settled('d'); });
      await waitFor(() => expect(hook.result.current.view.active).toBe(store.readView('d', 'w').active));
      expect(hook.result.current.view.active).not.toEqual(previous.view.active);
      expect(hook.result.current.blocks).not.toBe(previous.blocks);
      expect(rows).toHaveBeenCalledTimes(1); expect(totals).toHaveBeenCalledTimes(1);
      expect(hook.result.current.blocks[0].revision).toEqual(hook.result.current.view.active);
      expect(hook.result.current.totals!.revision).toEqual(hook.result.current.view.active);
    }
    expect(hook.result.current.view.selection).toEqual({ kind: 'allMatching', excludedIds: [] });
  } finally { hook.unmount(); store.disposeDashboard('d'); }
});

it('retains the last delivered width metadata while the next result is joining its rows and totals', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const view = store.readView('d', 'w');
    await act(async () => { store.updateDefinition('d', 'w', { ...view.definition, table: { widths: { revenue: 250 } } }, view.selection); });
    const old = hook.result.current;
    const executor = store.readExecutor('d', 'w')!, original = executor.totals.bind(executor);
    vi.spyOn(executor, 'totals').mockImplementation(async (...args) => { const result = await original(...args); await gate; return result; });
    await act(async () => { store.updateDefinition('d', 'w', { ...store.readView('d', 'w').definition, search: 'A' }, view.selection); await store.settled('d'); });
    expect(hook.result.current.view.status).toBe('updating');
    expect(hook.result.current.blocks).toBe(old.blocks);
    expect(hook.result.current.totals).toBe(old.totals);
    expect(hook.result.current.view.ready!.inspection.definition.table.widths).toEqual({ revenue: 250 });
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.view.status).toBe('ready'));
    expect(hook.result.current.blocks[0].rows).toHaveLength(2);
    expect(hook.result.current.view.ready!.inspection.definition.table.widths).toEqual({ revenue: 250 });
  } finally { release(); hook.unmount(); store.disposeDashboard('d'); }
});

it('does not reread a completed block before React publishes its queued snapshot', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const executor = store.readExecutor('d', 'w')!, original = executor.rows.bind(executor);
    let completed!: () => void; const response = new Promise<void>(resolve => { completed = resolve; });
    const rows = vi.spyOn(executor, 'rows').mockImplementation(async (...args) => {
      const block = await original(...args); completed(); return block;
    });
    await act(async () => {
      hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 });
      await response;
      // Keep React's publication batched while the read's promise chain completes.
      for (let i = 0; i < 8; i++) await Promise.resolve();
      expect(hook.result.current.blocks).toHaveLength(1);
      hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 });
    });
    expect(rows).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(2));
    expect(hook.result.current.blocks[1].offset).toBe(2);
  } finally { hook.unmount(); store.disposeDashboard('d'); }
});

it('expands a completed short read when a larger range arrives before publication', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const executor = store.readExecutor('d', 'w')!, original = executor.rows.bind(executor);
    let completed!: () => void; const response = new Promise<void>(resolve => { completed = resolve; });
    const rows = vi.spyOn(executor, 'rows').mockImplementation(async (...args) => {
      const block = await original(...args); completed(); return block;
    });
    await act(async () => {
      hook.result.current.requestRows({ groupPath: [], offset: 1, limit: 1 });
      await response;
      for (let i = 0; i < 8; i++) await Promise.resolve();
      expect(hook.result.current.blocks).toHaveLength(1);
      hook.result.current.requestRows({ groupPath: [], offset: 1, limit: 2 });
    });
    expect(rows).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(hook.result.current.blocks.find(b => b.offset === 1)?.rows).toHaveLength(2));
  } finally { hook.unmount(); store.disposeDashboard('d'); }
});

// Recovered named main/V10 regression cases; identical existing tests are reused.
import { describe as retainedMainSuite } from "vitest";
retainedMainSuite("Preserved walk-public/main feature regressions", () => {

it('clears delivered row caches when privileged activation is evicted', async () => {
  const store = await setup(); const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  act(() => store.disposeDashboard('d'));
  expect(hook.result.current.blocks).toEqual([]);
  expect(hook.result.current.totals).toBeUndefined();
  expect(hook.result.current.view.active).toBeUndefined();
});
});

it.each([false, true])('does not redisplay private rows or errors after SQL review (batched=%s)', async batched => {
  const source = { ...sqlCard, id: 'lots', widgetId: 'local_table', linkedSql: undefined, params: { file: 'lots.csv' } };
  const query = { version: 1 as const, sources: [{ alias: 'items', sourceWidgetId: source.id }], sql: 'SELECT * FROM items' };
  const target = { ...sqlCard, linkedSql: query };
  let hold = false, release: (() => void) | undefined;
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new Boundary() as unknown as Worker);
      if (id === target.id && hold) {
        const rows = executor.rows.bind(executor);
        executor.rows = async (...args) => {
          await new Promise<void>(resolve => { release = resolve; });
          return rows(...args);
        };
      }
      return executor;
    },
    sqlExecutor: { async run() { return structuredClone(holdings); } },
    source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(holdings) }) }),
  });
  store.acquireDashboard({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [source, target] }] });
  await store.settled('d');
  const approve = async () => {
    store.grantSql('d', target.id, query);
    store.ensureTable('d', target.id);
    await store.settled('d');
  };
  await approve();
  const hook = renderHook(() => useTableResult('d', target.id, store));
  try {
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    const previous = hook.result.current.blocks[0];
    store.readExecutor('d', target.id)!.rows = async () => { throw Error('transport failure'); };
    act(() => hook.result.current.requestRows({ groupPath: [], offset: 2, limit: 1 }));
    await waitFor(() => expect(hook.result.current.view.error).toBe('Could not load table rows'));
    hold = true;
    if (!batched) {
      act(() => store.revokeSql('d', target.id));
      expect(hook.result.current.blocks).toEqual([]);
      expect(hook.result.current.totals).toBeUndefined();
    }
    await act(async () => {
      if (batched) store.revokeSql('d', target.id);
      await approve();
    });
    await waitFor(() => expect(release).toBeDefined());
    expect(hook.result.current.blocks).toEqual([]);
    expect(hook.result.current.totals).toBeUndefined();
    expect(hook.result.current.view.ready).toBeUndefined();
    expect(hook.result.current.view.error).toBeUndefined();
    await act(async () => release!());
    await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
    expect(hook.result.current.blocks[0]).not.toBe(previous);
    expect(hook.result.current.totals?.revision).toEqual(store.readView('d', target.id).active);
  } finally {
    hook.unmount();
    store.disposeDashboard('d');
  }
});

it('pins visible pages beyond the background budget and releases them on viewport change', async () => {
  const dataset = {...input, rows:Array.from({length:3000},(_,i)=>({id:String(i),values:{revenue:i}}))};
  const store = await setup(dataset);
  const hook = renderHook(()=>useTableResult('d','w',store));
  await waitFor(()=>expect(hook.result.current.blocks).toHaveLength(1));
  const rows = vi.spyOn(store.readExecutor('d','w')!, 'rows');
  const pages = Array.from({length:14},(_,i)=>({groupPath:[],offset:i*100,limit:100}));
  act(()=>hook.result.current.requestVisible(pages));
  await waitFor(()=>expect(hook.result.current.blocks).toHaveLength(14));
  act(()=>hook.result.current.requestVisible(pages));
  expect(rows).toHaveBeenCalledTimes(13);
  act(()=>hook.result.current.requestVisible([]));
  expect(hook.result.current.blocks).toHaveLength(TABLE_CACHE_BLOCKS);
  hook.unmount(); store.disposeDashboard('d');
});

it('discovers offscreen group paths without populating the row cache and drops a superseded scan', async () => {
  const dataset = {...input, rows:Array.from({length:105}, (_,i) => ({
    id:String(i), values:{...input.rows[0].values, region:'Region'+i}
  }))};
  const store = await setup(dataset);
  const definition = {table:{pivot:{enabled:true,grouping:['region'],split:[]}},search:''};
  store.updateDefinition('d','w',definition,{kind:'none'});
  await store.settled('d');
  const hook = renderHook(()=>useTableResult('d','w',store));
  await waitFor(()=>expect(hook.result.current.hierarchy?.groups.size).toBe(100));
  const executor = store.readExecutor('d','w')!;
  const rows = executor.rows.bind(executor);
  let release!: () => void;
  let pending!: AbortSignal;
  executor.rows = async (...args) => {
    const block = await rows(...args);
    if (args[1].offset === 100) {
      pending = args[2];
      await new Promise<void>(resolve=>{release=resolve;});
    }
    return block;
  };
  const scan = hook.result.current.discover(1);
  await waitFor(()=>expect(release).toBeDefined());
  const search = async (search:string) => act(async () => {
    store.updateDefinition('d','w',{...definition,search},{kind:'none'});
    await store.settled('d');
  });
  await search('Region104');
  expect(pending.aborted).toBe(true);
  release();
  expect(await scan).toBeUndefined();
  await waitFor(()=>expect(hook.result.current.hierarchy?.groups.size).toBe(1));
  executor.rows = rows;
  await search('');
  await waitFor(()=>expect(hook.result.current.hierarchy?.groups.size).toBe(100));
  await act(async () => {
    const paths = await hook.result.current.discover(1);
    expect(new Set(paths).size).toBe(105);
  });
  expect(hook.result.current.hierarchy?.groups.size).toBe(105);
  expect(hook.result.current.blocks).toHaveLength(1);
  hook.unmount();
  store.disposeDashboard('d');
});

it('prefetches only with a scroll sample, promotes visible reads and cancels abandoned ones', async () => {
  const dataset = { ...input, rows: Array.from({ length: 1000 }, (_, i) => ({
    id: String(i), values: { revenue: i, region: 'A', team: String(i), date: '2026-01-01' },
  })) };
  const store = await setup(dataset);
  const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const executor = store.readExecutor('d', 'w')!;
  const calls: Array<{ offset: number; signal: AbortSignal }> = [];
  executor.rows = async (_, request, signal) => {
    calls.push({ offset: request.offset, signal });
    return new Promise<RowBlock>(() => {});
  };
  const show = (offset: number, y?: number) => act(() =>
    hook.result.current.requestVisible([{ groupPath: [], offset, limit: TABLE_BLOCK_SIZE }], y));
  show(0);
  expect(calls).toHaveLength(0);
  show(0, 0);
  expect(calls.map(c => c.offset)).toEqual([100]);
  show(100, 2500);
  expect(calls.map(c => c.offset)).toEqual([100, 200]);
  show(700, 17500);
  expect(calls[0].signal.aborted).toBe(false);
  expect(calls[1].signal.aborted).toBe(true);
  expect(calls.map(c => c.offset)).toEqual([100, 200, 700, 800]);
  hook.unmount();
  expect(calls.every(c => c.signal.aborted)).toBe(true);
});

it('keeps a failed prefetch off the visible error path and retries on demand', async () => {
  const dataset = { ...input, rows: Array.from({ length: 120 }, (_, i) => ({
    id: String(i), values: { revenue: i, region: 'A', team: String(i), date: '2026-01-01' },
  })) };
  const store = await setup(dataset);
  const hook = renderHook(() => useTableResult('d', 'w', store));
  await waitFor(() => expect(hook.result.current.blocks).toHaveLength(1));
  const executor = store.readExecutor('d', 'w')!;
  const rows = executor.rows.bind(executor);
  let attempts = 0;
  executor.rows = async (...args) => {
    if (++attempts === 1) throw new Error('prefetch failed');
    return rows(...args);
  };
  const show = (offset: number) => hook.result.current.requestVisible(
    [{ groupPath: [], offset, limit: TABLE_BLOCK_SIZE }], offset * 25,
  );
  await act(async () => show(0));
  expect(attempts).toBe(1);
  expect(hook.result.current.view.active).toBeDefined();
  expect(hook.result.current.view.error).toBeUndefined();
  act(() => show(100));
  await waitFor(() => expect(hook.result.current.blocks.some(b => b.offset === 100)).toBe(true));
  expect(attempts).toBe(2);
  hook.unmount();
});
