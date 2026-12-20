// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createTableExecutionStore, type BackendRequest } from './tableExecutionStore';
import { useWidgetRegistryStore } from './widgetRegistryStore';
import { preparePrices } from '../lib/widgetData/chartRecipes/input';
import { fetchWidgetData } from '../lib/dataClient';
import { backend, card as fixtureCard, widget } from '../test/fixtures';
import { startMockServer } from '../test/mockServer';
import { readFinancialEvidence, type BackendAcquisition } from '../lib/widgetData/chartRecipes/financialEvidence';
import { dividendEvidence, dividendRow } from '../test/fixtures/financialEvidence';
import { readEtfEvidence, type BackendEtfAcquisition } from '../lib/widgetData/chartRecipes/etfEvidence';
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: globalThis.fetch }));
import { priceFields } from '../lib/widgetData/chartRecipes/fixtures';
import { WORKER_MAX_CELLS } from '../lib/tableExecution/eligibility';
import { createTableProvider } from '../lib/tableExecution/rust/providerFactory';
import { providerHandler } from '../test/tableProviderBoundary';
import { grant, requireAccess } from '../lib/linkedSql/trust';
import { valuationDefinition } from '../lib/linkedSql/fixtures';
import { input } from '../lib/tableExecution/fixtures';
import type { ExecutionRequest } from '../lib/tableExecution/types';
import type { DashboardCard, Dashboard } from '../lib/types';
describe.each(['typescript','rust'] as const)('%s provider', engine => {
 const createWorkerExecutor=(id:string,factory:()=>Worker)=>createTableProvider(id,engine,{workerFactory:factory});
 const createWorkerHandler=(send:Parameters<typeof providerHandler>[1])=>providerHandler(engine,send);
 beforeEach(()=>{vi.stubEnv('DEV',true);vi.stubEnv('VITE_TABLE_ENGINE',engine);});
 afterEach(()=>vi.unstubAllEnvs());
class WorkerBoundary {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  handler = createWorkerHandler(data => this.onmessage?.({ data } as MessageEvent));
  postMessage(data: ExecutionRequest) {
    void this.handler(data);
  }
  terminate() {
  }
}
const card = (id: string, source?: string): DashboardCard => ({ id, widgetId: 'local_table', backendId: 'builtin', params: { file: id }, layout: { x: 0, y: 0, w: 1, h: 1 }, ...(source ? { linkedSource: { kind: 'widget', sourceWidgetId: source } } : {}) });
const dashboard = (cards: DashboardCard[]) => ({ id: 'd', tabs: [{ id: 'tab', name: 'Tab', cards }] } as Dashboard);
function setup(cards: DashboardCard[]) {
  let acquisitions = 0;
  const registered = new Map<string, typeof input>();
  const store = createTableExecutionStore({ executor: id => {
      const e = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const register = e.registerInput.bind(e);
      e.registerInput = async (data, rev, signal) => {
        registered.set(id, structuredClone(data));
        await register(data, rev, signal);
      };
      return e;
    }, source: () => ({ acquire: async () => {
        acquisitions++;
        return { kind: 'dataset', dataset: structuredClone(input) };
      } }) });
  store.syncDashboard(dashboard(cards));
  return { store, registered, acquisitions: () => acquisitions };
}
it('notifies scoped view consumers only for their own changed snapshot', async () => {
  const { store } = setup([card('root'), card('other')]);
  store.ensureTable('d', 'root'); store.ensureTable('d', 'other'); await store.settled('d');
  const root = vi.fn(), other = vi.fn(), global = vi.fn();
  const stopRoot = store.subscribeView('d', 'root', root);
  const stopOther = store.subscribeView('d', 'other', other);
  const stopGlobal = store.subscribe(global);
  store.syncDashboard(dashboard([card('root'), card('other')]));
  expect(root).not.toHaveBeenCalled(); expect(other).not.toHaveBeenCalled();
  const before = store.readView('d', 'other');
  store.updateDefinition('d', 'root', { ...store.readView('d', 'root').definition, table: { widths: { revenue: 240 } } }, { kind: 'none' });
  expect(root).toHaveBeenCalledTimes(1); expect(other).not.toHaveBeenCalled();
  expect(global).toHaveBeenCalled(); expect(store.readView('d', 'other')).toBe(before);
  stopRoot(); stopOther(); stopGlobal(); store.disposeDashboard('d');
});
it('keeps scoped delivery current when a listener publishes another view', async () => {
  const { store } = setup([card('root'), card('other')]);
  store.ensureTable('d', 'root'); store.ensureTable('d', 'other'); await store.settled('d');
  const other = vi.fn();
  const stopOther = store.subscribeView('d', 'other', other);
  const stopRoot = store.subscribeView('d', 'root', () => {
    store.updateDefinition('d', 'other', { ...store.readView('d', 'other').definition, table: { widths: { revenue: 270 } } }, { kind: 'none' });
  });
  store.updateDefinition('d', 'root', { ...store.readView('d', 'root').definition, table: { widths: { revenue: 240 } } }, { kind: 'none' });
  expect(other).toHaveBeenCalledTimes(1);
  expect(store.readView('d', 'other').definition.table.widths).toEqual({ revenue: 270 });
  stopRoot(); stopOther(); store.disposeDashboard('d');
});
it('scoped subscriptions discover registered views and release idempotently', async () => {
  const { store } = setup([]), first = vi.fn(), second = vi.fn(), otherOwner = vi.fn();
  const stopFirst = store.subscribeView('d', 'root', first);
  const stopSecond = store.subscribeView('d', 'root', second);
  const stopOther = store.subscribeView('other', 'root', otherOwner);
  store.syncDashboard(dashboard([card('root')])); store.ensureTable('d', 'root'); await store.settled('d');
  expect(first).toHaveBeenCalled(); expect(second).toHaveBeenCalled(); expect(otherOwner).not.toHaveBeenCalled();
  first.mockClear(); second.mockClear(); stopFirst(); stopFirst();
  store.disposeDashboard('d');
  expect(first).not.toHaveBeenCalled(); expect(second).toHaveBeenCalledTimes(1);
  stopSecond(); stopOther();
  const reused = vi.fn(), stopReused = store.subscribeView('d', 'root', reused);
  stopSecond(); store.syncDashboard(dashboard([card('root')]));
  expect(reused).toHaveBeenCalledTimes(1); stopReused(); store.disposeDashboard('d'); store.disposeDashboard('other');
});
it('releases placeholder snapshots across table registration and runtime disposal',()=>{
 const {store}=setup([]);
 const before=store.readView('d','root');expect(store.readView('d','root')).toBe(before);
 store.syncDashboard(dashboard([card('root')]));store.syncDashboard(dashboard([]));
 expect(store.readView('d','root')).not.toBe(before);
 const missing=store.readView('d','missing'),other=store.readView('other','missing');
 store.disposeDashboard('d');expect(store.readView('d','missing')).not.toBe(missing);
 expect(store.readView('other','missing')).toBe(other);store.disposeDashboard('other');
});
it('releases placeholders for an explicitly disposed owner with no active runtime',()=>{
 const {store}=setup([]);const before=store.readView('absent','x');
 store.disposeDashboard('absent');expect(store.readView('absent','x')).not.toBe(before);store.disposeDashboard('d');
});
it('retains a visible runtime until its final dashboard lease releases',async()=>{
 const {store}=setup([card('root')]);const first=store.acquireDashboard(dashboard([card('root')])),second=store.acquireDashboard(dashboard([card('root')]));
 await store.settled('d');const view=store.readView('d','root');
 first();await Promise.resolve();expect(store.readView('d','root')).toBe(view);
 second();await Promise.resolve();expect(store.readExecutor('d','root')).toBeUndefined();
});
it.each(['runtime', 'dashboard'] as const)('width-only %s edits preserve analytical results and linked inputs', async path => {
  const cards = [card('root'),card('a','root'),card('b','root'),card('leaf','a'),card('other')];
  const {store, acquisitions} = setup(cards);
  try {
    for (const c of cards) store.ensureTable('d',c.id);
    await store.settled('d');
    const before = Object.fromEntries(cards.map(c => [c.id,store.readView('d',c.id)]));
    const apply = cards.map(c => vi.spyOn(store.readExecutor('d',c.id)!,'applyModel'));
    const exports = cards.map(c => vi.spyOn(store.readExecutor('d',c.id)!,'presented'));
    const update = async (widths?: Record<string,number>) => {
      const definition = {search:'',table:widths ? {widths} : {}};
      if(path==='runtime')store.updateDefinition('d','root',definition,{kind:'none'},true);
      else store.syncDashboard(dashboard(cards.map(c => c.id==='root'?{...c,tableDefinition:definition}:c)));
      await store.settled('d');
    };
    const widths = {revenue:210}; await update(widths); widths.revenue=999;
    const current = store.readView('d','root');
    expect(current.active).toBe(before.root.active);
    expect(current.requested).toBe(before.root.requested);
    expect(current.definition.table.widths).toEqual({revenue:210});
    expect(current.ready!.inspection.definition.table.widths).toEqual({revenue:210});
    expect(before.root.ready!.inspection.definition.table.widths).toBeUndefined();
    for(const c of cards.slice(1))expect(store.readView('d',c.id)).toBe(before[c.id]);
    expect((await store.readExecutor('d','root')!.rows(current.active!,{groupPath:[],offset:0,limit:10},new AbortController().signal)).rows.map(r=>r.values.revenue)).toEqual([10,20,90]);
    await update();
    expect(store.readView('d','root').ready!.inspection.definition.table).not.toHaveProperty('widths');
    expect(current.ready!.inspection.definition.table.widths).toEqual({revenue:210});
    expect(apply.every(spy=>spy.mock.calls.length===0)).toBe(true);
    expect(exports.every(spy=>spy.mock.calls.length===0)).toBe(true);
    expect(acquisitions()).toBe(2);
    store.updateDefinition('d','root',{search:'',table:{widths:{revenue:220},columnFilters:[{id:'region',value:'A'}]}},{kind:'none'});
    await store.settled('d');
    expect(store.readView('d','root').active).not.toEqual(before.root.active);
    expect(store.readView('d','leaf').ready!.topLevelCount).toBe(2);
    expect(apply.reduce((n,spy)=>n+spy.mock.calls.length,0)).toBe(4);
  } finally {store.disposeDashboard('d');}
});

it('width edits during analytical work use normal invalidation and cannot publish the old result', async () => {
  const {store} = setup([card('root'),card('a','root')]);
  let release!: () => void;
  try {
    store.ensureTable('d','a');await store.settled('d');
    const before = store.readView('d','root').active!;
    const executor=store.readExecutor('d','root')!, apply=executor.applyModel.bind(executor);
    const gate=new Promise<void>(resolve=>{release=resolve;});
    let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
    const spy=vi.spyOn(executor,'applyModel').mockImplementationOnce(async(...args)=>{entered();await gate;return apply(...args);});
    const sorted={search:'',table:{sorting:[{id:'revenue',desc:true}]}};
    store.updateDefinition('d','root',sorted,{kind:'none'});await started;
    store.updateDefinition('d','root',{...sorted,table:{...sorted.table,widths:{revenue:310}}},{kind:'none'});
    release();await store.settled('d');
    const current=store.readView('d','root');
    expect(spy).toHaveBeenCalledTimes(2);
    expect(current.active!.model).toBe(before.model+2);
    expect(current.ready!.inspection.definition.table.widths).toEqual({revenue:310});
    expect(store.readView('d','a').sourceRevision).toEqual(current.active);
    expect((await executor.rows(current.active!,{groupPath:[],offset:0,limit:10},new AbortController().signal)).rows.map(r=>r.values.revenue)).toEqual([90,20,10]);
  } finally {release?.();store.disposeDashboard('d');}
});
it('invalid width intent is blocked instead of being overlaid on a good result', async () => {
  const {store}=setup([card('root')]);
  try {
    store.ensureTable('d','root');await store.settled('d');
    const before=store.readView('d','root');
    store.updateDefinition('d','root',{search:'',table:{widths:{revenue:Infinity}}},{kind:'none'});await store.settled('d');
    const current=store.readView('d','root');
    expect(current.status).toBe('blocked');expect(current.stale).toBe(true);
    expect(current.ready).toBe(before.ready);expect(current.active).toBe(before.active);
  } finally {store.disposeDashboard('d');}
});

it('keeps both live revisions on native refresh and never overwrites a concurrent filter edit', async () => {
  const disposed = vi.fn();
  const commit = vi.fn();
  const prepare = vi.fn(async () => ({ unchanged: true, dispose: disposed, commit }));
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      executor.registerCsv = (_, rev, signal) => executor.registerInput(structuredClone(input), rev, signal);
      executor.prepareCsv = prepare;
      return executor;
    },
    source: () => ({
      nativeCsv: { metadata: input, size: input.rows.length, revalidate: true, load: async () => input.rows.length },
      acquire: async () => { throw Error('unexpected fallback'); },
    }),
  });
  const release = store.acquireDashboard(dashboard([card('root'), card('child', 'root')]));
  await store.settled('d');
  const parent = store.readView('d', 'root');
  const child = store.readView('d', 'child');
  store.refresh('d', 'child');
  await store.settled('d');
  store.refreshDashboard('d');
  await store.settled('d');
  expect(store.readView('d', 'root')).toBe(parent);
  expect(store.readView('d', 'child')).toBe(child);
  expect(disposed).toHaveBeenCalledTimes(2);
  expect(commit).not.toHaveBeenCalled();
  store.refresh('d', 'root');
  const edited = { table: { columnFilters: [{ id: 'region', value: 'A' }] }, search: '' };
  store.updateDefinition('d', 'root', edited, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'root').definition).toEqual(edited);
  expect(commit).not.toHaveBeenCalled();
  expect(store.readView('d', 'child').active).not.toEqual(child.active);
  expect(store.readView('d', 'child').status).toBe('ready');
  release();
});
it.each([false, true])('removes stale source and linked executors on native revalidation failure (probe=%s)', async probe => {
  let denied = false;
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      if (probe) executor.prepareCsv = async () => { throw Error('denied'); };
      executor.registerCsv = async (_, rev, signal) => {
        if (denied) throw Error('denied');
        await executor.registerInput(structuredClone(input), rev, signal);
      };
      return executor;
    },
    source: () => ({
      nativeCsv: { metadata: input, size: input.rows.length, revalidate: true, load: async () => input.rows.length },
      acquire: async () => { throw Error('unexpected fallback'); },
    }),
  });
  store.syncDashboard(dashboard([card('root'), card('child', 'root'), card('leaf', 'child'), card('other')]));
  store.ensureTable('d', 'leaf');
  store.ensureTable('d', 'other');
  await store.settled('d');
  expect(store.readView('d', 'leaf').status).toBe('ready');
  const authority = { dashboardId: 'd', cardId: 'reviewed', definition: valuationDefinition,
    dependencies: ['root'], upstreamIdentities: ['test-source'], canReadAll: true, viewer: false };
  grant(authority);
  expect(requireAccess(authority)).toBeGreaterThan(0);
  denied = true;
  store.refresh('d', 'root');
  await store.settled('d');
  for (const id of ['root', 'child', 'leaf']) {
    expect(store.readView('d', id)).toMatchObject({ status: 'blocked', stale: false, active: undefined, ready: undefined });
    expect(store.readExecutor('d', id)).toBeUndefined();
  }
  expect(store.readView('d', 'other').status).toBe('ready');
  expect(() => requireAccess(authority)).toThrow('review required');
  store.disposeDashboard('d');
});
it('sourceRunsOnceForTwoChildren', async () => {
  const { store, acquisitions } = setup([card('root'), card('a', 'root'), card('b', 'root')]);
  store.ensureTable('d', 'a');
  store.ensureTable('d', 'b');
  await store.settled('d');
  expect(acquisitions()).toBe(1);
  expect(store.readView('d', 'a').status).toBe('ready');
  store.refresh('d', 'a');
  await store.settled('d');
  expect(acquisitions()).toBe(2);
});
it('threeStageCascadeUsesOnlyPresentedSubset', async () => {
  const { store, registered, acquisitions } = setup([card('root'), card('middle', 'root'), card('leaf', 'middle')]);
  store.updateDefinition('d', 'root', { table: { columnFilters: [{ id: 'region', value: 'A' }] }, search: '' }, { kind: 'none' });
  await store.settled('d');
  expect(registered.get('middle')!.rows.map(r => r.id)).toEqual(['r0', 'r1']);
  store.updateDefinition('d', 'middle', { table: { hidden: ['team'] }, search: '' }, { kind: 'explicit', ids: ['r1'] });
  await store.settled('d');
  expect(registered.get('leaf')!.rows.map(r => r.id)).toEqual(['r1']);
  expect(registered.get('leaf')!.rows[0].values).not.toHaveProperty('team');
  expect(acquisitions()).toBe(1);
  store.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'explicit', ids: ['r2'] });
  await store.settled('d');
  expect(registered.get('middle')!.rows.map(r => r.id)).toEqual(['r2']);
  expect(store.readView('d', 'leaf').status).toBe('empty');
  expect(acquisitions()).toBe(1);
});
it('missingFieldBlocksDescendants', async () => {
  const child = card('child', 'root');
  child.table = { pivot: { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } } };
  const { store } = setup([card('root'), child, card('leaf', 'child')]);
  store.ensureTable('d', 'leaf');
  await store.settled('d');
  const completed = store.readView('d', 'child');
  store.updateDefinition('d', 'root', { table: { hidden: ['region'] }, search: '' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('blocked');
  expect(store.readView('d', 'child').error).toContain('region');
  expect(store.readView('d', 'leaf').status).toBe('blocked');
  expect(store.readView('d', 'child').active).toEqual(completed.active);
  expect(store.readView('d', 'child').ready).toBe(completed.ready);
  expect(store.readView('d', 'child').stale).toBe(true);
  expect(store.readView('d', 'child').definition.table).toEqual(child.table);
});
it('emptySubsetPublishesSuccessfully', async () => {
  const { store } = setup([card('root'), card('child', 'root')]);
  store.updateDefinition('d', 'root', { table: {}, search: 'no match' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('empty');
});
it('deletedSourceRetainsDependentSettings', async () => {
  const child = card('child', 'root');
  child.table = { sorting: [{ id: 'revenue', desc: true }] };
  const { store } = setup([card('root'), child]);
  store.ensureTable('d', 'child');
  await store.settled('d');
  store.syncDashboard(dashboard([child]));
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('unavailable');
  expect(store.readView('d', 'child').definition.table).toEqual(child.table);
});
it('invalid persisted graph never starts workers', () => {
  let starts = 0;
  const store = createTableExecutionStore({ executor: () => {
      starts++;
      throw Error();
    }, source: () => undefined });
  store.syncDashboard(dashboard([card('a', 'b'), card('b', 'a')]));
  store.ensureTable('d', 'a');
  expect(starts).toBe(0);
  expect(store.readView('d', 'a').error).toContain('cycle');
});
it('sourceChangesDuringTransferNeverMixInputs', async () => {
  let release!: () => void, firstBatch!: () => void;
  const arrived = new Promise<void>(resolve => firstBatch = resolve);
  let pause = true;
  const registered: string[][] = [];
  const store = createTableExecutionStore({ executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      if (id === 'root') {
        const presented = executor.presented.bind(executor);
        executor.presented = async function* (rev, signal) {
          for await (const batch of presented(rev, signal)) {
            yield batch;
            if (pause) {
              pause = false;
              firstBatch();
              await new Promise<void>(resolve => release = resolve);
            }
          }
        };
      }
      if (id === 'child') {
        const register = executor.registerInput.bind(executor);
        executor.registerInput = async (data, rev, signal) => {
          registered.push(data.rows.map(r => r.id));
          await register(data, rev, signal);
        };
      }
      return executor;
    }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: { ...input, rows: [...input.rows, ...Array.from({ length: 600 }, (_, i) => ({ id: `extra${i}`, values: { revenue: i, region: 'B', team: 'extra', date: '2026-01-01' } }))] } }) }) });
  store.syncDashboard(dashboard([card('root'), card('child', 'root')]));
  store.ensureTable('d', 'child');
  await arrived;
  expect(store.readView('d', 'child').active).toBeUndefined();
  expect(registered).toEqual([]);
  store.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'explicit', ids: ['r2'] });
  await new Promise(resolve => setTimeout(resolve, 10));
  release();
  await store.settled('d');
  expect(registered).toEqual([['r2']]);
  expect(store.readView('d', 'child').status).toBe('ready');
});
it('modelOnlyEditReusesLinkedInputWithoutAnotherTransfer', async () => {
  let transfers = 0;
  const store = createTableExecutionStore({ executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const presented = executor.presented.bind(executor);
      executor.presented = (rev, signal) => {
        transfers++;
        return presented(rev, signal);
      };
      return executor;
    }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }) });
  store.syncDashboard(dashboard([card('root'), card('child', 'root')]));
  store.ensureTable('d', 'child');
  await store.settled('d');
  store.updateDefinition('d', 'child', { table: {}, search: 'A' }, { kind: 'none' });
  await store.settled('d');
  expect(transfers).toBe(1);
});
it('propagates inherited sample metadata diagnostics and lineage through three workers', async () => {
  const sampled = { ...input, completeness: { kind: 'sample' as const, warnings: ['sample'], acquiredRowCount: 3, totalRowCount: 300 }, provenance: { sourceWidgetId: 'root', sample: 'example', receipt: { fiscal: 'FY' }, metadata: { fiscalBasis: 'company' } }, diagnostics: [{ code: 'SAMPLE', message: 'sample warning', severity: 'warning' as const }] };
  const received = new Map<string, typeof input>();
  const store = createTableExecutionStore({ executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const register = executor.registerInput.bind(executor);
      executor.registerInput = async (data, rev, signal) => {
        received.set(id, data);
        await register(data, rev, signal);
      };
      return executor;
    }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: sampled }) }) });
  store.syncDashboard(dashboard([card('root'), card('child', 'root'), card('leaf', 'child')]));
  store.ensureTable('d', 'leaf');
  await store.settled('d');
  const leaf = received.get('leaf')!;
  expect(leaf.completeness).toEqual(sampled.completeness);
  expect(leaf.provenance.receipt).toEqual({ fiscal: 'FY' });
  expect(leaf.provenance.metadata).toEqual({ fiscalBasis: 'company' });
  expect(leaf.provenance.lineage?.map(item => item.widgetId)).toEqual(['root', 'child']);
  expect(store.readView('d', 'leaf').ready?.diagnostics).toContainEqual(sampled.diagnostics[0]);
});
it('runtime missing snapshot identity is stable for React subscription', () => {
  const { store } = setup([]);
  expect(store.readView('d', 'missing')).toBe(store.readView('d', 'missing'));
});
it('new missing binding blocks a linked model even when its input is cached', async () => {
  const { store } = setup([card('root'), card('child', 'root')]);
  store.ensureTable('d', 'child');
  await store.settled('d');
  store.updateDefinition('d', 'child', { search: '', table: { pivot: { enabled: true, grouping: ['absent'], split: [], aggregationFns: {} } } }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('blocked');
  expect(store.readView('d', 'child').error).toContain('absent');
});
it('rejects a newly persisted cycle without recursive invalidation', async () => {
  const root = card('root'), child = card('child', 'root');
  const { store } = setup([root, child]);
  store.ensureTable('d', 'child');
  await store.settled('d');
  expect(() => store.syncDashboard(dashboard([{ ...root, linkedSource: { kind: 'widget', sourceWidgetId: 'child' } }, child]))).not.toThrow();
  expect(store.readView('d', 'root').status).toBe('blocked');
});
it('linked chart follows source status and revision without a calculation worker', async () => {
  let workers = 0;
  const chart = { ...card('chart', 'root'), widgetId: 'linked_chart', linkedChart: { type: 'line' as const, measures: ['revenue'], display: 'grouped' as const } };
  const store = createTableExecutionStore({ executor: id => {
      workers++;
      return createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
    }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }) });
  store.syncDashboard(dashboard([card('root'), chart]));
  store.ensureTable('d', 'chart');
  await store.settled('d');
  expect(workers).toBe(1);
  expect(store.readExecutor('d', 'chart')).toBeUndefined();
  expect(store.readView('d', 'chart').active).toEqual(store.readView('d', 'root').active);
});

it('linked split pivot sorts its generated measure column in the output namespace', async () => {
  const child = card('child', 'root');
  child.table = { pivot: { enabled: true, grouping: ['team'], split: ['region'], aggregationFns: { revenue: 'sum' } }, hidden: ['date'] };
  const { store } = setup([card('root'), child]);
  store.ensureTable('d', 'child');
  await store.settled('d');
  const generated = store.readView('d', 'child').ready!.columns.find(column => column.sourceFieldId === 'revenue')!.id;
  expect(generated).not.toBe('revenue');

  store.updateDefinition('d', 'child', { search: '', table: { ...child.table, sorting: [{ id: generated, desc: true }] } }, { kind: 'none' });
  await store.settled('d');

  expect(store.readView('d', 'child').status).toBe('ready');
  expect(store.readView('d', 'child').ready!.inspection.definition.table.sorting).toEqual([{ id: generated, desc: true }]);
  const rows = await store.readExecutor('d', 'child')!.rows(store.readView('d', 'child').active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
  expect(rows.rows.map(row => row.values[generated])).toEqual([20, 10, undefined]);
});

it('native file root schema removal blocks missing bindings and descendants with last success', async () => {
  let text = 'revenue,region\n10,A\n20,B';
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: () => ({ acquire: async () => ({ kind: 'file', name: 'source.csv', bytes: new TextEncoder().encode(text) }) }),
  });
  const root = card('root');
  root.table = { columnFilters: [{ id: 'region', value: 'A' }], sorting: [{ id: 'region', desc: true }] };
  store.syncDashboard(dashboard([root, card('child', 'root')]));
  store.ensureTable('d', 'child');
  await store.settled('d');
  const previous = store.readView('d', 'root').active;

  text = 'revenue\n10\n20';
  store.refresh('d', 'root');
  await store.settled('d');

  expect(store.readView('d', 'root').status).toBe('blocked');
  expect(store.readView('d', 'root').error).toContain('region');
  expect(store.readView('d', 'root').active).toEqual(previous);
  expect(store.readView('d', 'root').stale).toBe(true);
  expect(store.readView('d', 'child').status).toBe('blocked');
});

// User ruling 2026-10-15: a local statement table is relabelled at its source, from the card's chosen
// backend; a linked table fed by it reads the same labels. Unset, it stays as reported with the note.
it('relabels a local statement source from its year ends, and a linked child reads the same labels', async () => {
  const { STATEMENT_CSV, STATEMENT_YEAR_ENDS, STATEMENT_LABELS } = await import('../test/fixtures/statementRows');
  const asked: string[][] = [];
  const build = (withYearEnds: boolean) => createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: () => ({ acquire: async () => ({ kind: 'file', name: 's.csv', bytes: new TextEncoder().encode(STATEMENT_CSV),
      ...(withYearEnds ? { yearEnds: async (symbols: string[]) => { asked.push(symbols); return STATEMENT_YEAR_ENDS; } } : {}) }) }),
  });
  const labels = async (store: ReturnType<typeof build>, id: string) => {
    const view = store.readView('d', id);
    const block = await store.readExecutor('d', id)!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
    return block.rows.map(r => [r.values.fiscal_period, r.values.fiscal_year]);
  };
  const store = build(true);
  store.syncDashboard(dashboard([card('root'), card('child', 'root')]));
  store.ensureTable('d', 'child');
  await store.settled('d');
  expect(asked).toEqual([['WMT', 'JPM']]);
  expect(await labels(store, 'root')).toEqual(STATEMENT_LABELS);
  expect(await labels(store, 'child')).toEqual(STATEMENT_LABELS);
  expect(store.readView('d', 'root').ready?.diagnostics.some(d => d.code === 'FISCAL_AS_REPORTED')).toBe(false);
  const unset = build(false);
  unset.syncDashboard(dashboard([card('root')]));
  unset.ensureTable('d', 'root');
  await unset.settled('d');
  expect((await labels(unset, 'root')).map(([p]) => p)).toEqual(['Q2', 'FY', 'Q2']);
  expect(unset.readView('d', 'root').ready?.diagnostics.some(d => d.code === 'FISCAL_AS_REPORTED')).toBe(true);
});

it('local edits reuse one pending native acquisition and activate only the newest model', async () => {
  let resolve!: (value: { kind: 'file'; name: string; bytes: Uint8Array }) => void;
  let acquisitions = 0;
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: () => ({ acquire: () => { acquisitions++; return new Promise(done => resolve = done); } }),
  });
  store.syncDashboard(dashboard([card('root'), card('child', 'root')]));
  store.ensureTable('d', 'root');
  store.updateDefinition('d', 'root', { search: 'A', table: {} }, { kind: 'allMatching', excludedIds: [] });
  expect(acquisitions).toBe(1);

  resolve({ kind: 'file', name: 'source.csv', bytes: new TextEncoder().encode('revenue,region\n10,A\n20,B') });
  await store.settled('d');

  expect(acquisitions).toBe(1);
  expect(store.readView('d', 'root').ready!.inspection.definition.search).toBe('A');
  expect(store.readView('d', 'root').ready!.topLevelCount).toBe(1);
  expect(store.readView('d', 'root').selection).toEqual({ kind: 'allMatching', excludedIds: [] });
  expect(store.readView('d', 'child').ready!.topLevelCount).toBe(1);
});

it('retains generated member sort through filtered absence empty first load and restoration', async () => {
  const generated = '["string","A"]\x1frevenue';
  const child = card('child', 'root');
  child.table = { hidden: ['date'], sorting: [{ id: generated, desc: true }], pivot: { enabled: true, grouping: ['team'], split: ['region'], aggregationFns: { revenue: 'sum' } } };
  const { store } = setup([card('root'), child]);
  store.updateDefinition('d', 'root', { table: {}, search: 'no match' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('empty');
  expect(store.readView('d', 'child').ready!.columns.some(column => column.id === generated)).toBe(false);

  store.updateDefinition('d', 'root', { table: {}, search: 'B' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(store.readView('d', 'child').ready!.columns.some(column => column.id === generated)).toBe(false);

  store.updateDefinition('d', 'root', { table: {}, search: 'A' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(store.readView('d', 'child').ready!.columns.some(column => column.id === generated)).toBe(true);
  expect(store.readView('d', 'child').definition.table.sorting).toEqual([{ id: generated, desc: true }]);
});

it('explicit refresh cancels the old acquisition while later model edits reuse its replacement', async () => {
  const requests: { signal: AbortSignal; resolve: (value: { kind: 'file'; name: string; bytes: Uint8Array }) => void }[] = [];
  const imports: string[] = [];
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const importFile = executor.importFile.bind(executor);
      executor.importFile = async (name, bytes, revision, signal, yearEnds) => { imports.push(new TextDecoder().decode(bytes)); return importFile(name, bytes, revision, signal, yearEnds); };
      return executor;
    },
    source: () => ({ acquire: signal => new Promise(resolve => requests.push({ signal, resolve })) }),
  });
  store.syncDashboard(dashboard([card('root')]));
  store.ensureTable('d', 'root');
  store.updateDefinition('d', 'root', { table: {}, search: 'A' }, { kind: 'none' });
  store.refresh('d', 'root');
  store.updateDefinition('d', 'root', { table: {}, search: 'B' }, { kind: 'none' });
  expect(requests).toHaveLength(2);
  expect(requests[0].signal.aborted).toBe(true);
  expect(requests[1].signal.aborted).toBe(false);

  requests[0].resolve({ kind: 'file', name: 'source.csv', bytes: new TextEncoder().encode('revenue,region\n999,A') });
  requests[1].resolve({ kind: 'file', name: 'source.csv', bytes: new TextEncoder().encode('revenue,region\n20,B') });
  await store.settled('d');

  expect(imports).toEqual(['revenue,region\n20,B']);
  expect(store.readView('d', 'root').status).toBe('ready');
  expect(store.readView('d', 'root').ready!.inspection.definition.search).toBe('B');
  const view = store.readView('d', 'root');
  const rows = await store.readExecutor('d', 'root')!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
  expect(rows.rows.map(row => row.values.revenue)).toEqual([20]);
});

it('deleting a source aborts pending acquisition immediately and ignores late native bytes', async () => {
  let resolve!: (value: { kind: 'file'; name: string; bytes: Uint8Array }) => void;
  let acquisitionSignal!: AbortSignal;
  let imports = 0;
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const importFile = executor.importFile.bind(executor);
      executor.importFile = async (...args) => { imports++; return importFile(...args); };
      return executor;
    },
    source: () => ({ acquire: signal => { acquisitionSignal = signal; return new Promise(done => resolve = done); } }),
  });
  store.syncDashboard(dashboard([card('root')]));
  store.ensureTable('d', 'root');
  store.syncDashboard(dashboard([]));
  await store.settled('d');
  expect(acquisitionSignal.aborted).toBe(true);

  resolve({ kind: 'file', name: 'source.csv', bytes: new TextEncoder().encode('revenue\n999') });
  await Promise.resolve();
  await Promise.resolve();
  expect(imports).toBe(0);
  expect(store.readView('d', 'root').status).toBe('unavailable');
});

it('registered roots block missing grouping or sorting on refresh instead of failing or dropping bindings', async () => {
  for (const table of [{ sorting: [{ id: 'region', desc: true }] }, { pivot: { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' as const } } }]) {
    let dataset = input;
    const store = createTableExecutionStore({
      executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
      source: () => ({ acquire: async () => ({ kind: 'dataset', dataset }) }),
    });
    const root = { ...card('root'), table };
    store.syncDashboard(dashboard([root, card('child', 'root')]));
    store.ensureTable('d', 'child');
    await store.settled('d');
    const previous = store.readView('d', 'root').active;

    dataset = { ...input, columns: input.columns.filter(column => column.id !== 'region') };
    store.refresh('d', 'root');
    await store.settled('d');

    expect(store.readView('d', 'root').status).toBe('blocked');
    expect(store.readView('d', 'root').active).toEqual(previous);
    expect(store.readView('d', 'root').stale).toBe(true);
    expect(store.readView('d', 'root').error).toContain('region');
    expect(store.readView('d', 'child').status).toBe('blocked');
  }
});

it('pending registered input uses the newest explicit selection in its descendant', async () => {
  let resolve!: (value: { kind: 'dataset'; dataset: typeof input }) => void;
  let acquisitions = 0;
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: () => ({ acquire: () => { acquisitions++; return new Promise(done => resolve = done); } }),
  });
  store.syncDashboard(dashboard([card('root'), card('child', 'root')]));
  store.ensureTable('d', 'child');
  store.updateDefinition('d', 'root', { table: {}, search: 'A' }, { kind: 'explicit', ids: ['r0'] });
  store.updateDefinition('d', 'root', { table: {}, search: 'B' }, { kind: 'explicit', ids: ['r2'] });
  resolve({ kind: 'dataset', dataset: input });
  await store.settled('d');

  expect(acquisitions).toBe(1);
  const rows = await store.readExecutor('d', 'child')!.rows(store.readView('d', 'child').active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
  expect(rows.rows.map(row => row.id)).toEqual(['r2']);
  expect(rows.rows.map(row => row.values.revenue)).toEqual([90]);
});

it('durable toolkit patches preserve ephemeral model and symbolic selection without a duplicate execution', async () => {
  const root = card('root'); const { store } = setup([root]);
  const selection = { kind: 'allMatching' as const, excludedIds: ['r1'] };
  store.updateDefinition('d', 'root', { table: {}, search: 'A' }, selection);
  await store.settled('d');
  const table = { sorting: [{ id: 'revenue', desc: true }], columnFilters: [{ id: 'revenue', value: { min: 5 } }] };
  store.updateDefinition('d', 'root', { table, search: 'A' }, selection);
  await store.settled('d');
  const active = store.readView('d', 'root').active;
  store.syncDashboard(dashboard([{ ...root, table }]));
  await store.settled('d');
  expect(store.readView('d', 'root').definition).toEqual({ table, search: 'A' });
  expect(store.readView('d', 'root').selection).toEqual(selection);
  expect(store.readView('d', 'root').active).toEqual(active);
  // Persisted edits arriving from import/reopen stay authoritative.
  const imported = { ...root, table, tableDefinition: { table, search: 'B' }, tableSelection: { kind: 'explicit' as const, ids: ['r2'] } };
  store.syncDashboard(dashboard([imported])); await store.settled('d');
  expect(store.readView('d', 'root').definition.search).toBe('B');
  expect(store.readView('d', 'root').selection).toEqual(imported.tableSelection);
  expect(store.readView('d', 'root').active).not.toEqual(active);
  const importedRevision = store.readView('d', 'root').active;
  store.syncDashboard(dashboard([{ ...imported, table: { columnFilters: table.columnFilters, sorting: table.sorting } }]));
  await store.settled('d');
  expect(store.readView('d', 'root').active).toEqual(importedRevision);
});

it('unchanged runtime definition updates reuse the current revision', async () => {
  const { store, acquisitions } = setup([card('root')]);
  store.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'none' });
  await store.settled('d');
  const active = store.readView('d', 'root').active;
  store.updateDefinition('d', 'root', { search: '', table: {} }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'root').active).toEqual(active);
  expect(acquisitions()).toBe(1);
});

it('legacy transposed source allocates no worker and dependents wait for supported Table restoration', async () => {
  const root = { ...card('root'), view: 'transposed' as const };
  const child = card('child', 'root');
  const { store, acquisitions } = setup([root, child]);
  const release = store.acquireDashboard(dashboard([root, child]));
  await store.settled('d');
  expect(acquisitions()).toBe(0);
  expect(store.readExecutor('d', 'root')).toBeUndefined();
  expect(store.readExecutor('d', 'child')).toBeUndefined();
  expect(store.readView('d', 'child').status).toBe('unavailable');
  store.syncDashboard(dashboard([{ ...root, view: 'table' }, child]));
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(acquisitions()).toBe(1);
  const active = store.readView('d', 'child').active;
  store.syncDashboard(dashboard([root, child])); await store.settled('d');
  expect(store.readExecutor('d', 'root')).toBeUndefined();
  expect(store.readView('d', 'child')).toMatchObject({ status: 'unavailable', active, stale: true });
  expect(store.readView('d', 'child').definition).toEqual({ search: '', table: {} });
  store.syncDashboard(dashboard([{ ...root, view: 'table' }, child])); await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(acquisitions()).toBe(2);
  release();
});

it('reconciliation is durable before activation, does not loop, and refresh fences old callbacks', async () => {
  let release!: () => void, calls = 0, applied = 0;
  const root = { ...card('root'), tableSelection: { kind: 'explicit' as const, ids: ['vanished'] } };
  const store = createTableExecutionStore({ executor: id => {
    const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
    const apply = executor.applyModel.bind(executor);
    executor.applyModel = (...args) => { applied++; return apply(...args); }; return executor;
  }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }),
  reconcileSelection: async (_d, _id, _definition, _selection, guard) => {
    calls++; await new Promise<void>(resolve => { release = resolve; });
    if (!guard.isCurrent()) return false;
    guard.beforePublish(); return true;
  } });
  store.syncDashboard(dashboard([root])); store.ensureTable('d', 'root');
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  expect(store.readView('d', 'root').active).toBeUndefined();
  const oldRelease = release; release = undefined as never;
  store.refresh('d', 'root'); oldRelease();
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  release(); await store.settled('d');
  expect(store.readView('d', 'root').selection).toEqual({ kind: 'none' });
  expect(store.readView('d', 'root').status).toBe('ready');
  expect(calls).toBe(2); expect(applied).toBe(2);
  store.disposeDashboard('d');
});
it('linked selections hidden upstream survive refresh and reopening without reverting to all rows', async () => {
  const root = { ...card('root'), tableDefinition: { table: {}, search: 'B' } };
  const child = { ...card('child', 'root'), tableSelection: { kind: 'explicit' as const, ids: ['r0'] } };
  const { store } = setup([root, child, card('leaf', 'child')]);
  store.ensureTable('d', 'leaf'); await store.settled('d');
  expect(store.readView('d', 'child').selection).toEqual(child.tableSelection);
  expect(store.readView('d', 'leaf').status).toBe('empty');
  store.refresh('d', 'root'); await store.settled('d');
  expect(store.readView('d', 'child').selection).toEqual(child.tableSelection);
  expect(store.readView('d', 'leaf').status).toBe('empty');
  store.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'none' }); await store.settled('d');
  expect(store.readView('d', 'leaf').ready?.topLevelCount).toBe(1);
  store.disposeDashboard('d');
});
it('deleting a node fences delayed reconciliation and failed saves do not activate a new output', async () => {
  let release!: () => void;
  const root = { ...card('root'), tableSelection: { kind: 'explicit' as const, ids: ['vanished'] } };
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker), source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }),
    reconcileSelection: async (_d, _id, _definition, _selection, guard) => {
      await new Promise<void>(resolve => { release = resolve; });
      expect(guard.isCurrent()).toBe(false); return false;
    } });
  store.syncDashboard(dashboard([root])); store.ensureTable('d', 'root');
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  store.syncDashboard(dashboard([])); release(); await store.settled('d');
  expect(store.readView('d', 'root').status).toBe('unavailable');
  const failed = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker), source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }), reconcileSelection: async () => { throw new Error('Save failed'); } });
  failed.syncDashboard(dashboard([root])); failed.ensureTable('d', 'root'); await failed.settled('d');
  expect(failed.readView('d', 'root')).toMatchObject({ status: 'failed', selection: root.tableSelection, error: 'Save failed' });
  expect(failed.readView('d', 'root').active).toBeUndefined();
  failed.disposeDashboard('d'); store.disposeDashboard('d');
});
it('linked hidden groups survive split addition and replacement, refresh, and reopen without fallback', async () => {
  const { calculateView } = await import('../lib/tableExecution/engine');
  const grouped = { search: '', table: { pivot: { enabled: true, grouping: ['region'], split: [] as string[] } } };
  const groupA = calculateView(input, grouped, { kind: 'none' }).groups[0].id;
  const selection = { kind: 'explicit' as const, ids: [groupA] };
  const root = card('root'), child = { ...card('child', 'root'), tableDefinition: grouped, tableSelection: selection }, leaf = card('leaf', 'child');
  const { store, acquisitions } = setup([root, child, leaf]);
  store.ensureTable('d', 'leaf'); await store.settled('d');
  store.updateDefinition('d', 'root', { table: {}, search: 'B' }, { kind: 'none' }); await store.settled('d');
  for (const split of [['team'], ['date']]) {
    store.updateDefinition('d', 'child', { ...grouped, table: { pivot: { ...grouped.table.pivot, split } } }, selection);
    await store.settled('d');
    expect(store.readView('d', 'child').selection).toEqual(selection);
    expect(store.readView('d', 'child').ready?.diagnostics.some(d => d.code === 'SELECTION_RECONCILED')).toBe(false);
    expect(store.readView('d', 'leaf').status).toBe('empty');
  }
  expect(acquisitions()).toBe(1);
  store.refresh('d', 'root'); await store.settled('d');
  expect(store.readView('d', 'child').selection).toEqual(selection);
  expect(store.readView('d', 'leaf').status).toBe('empty');
  const savedDefinition = store.readView('d', 'child').definition;
  store.disposeDashboard('d');
  const reopened = setup([{ ...root, tableDefinition: { table: {}, search: 'B' } }, { ...child, tableDefinition: savedDefinition }, leaf]).store;
  reopened.ensureTable('d', 'leaf'); await reopened.settled('d');
  expect(reopened.readView('d', 'child').selection).toEqual(selection);
  expect(reopened.readView('d', 'leaf').status).toBe('empty');
  reopened.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'none' }); await reopened.settled('d');
  expect(reopened.readView('d', 'leaf').ready?.topLevelCount).toBe(1);
  reopened.disposeDashboard('d');
});
it('linked pivot off reconciles a proven local group namespace after worker input replacement', async () => {
  const { calculateView } = await import('../lib/tableExecution/engine');
  const grouped = { search: '', table: { pivot: { enabled: true, grouping: ['region'], split: [] } } };
  const selection = { kind: 'explicit' as const, ids: [calculateView(input, grouped, { kind: 'none' }).groups[0].id] };
  const { store } = setup([card('root'), { ...card('child', 'root'), tableDefinition: grouped, tableSelection: selection }]);
  store.ensureTable('d', 'child'); await store.settled('d');
  store.updateDefinition('d', 'root', { table: {}, search: 'B' }, { kind: 'none' }); await store.settled('d');
  store.updateDefinition('d', 'child', { table: {}, search: '' }, selection); await store.settled('d');
  expect(store.readView('d', 'child').selection).toEqual({ kind: 'none' });
  expect(store.readView('d', 'child').ready?.diagnostics).toContainEqual(expect.objectContaining({ code: 'SELECTION_RECONCILED' }));
  store.disposeDashboard('d');
});

it('root identity witnesses reconcile true deletion through an ordinary chain but preserve upstream hidden identities', async () => {
  let data = structuredClone(input), acquisitions = 0;
  const saved: unknown[] = [];
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: () => ({ acquire: async () => { acquisitions++; return { kind: 'dataset', dataset: data }; } }),
    reconcileSelection: async (_d, _id, _definition, selection, guard) => { saved.push(selection); guard.beforePublish(); return true; },
  });
  const root = card('root'), middle = card('middle', 'root'), leaf = card('leaf', 'middle');
  root.tableDefinition = { table: {}, search: 'B' };
  middle.tableSelection = { kind: 'explicit', ids: ['r2'] };
  leaf.tableSelection = { kind: 'explicit', ids: ['r0'] };
  store.syncDashboard(dashboard([root, middle, leaf])); store.ensureTable('d', 'leaf'); await store.settled('d');
  const batches = [];
  for await (const batch of store.readExecutor('d', 'leaf')!.presented(store.readView('d', 'leaf').active!, new AbortController().signal)) batches.push(...batch.rows);
  expect(batches).toEqual([]);
  expect(store.readView('d', 'leaf').selection).toEqual({ kind: 'explicit', ids: ['r0'] });
  data = { ...data, rows: data.rows.slice(1) };
  store.refresh('d', 'leaf'); await store.settled('d');
  expect(store.readView('d', 'leaf').selection).toEqual({ kind: 'none' });
  expect(store.readView('d', 'leaf').status).toBe('ready');
  expect(store.readView('d', 'leaf').ready?.diagnostics).toContainEqual(expect.objectContaining({ code: 'SELECTION_RECONCILED' }));
  expect(saved).toEqual([{ kind: 'none' }]);
  expect(acquisitions).toBe(2);
  store.disposeDashboard('d');
});

it('direct category and date bucket selections reconcile root deletion through ordinary ancestors', async () => {
  const category = '["group","[[\\"region\\",\\"native\\"]]","[\\"string\\",\\"A\\"]"]';
  const date = '["group","[[\\"date\\",\\"year\\"]]","[\\"string\\",\\"2026\\"]"]';
  for (const [field, id, buckets] of [['region', category, undefined], ['date', date, { date: 'year' as const }]] as const) {
    let data = structuredClone(input);
    const store = createTableExecutionStore({ executor: widget => createWorkerExecutor(widget, () => new WorkerBoundary() as unknown as Worker), source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: data }) }) });
    const root = { ...card('root'), tableDefinition: { table: {}, search: 'no match' } };
    const child = { ...card('child', 'middle'), tableDefinition: { table: { pivot: { enabled: true, grouping: [field], split: [], buckets } }, search: '' }, tableSelection: { kind: 'explicit' as const, ids: [id] } };
    store.syncDashboard(dashboard([root, card('middle', 'root'), child])); store.ensureTable('d', 'child'); await store.settled('d');
    expect(store.readView('d', 'child').selection).toEqual(child.tableSelection);
    data = { ...data, rows: field === 'region' ? data.rows.slice(2) : [] };
    store.refresh('d', 'child'); await store.settled('d');
    expect(store.readView('d', 'child').selection).toEqual({ kind: 'none' });
    expect(store.readView('d', 'child').ready?.diagnostics).toContainEqual(expect.objectContaining({ code: 'SELECTION_RECONCILED' }));
    store.disposeDashboard('d');
  }
});

it('aggregate ancestry leaves hidden linked identity deletion unknown after refresh', async () => {
  const selected = '["group","[[\\"region\\",\\"native\\"]]","[\\"string\\",\\"A\\"]"]';
  let data = structuredClone(input);
  const store = createTableExecutionStore({ executor: widget => createWorkerExecutor(widget, () => new WorkerBoundary() as unknown as Worker), source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: data }) }) });
  const root = { ...card('root'), tableDefinition: { table: { pivot: { enabled: true, grouping: ['region'], split: [] } }, search: 'B' } };
  const leaf = { ...card('leaf', 'middle'), tableSelection: { kind: 'explicit' as const, ids: [selected] } };
  store.syncDashboard(dashboard([root, card('middle', 'root'), leaf])); store.ensureTable('d', 'leaf'); await store.settled('d');
  data = { ...data, rows: data.rows.slice(2) };
  store.refresh('d', 'leaf'); await store.settled('d');
  expect(store.readView('d', 'leaf').selection).toEqual(leaf.tableSelection);
  expect(store.readView('d', 'leaf').ready?.diagnostics.some(d => d.code === 'SELECTION_RECONCILED')).toBe(false);
  store.disposeDashboard('d');
});

it('an old identity witness cannot commit after an ancestor edit supersedes its path', async () => {
  let release!: () => void, hold = true;
  let saved = 0, acquisitions = 0;
  const store = createTableExecutionStore({
    executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const witness = executor.identityWitness.bind(executor);
      executor.identityWitness = async (...args) => {
        const result = await witness(...args);
        if (hold) { hold = false; await new Promise<void>(resolve => { release = resolve; }); }
        return result;
      };
      return executor;
    },
    source: () => ({ acquire: async () => { acquisitions++; return { kind: 'dataset', dataset: input }; } }),
    reconcileSelection: async (_d, _id, _definition, _selection, guard) => { saved++; guard.beforePublish(); return true; },
  });
  const leaf = { ...card('leaf', 'middle'), tableSelection: { kind: 'explicit' as const, ids: ['missing'] } };
  store.syncDashboard(dashboard([card('root'), card('middle', 'root'), leaf])); store.ensureTable('d', 'leaf');
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  // The new ancestor produces aggregate IDs, so absence is now unknown.
  store.updateDefinition('d', 'middle', { table: { pivot: { enabled: true, grouping: ['region'], split: [] } }, search: '' }, { kind: 'none' });
  release(); await store.settled('d');
  expect(store.readView('d', 'leaf').selection).toEqual(leaf.tableSelection);
  expect(saved).toBe(0);
  expect(acquisitions).toBe(1);
  store.disposeDashboard('d');
});

it('batches complete explicit and excluded identity sets beyond the UI row bound', async () => {
  for (const kind of ['explicit', 'allMatching'] as const) {
    const ids = [...Array.from({ length: 1200 }, (_, i) => `missing-${i}`), 'r0', 'last-missing'];
    const selection = kind === 'explicit' ? { kind, ids } : { kind, excludedIds: ids };
    const queries: { ids: string[]; revision: unknown }[] = [];
    const store = createTableExecutionStore({
      executor: id => {
        const e = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
        const witness = e.identityWitness.bind(e);
        e.identityWitness = async (revision, path, ids, signal) => { queries.push({ ids, revision }); return witness(revision, path, ids, signal); };
        return e;
      }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }),
    });
    store.syncDashboard(dashboard([card('root'), { ...card('child', 'root'), tableSelection: selection }]));
    store.ensureTable('d', 'child'); await store.settled('d');
    expect(store.readView('d', 'child').selection).toEqual(kind === 'explicit' ? { kind, ids: ['r0'] } : { kind, excludedIds: ['r0'] });
    expect(queries.map(q => q.ids.length)).toEqual([1200, 2]);
    expect(queries[0].revision).toEqual(queries[1].revision);
    store.disposeDashboard('d');
  }
});

it('over-budget identity paths retain ambiguous selections with an explicit diagnostic', async () => {
  const cards = Array.from({ length: 65 }, (_, i) => card(`n${i}`, i ? `n${i - 1}` : undefined));
  cards[64].tableSelection = { kind: 'explicit', ids: ['missing'] };
  const { store } = setup(cards);
  store.ensureTable('d', 'n64'); await store.settled('d');
  expect(store.readView('d', 'n64').selection).toEqual(cards[64].tableSelection);
  expect(store.readView('d', 'n64').status).toBe('ready');
  expect(store.readView('d', 'n64').ready?.diagnostics).toContainEqual(expect.objectContaining({ code: 'IDENTITY_WITNESS_UNAVAILABLE' }));
  store.disposeDashboard('d');
});

it('ambiguous untyped root dates retain a hidden child year selection when a filter changes', async () => {
  const data = { ...input, columns: [{ id: 'date', label: 'Date' }, { id: 'tag', label: 'Tag', dtype: 'text' as const }], rows: [
    { id: 'object', values: { date: { x: 1 }, tag: 'object' } },
    { id: 'new', values: { date: '2026-01-01', tag: 'new' } },
    { id: 'old', values: { date: '2025-01-01', tag: 'old' } },
  ] };
  let acquisitions = 0;
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker), source: () => ({ acquire: async () => { acquisitions++; return { kind: 'dataset', dataset: data }; } }) });
  const rootDefinition = { table: { columnFilters: [{ id: 'tag', value: 'new' }] }, search: '' };
  const childDefinition = { table: { pivot: { enabled: true, grouping: ['date'], split: [], buckets: { date: 'year' as const } } }, search: '' };
  const year = '["group","[[\\"date\\",\\"year\\"]]","[\\"string\\",\\"2026\\"]"]';
  const selection = { kind: 'explicit' as const, ids: [year] };
  store.syncDashboard(dashboard([{ ...card('root'), tableDefinition: rootDefinition }, { ...card('child', 'root'), tableDefinition: childDefinition, tableSelection: selection }, card('leaf', 'child')]));
  store.ensureTable('d', 'leaf'); await store.settled('d');
  expect(store.readView('d', 'leaf').ready?.topLevelCount).toBe(1);
  store.updateDefinition('d', 'root', { ...rootDefinition, table: { columnFilters: [{ id: 'tag', value: 'old' }] } }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child').selection).toEqual(selection);
  expect(store.readView('d', 'leaf').status).toBe('empty');
  expect(store.readView('d', 'child').ready?.diagnostics.some(d => d.code === 'SELECTION_RECONCILED')).toBe(false);
  expect(acquisitions).toBe(1);
  store.disposeDashboard('d');
});

it('analytical required fields block a three-table cascade and recover without reacquisition', async () => {
  const child = card('child', 'root');
  child.tableDefinition = { table: {}, search: '', analytical: {
    schemaVersion: 1, params: { promotePage: true, filters: [] }, enabled: true, categories: [], measures: [{ id: 'amount', sourceFieldId: 'revenue', aggregation: 'sum' }],
    formulas: [{ id: 'double', name: 'Double', scope: 'source', expression: '', ast: { kind: 'binary', operator: '*', left: { kind: 'reference', target: 'field', id: 'revenue' }, right: { kind: 'literal', value: 2 } } }],
    layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: true, groups: false },
  } };
  const { store, acquisitions, registered } = setup([card('root'), child, card('leaf', 'child')]);
  store.ensureTable('d', 'leaf'); await store.settled('d');
  const previous = store.readView('d', 'child'), leaf = store.readView('d', 'leaf');
  expect(previous.status).toBe('ready');
  store.updateDefinition('d', 'root', { table: { hidden: ['revenue'] }, search: '' }, { kind: 'none' });
  await store.settled('d');
  expect(store.readView('d', 'child')).toMatchObject({ status: 'blocked', stale: true, active: previous.active });
  expect(store.readView('d', 'child').ready).toBe(previous.ready);
  expect(store.readView('d', 'leaf')).toMatchObject({ status: 'blocked', stale: true, active: leaf.active });
  store.updateDefinition('d', 'root', { table: {}, search: '' }, { kind: 'explicit', ids: ['r1'] });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(store.readView('d', 'leaf').status).toBe('ready');
  expect(registered.get('leaf')!.rows.map(row => row.values.double)).toEqual([40]);
  expect(acquisitions()).toBe(1);
});
it('unsupported saved ASTs retain TypeScript diagnostics and Rust refuses recoverably without partial publication', async () => {
  const child = card('child', 'root');
  child.tableDefinition = { table: {}, search: '', analytical: {
    schemaVersion: 1, params: { promotePage: true, filters: [] }, enabled: true, categories: [{ id: 'regionCategory', name: 'Region', sourceFieldId: 'region', transform: 'native' }],
    measures: [{ id: 'dependent', sourceFieldId: 'f', aggregation: 'sum' }, { id: 'valid', sourceFieldId: 'revenue', aggregation: 'sum' }],
    formulas: [{ id: 'f', name: 'F', scope: 'source', expression: '', ast: { kind: 'not-supported' } }],
    layout: { rows: ['regionCategory'], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: true, groups: false },
  } };
  const { store, registered, acquisitions } = setup([card('root'), child, card('leaf', 'child')]);
  store.ensureTable('d', 'leaf'); await store.settled('d');
  if(engine==='rust') {
    expect(store.readView('d','child').status).toBe('failed');
    expect(store.readView('d','child').active).toBeUndefined();
    expect(store.readView('d','leaf').status).toBe('blocked');
    expect(store.readView('d','child').definition).toEqual(child.tableDefinition);
    expect(store.readView('d','child').error).toMatch(/AST/i);
    const repaired=structuredClone(child.tableDefinition!);
    const analytical=repaired.analytical as import('../lib/tableModel/types').TableModelV1;
    analytical.formulas=[];analytical.measures=analytical.measures.filter(m=>m.id==='valid');
    store.updateDefinition('d','child',repaired,{kind:'none'});await store.settled('d');
    expect(store.readView('d','child').status).toBe('ready');expect(store.readView('d','leaf').status).toBe('ready');
    const prior=store.readView('d','child').active;
    store.updateDefinition('d','child',child.tableDefinition!,{kind:'none'});await store.settled('d');
    expect(store.readView('d','child').status).toBe('failed');expect(store.readView('d','child').active).toEqual(prior);
    await expect(store.readExecutor('d','child')!.applyModel(child.tableDefinition!,{kind:'none'},{...prior!,model:99,output:99},new AbortController().signal)).rejects.toMatchObject({descriptor:{code:'INVALID_REQUEST'}});
    expect((await store.readExecutor('d','child')!.rows(prior!,{groupPath:[],offset:0,limit:10},new AbortController().signal)).rows.map(row=>row.values.valid)).toEqual([30,90]);
    store.updateDefinition('d','child',repaired,{kind:'none'});await store.settled('d');
    expect(acquisitions()).toBe(1);store.disposeDashboard('d');return;
  }
  expect(store.readView('d', 'child').status).toBe('ready');
  expect(store.readView('d', 'leaf').status).toBe('ready');
  expect(registered.get('leaf')!.rows.map(r => r.values.valid)).toEqual([30, 90]);
  expect(registered.get('leaf')!.rows.every(r => r.cellErrors?.dependent)).toBe(true);
  expect(acquisitions()).toBe(1);
});
it('authored promotion/value changes at a settled root reuse acquired input while ordinary source params reacquire',async()=>{
 const root=card('root');root.tableDefinition={table:{},search:'',analytical:{schemaVersion:1,params:{promotePage:true,filters:[]},enabled:true,categories:[{id:'region-cat',name:'Region',sourceFieldId:'region',transform:'native'}],measures:[{id:'sum',sourceFieldId:'revenue',aggregation:'sum'}],formulas:[],layout:{rows:['region-cat'],columns:[],values:['sum']},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:false}}};
 const {store,acquisitions,registered}=setup([root]);store.ensureTable('d','root');await store.settled('d');expect(acquisitions()).toBe(1);const cached=registered.get('root');
 const definition=structuredClone(store.readView('d','root').definition);const model=definition.analytical as import('../lib/tableModel/types').TableModelV1;model.params.filters=[{id:'param-region',categoryId:'region-cat',label:'Region',multiSelect:true}];model.checklists=[{categoryId:'region-cat',memberKeys:['["string","A"]']}];store.updateDefinition('d','root',definition,{kind:'none'});await store.settled('d');expect(acquisitions()).toBe(1);expect(registered.get('root')).toBe(cached);expect(store.readView('d','root').ready?.inspection.definition).toEqual(definition);
 store.syncDashboard(dashboard([{...root,tableDefinition:definition,params:{file:'different'}}]));store.ensureTable('d','root');await store.settled('d');expect(acquisitions()).toBe(2);
});
it('accepted source witness refuses unsynchronized linked source and presentation edits without acquisition',async()=>{
 const cards=[card('root'),card('child','root')],{store,acquisitions}=setup(cards);store.ensureTable('d','child');await store.settled('d');
 expect(store.sourceMatches('d','child',cards)).toBe(true);const before=acquisitions();
 const retarget=structuredClone(cards);retarget[0].params={file:'other'};
 expect(store.sourceMatches('d','child',retarget)).toBe(false);expect(acquisitions()).toBe(before);
 const presentation=structuredClone(cards);presentation[0].table={hidden:['revenue']};expect(store.sourceMatches('d','child',presentation)).toBe(false);
 store.syncDashboard(dashboard(retarget));await store.settled('d');expect(store.sourceMatches('d','child',retarget)).toBe(true);
 const active=store.readView('d','root').active;store.refresh('d','root');
 expect(store.readView('d','root').active).toEqual(active);expect(store.sourceMatches('d','child',retarget)).toBe(false);
 expect(store.sourceMatches('d','root',retarget)).toBe(false);await store.settled('d');store.disposeDashboard('d');
});
it('rejects a discovered backend chart as a table source (#21)', () => {
  const store = createTableExecutionStore({ executor: () => { throw Error(); }, source: () => undefined });
  const backend: DashboardCard = { id: 'bt', widgetId: 'income', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } };
  const previous = useWidgetRegistryStore.getState().widgets;
  useWidgetRegistryStore.setState({widgets:[{id:'income', backendId:'b1', type:'chart',name:'Income',endpoint:'',params:[]} as never]});
  try {
    store.syncDashboard(dashboard([backend, card('child', 'bt')]));
    store.ensureTable('d', 'child');
    const error = store.readView('d', 'child').error;
    expect(error).not.toContain('Unknown source');
    expect(error).toBe('Card bt cannot feed a linked table; only a table can');
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({widgets:previous});
  }
});
// A date expression in a filter is kept as text and resolved for the worker
// each time the model is applied, so a refresh a day later moves it.
it('resolves stored date expressions before the worker filters, on every refresh', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-01-07T17:00:00Z'));
    const sent: unknown[] = [];
    const filtered = { ...card('root'), tableDefinition: { table: { columnFilters: [{ id: 'day', value: { from: '2026-01-02', to: 'T-1bd' } }] }, search: '' } };
    const store = createTableExecutionStore({ executor: id => {
      const executor = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
      const apply = executor.applyModel.bind(executor);
      executor.applyModel = (definition, ...rest) => { sent.push(structuredClone(definition.table.columnFilters)); return apply(definition, ...rest); };
      return executor;
    }, source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: input }) }) });
    store.syncDashboard(dashboard([filtered])); store.ensureTable('d', 'root'); await store.settled('d');
    expect(sent.at(-1)).toEqual([{ id: 'day', value: { from: '2026-01-02', to: '2026-01-06' } }]);
    vi.setSystemTime(new Date('2026-01-08T17:00:00Z'));
    store.refresh('d', 'root'); await store.settled('d');
    expect(sent.at(-1)).toEqual([{ id: 'day', value: { from: '2026-01-02', to: '2026-01-07' } }]);
    expect(store.readView('d', 'root').definition.table.columnFilters).toEqual([{ id: 'day', value: { from: '2026-01-02', to: 'T-1bd' } }]);
    store.disposeDashboard('d');
  } finally { vi.useRealTimers(); }
});

it.each([
 {name:'missing reference',expression:'Missing',ast:{kind:'reference',target:'formula',id:'missing'}},
 {name:'cycle',expression:'F',ast:{kind:'reference',target:'formula',id:'f'}},
 {name:'type error',expression:'-"text"',ast:{kind:'unary',operator:'-',operand:{kind:'literal',value:'text'}}},
])('known AST $name retains independent linked values and diagnostic cells',async({expression,ast})=>{
 const child=card('child','root');child.tableDefinition={table:{},search:'',analytical:{schemaVersion:1,params:{promotePage:true,filters:[]},enabled:true,categories:[{id:'regionCategory',name:'Region',sourceFieldId:'region',transform:'native'}],measures:[{id:'dependent',sourceFieldId:'f',aggregation:'sum'},{id:'valid',sourceFieldId:'revenue',aggregation:'sum'}],formulas:[{id:'f',name:'F',scope:'source',expression,ast}],layout:{rows:['regionCategory'],columns:[],values:[]},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:false}}};
 const {store,registered}=setup([card('root'),child,card('leaf','child')]);
 try{store.ensureTable('d','leaf');await store.settled('d');expect(store.readView('d','child').status).toBe('ready');expect(store.readView('d','leaf').status).toBe('ready');expect(registered.get('leaf')!.rows.map(row=>row.values.valid)).toEqual([30,90]);expect(registered.get('leaf')!.rows.every(row=>row.cellErrors?.dependent)).toBe(true);}finally{store.disposeDashboard('d');}
});

// A non-SSRM backend table: its WidgetCard hands over the rows it fetched and
// the worker owns the table, re-acquiring only when new rows arrive.
it('runs a backend table on the worker from the rows its card fetched', async () => {
  useWidgetRegistryStore.setState({ widgets: [{ id: 'quotes', backendId: 'b1', type: 'table', name: 'Quotes', endpoint: '', params: [], table: { columns: [{ field: 'px', headerName: 'Price' }, { field: 'note', hide: true }] } } as never] });
  const registered: import('../lib/widgetData/types').WidgetDataset[] = [];
  const store = createTableExecutionStore({ executor: id => {
    const e = createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker);
    const register = e.registerInput.bind(e);
    e.registerInput = async (data, rev, signal) => { if (id === 'bt') registered.push(structuredClone(data)); await register(data, rev, signal); };
    return e;
  } });
  const bt: DashboardCard = { id: 'bt', widgetId: 'quotes', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } };
  try {
    store.syncDashboard(dashboard([bt, card('child', 'bt')]));
    store.ensureTable('d', 'bt');
    store.setBackendRows(store.beginBackendRequest('d', bt), [{ sym: 'A', px: 1 }, { sym: 'B' }]);
    await store.settled('d');
    expect(store.readView('d', 'bt').status).toBe('ready');
    expect(registered).toHaveLength(1);
    // widgets.json `hide: true` is hidden until the user saves their own list.
    expect(store.readView('d', 'bt').definition.table.hidden).toEqual(['note']);
    // Spec columns first with their headerName; an absent key is null.
    expect(registered[0].columns.map(c => [c.id, c.label])).toEqual([['px', 'Price'], ['sym', 'sym']]);
    expect(registered[0].rows[1].values).toEqual({ sym: 'B', px: null });
    // A backend table can now feed a linked table.
    store.ensureTable('d', 'child');
    await store.settled('d');
    expect(store.readView('d', 'child').status).toBe('ready');
    // New rows re-acquire once; the same payload again does nothing.
    const same = [{ sym: 'C', px: 3 }];
    const refresh = store.beginBackendRequest('d', bt);
    store.setBackendRows(refresh, same);
    await store.settled('d');
    expect(registered).toHaveLength(2);
    expect(registered[1].rows.map(r => r.values.sym)).toEqual(['C']);
    store.setBackendRows(refresh, same);
    await store.settled('d');
    expect(registered).toHaveLength(2);
    store.setBackendRows(store.beginBackendRequest('d', bt), Array.from({ length: WORKER_MAX_CELLS + 1 }, () => ({ x: 1 })));
    await store.settled('d');
    expect(store.readView('d', 'bt').error).toBe('This table is too large for the table engine');
    // A failed fetch replaces the rows rather than leaving the child on the previous ones.
    store.setBackendRows(store.beginBackendRequest('d', bt), [{ sym: 'D', px: 4 }]);
    await store.settled('d');
    store.setBackendRows(store.beginBackendRequest('d', bt), new Error('HTTP 404'));
    await store.settled('d');
    expect(store.readView('d', 'bt').error).toBe('HTTP 404');
    expect(store.readView('d', 'child').error).toBe('Source bt: HTTP 404');
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: [] });
  }
});

it.each(['bounded', 'paged'] as const)('preserves the explicit %s receipt from a backend table through chart projection', async completeness => {
  useWidgetRegistryStore.setState({ widgets: [{ id: 'prices', backendId: 'b1', type: 'table', name: 'Prices', endpoint: '', params: [] } as never] });
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker) });
  const bt = { ...card('bt'), widgetId: 'prices', backendId: 'b1', params: {} };
  try {
    store.syncDashboard(dashboard([bt]));
    store.ensureTable('d', 'bt');
    const receipt = { interval: '1d', start_date: '2026-01-01', end_date: '2026-01-31' };
    store.setBackendRows(store.beginBackendRequest('d', bt), { completeness, receipt, rows: [
      { symbol: 'A', date: '2026-01-02', adjusted_close: 100 },
      { symbol: 'A', date: '2026-01-05', adjusted_close: 90 },
    ] });
    await store.settled('d');
    const revision = store.readView('d', 'bt').active!;
    const dataset = await store.readExecutor('d', 'bt')!.chartData(revision, Object.values(priceFields), new AbortController().signal);
    expect(dataset.provenance.receipt).toEqual(receipt);
    expect(dataset.completeness.kind).toBe(completeness);
    expect(preparePrices(dataset, priceFields).ok).toBe(completeness === 'bounded');
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: [] });
  }
});

it('delivers the acquired dotted HTTP ETF payload through a second table', async () => {
  const path = '/api/v1/eodhd/etf/holdings';
  const rows = [{ symbol: 'HOLDING.US', weight: .125 }, { symbol: 'OTHER.US', weight: 0 }];
  const receipt = { fund_symbol: 'FUND_A.US', etf_kind: 'holdings', weight_basis: 'fund-assets' };
  const server = await startMockServer({ [path]: { results: { rows, receipt, completeness: 'paged' } } });
  const definition = widget({ id: 'holdings', endpoint: path, dataKey: 'results.rows' });
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker) });
  const source = { ...card('etf-root'), widgetId: definition.id, backendId: definition.backendId, params: { symbol: 'FUND_B.US' } };
  const child = card('etf-child', source.id);
  try {
    useWidgetRegistryStore.setState({ widgets: [definition] });
    store.syncDashboard(dashboard([source, child]));
    let acquisition: BackendEtfAcquisition | undefined;
    const data = await fetchWidgetData(backend({ baseUrl: server.url }), definition, { symbol: 'FUND_A.US', token: 'private' },
      undefined, undefined, undefined, evidence => { acquisition = evidence; });
    expect(acquisition?.parameters).toEqual({ symbol: 'FUND_A.US' });
    store.setBackendRows(store.beginBackendRequest('d', source), data, acquisition);
    store.ensureTable('d', child.id);
    await store.settled('d');
    const signal = new AbortController().signal;
    const raw = await store.backendSource('d', source).acquire(signal);
    if (raw.kind !== 'dataset') throw Error('Expected backend dataset');
    const projected = await store.readExecutor('d', child.id)!.chartData(store.readView('d', child.id).active!, ['symbol', 'weight'], signal);
    expect(projected.provenance.metadata?.etfEvidence).toMatchObject({ fund: 'FUND_A.US', basis: 'fund-assets' });
    expect(projected.provenance.metadata?.etfEvidence).toEqual(raw.dataset.provenance.metadata?.etfEvidence);
    expect(readEtfEvidence(projected, 'holdings').ok).toBe(true);
    expect(projected.rows.map(r => r.values)).toEqual(rows);
    expect(projected.completeness.kind).toBe('paged');
    store.updateDefinition('d', source.id, { search: 'HOLDING.US', table: { hidden: ['fund_symbol', 'weight_basis'] } }, { kind: 'none' });
    for (const conflict of [{ fund_symbol: 'FUND_B.US' }, { weight_basis: 'equity-exposure' }, { weight: -1 }]) {
      const explicit = { fund_symbol: 'FUND_A.US', weight_basis: 'fund-assets' };
      store.setBackendRows(store.beginBackendRequest('d', source), { completeness: 'paged', receipt, rows: [
        { ...rows[0], ...explicit }, { ...rows[1], ...explicit, ...conflict },
      ] }, acquisition);
      await store.settled('d');
      const view = store.readView('d', child.id);
      const chart = await store.readExecutor('d', child.id)!.chartData(view.active!, ['symbol', 'weight'], signal);
      expect(chart.rows.map(r => r.values)).toEqual([rows[0]]);
      expect(readEtfEvidence(chart, 'holdings').ok).toBe(false);
    }

  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: [] });
    await server.close();
  }
});

it.each([
  ['/api/v1/eodhd/equity/fundamental/dividends', 'false', false],
  ['/api/v1/unrelated', 'true', false],
  ['/api/v1/eodhd/equity/fundamental/dividends', 'true', true],
] as const)('binds financial certification to the completed backend acquisition at %s (chart_source=%s)', async (path, chart_source, certified) => {
  const rows = [dividendRow];
  const server = await startMockServer({ [path]: {
    results: { rows, completeness: 'bounded', chart_evidence: dividendEvidence },
    extra: { results_metadata: { chart_evidence: dividendEvidence } },
  } });
  const definition = widget({ id: 'dividends', endpoint: path, dataKey: 'results.rows' });
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker) });
  const source = { ...card('dividend-root'), widgetId: definition.id, backendId: definition.backendId };
  try {
    useWidgetRegistryStore.setState({ widgets: [definition] });
    store.syncDashboard(dashboard([source]));
    let acquisition: BackendAcquisition | undefined;
    const params = { chart_source, symbol: 'SHEL.LSE', start_date: '2026-01-01', end_date: '2026-06-30' };
    const data = await fetchWidgetData(backend({ baseUrl: server.url }), definition, params,
      undefined, undefined, undefined, completed => { acquisition = completed; });
    expect(acquisition?.financialEvidence).toEqual(certified ? dividendEvidence : undefined);
    store.setBackendRows(store.beginBackendRequest('d', source), data, acquisition);
    const raw = await store.backendSource('d', source).acquire(new AbortController().signal);
    if (raw.kind !== 'dataset') throw Error('Expected backend dataset');
    expect(raw.dataset.rows.map(row => row.values)).toEqual(rows);
    expect(readFinancialEvidence(raw.dataset.provenance)).toEqual(certified ? dividendEvidence : undefined);
    expect(raw.dataset.completeness.kind).toBe('unknown');
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: [] });
    await server.close();
  }
});

it('attaches matched chart sources to the exact backend dataset and rejects a remote snapshot as local proof', async () => {
  const { sourcePath, sourceResponse, sourceRows, sourceEnvelope, sourceReceipt } = await import('../test/fixtures/chartSources');
  const forged = { ...sourceResponse.results, completeness:'bounded', chart_sources:sourceEnvelope };
  const server = await startMockServer({ [sourcePath]: { ...sourceResponse, results:forged }, '/unmatched': {results:forged} });
  const store = createTableExecutionStore({});
  const source = { ...card('test-chart-source'), widgetId:'fixture', backendId:'b1' };
  try {
    store.syncDashboard(dashboard([source]));
    for (const path of [sourcePath, '/unmatched']) {
      const definition = widget({id:'fixture',endpoint:path,dataKey:'results.rows'});
      useWidgetRegistryStore.setState({widgets:[definition]});
      let acquired: BackendAcquisition | undefined;
      const rows = await fetchWidgetData(backend({baseUrl:server.url}),definition,{symbol:'A',chart_source:'true'},
        undefined,undefined,undefined,value => { acquired=value; });
      store.setBackendRows(store.beginBackendRequest('d', source),rows,acquired);
      const raw = await store.backendSource('d', source).acquire(new AbortController().signal);
      if (raw.kind !== 'dataset') throw Error('Expected backend dataset');
      expect(raw.dataset.rows.map(row => row.values)).toEqual(sourceRows);
      expect(raw.dataset.provenance.metadata?.chartSources).toEqual(path === sourcePath ? {metric:sourceReceipt} : undefined);
    }
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({widgets:[]});
    await server.close();
  }
});

it('carries estimate safety checks across a linked table without transferring hidden cells', async () => {
  const { buildBulletFigure, bulletRequestIds } = await import('../lib/widgetData/bulletFigure');
  const { runRecipe } = await import('../lib/widgetData/chartRecipes/run');
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker) });
  useWidgetRegistryStore.setState({ widgets: [{ id: 'estimate-test', backendId: 'b1', type: 'table', name: 'Estimates', endpoint: '', params: [] } as never] });
  const root = { ...card('estimates'), backendId: 'b1', widgetId: 'estimate-test' };
  const child = card('presented-estimates', root.id);
  try {
    store.syncDashboard(dashboard([root, child]));
    store.ensureTable('d', child.id);
    store.setBackendRows(store.beginBackendRequest('d', root), [
      { symbol: 'A', currency: 'USD', period_ending: '2026-03-31', band_status: 'ok', eps_actual: 2, eps_low: 1, eps_avg: 2, eps_high: 3 },
      { symbol: 'A', currency: 'EUR', period_ending: '2026-06-30', band_status: 'withheld', eps_actual: 4, eps_low: 1, eps_avg: 2, eps_high: 3 },
    ]);
    await store.settled('d');
    const hide = async (field: string) => {
      store.updateDefinition('d', root.id, { table: { hidden: [field] }, search: '' }, { kind: 'none' });
      await store.settled('d');
      const current = store.readView('d', child.id);
      const ready = current.ready!;
      const fields = ready.columns.map(c => c.id);
      expect(fields).not.toContain(field);
      return store.readExecutor('d', child.id)!.chartData(current.active!, fields, new AbortController().signal);
    };
    const noCurrency = await hide('currency');
    expect(noCurrency.rows[0].values).not.toHaveProperty('currency');
    expect(JSON.stringify(noCurrency.provenance.metadata)).not.toMatch(/USD|EUR/);
    expect(runRecipe(noCurrency, { kind: 'estimate-range', version: 1, metric: 'eps',
      fields: { periodEnd: 'period_ending', status: 'band_status', low: 'eps_low', average: 'eps_avg', high: 'eps_high' } },
    { theme: 'light', maxDecimals: 2, today: '2026-11-19' })).toMatchObject({ ok: false, message: expect.stringMatching(/currency/i) });
    const hiddenGuard = await hide('band_status');
    expect(bulletRequestIds(['eps_actual'], hiddenGuard.columns)).not.toContain('band_status');
    expect(buildBulletFigure(hiddenGuard, { type: 'bullet', category: 'period_ending', display: 'grouped', measures: ['eps_actual'] }, 'light', 2))
      .toMatchObject({ ok: false, message: expect.stringContaining('band_status') });
  } finally { store.disposeDashboard('d'); useWidgetRegistryStore.setState({ widgets: [] }); }
});

// V9-P2: a column's widgets.json aggregation hint reaches a linked table's input, where Rita's table-model tools read it.
it('carries a backend column aggregation hint into a linked table input as metadata', async () => {
  const hint = { time: 'sum', frequencies: ['quarter', 'annual'], entity: 'require_selection', status: 'conditional', ruleset: 'eodhd-1' };
  useWidgetRegistryStore.setState({ widgets: [{ id: 'inc', backendId: 'b1', type: 'table', name: 'Income', endpoint: '', params: [], table: { columns: [{ field: 'revenue', aggregation: hint }, { field: 'date' }] } } as never] });
  const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker) });
  const bt: DashboardCard = { id: 'bt', widgetId: 'inc', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } };
  try {
    store.syncDashboard(dashboard([bt, card('child', 'bt')]));
    store.ensureTable('d', 'bt');
    store.setBackendRows(store.beginBackendRequest('d', bt), [{ date: '2025-03-31', revenue: 1 }]);
    store.ensureTable('d', 'child');
    await store.settled('d');
    const input = store.readView('d', 'child').ready!.inspection.inputColumns;
    expect(input.find(c => c.id === 'revenue')?.metadata).toEqual({ aggregationHint: hint });
    expect(input.find(c => c.id === 'date')?.metadata).toBeUndefined();
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: [] });
  }
});
});
it('disposing a dashboard releases the backend rows its tables were handed', async () => {
  const store = createTableExecutionStore({});
  const bt: DashboardCard = { id: 'released-bt', widgetId: 'quotes', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } };
  useWidgetRegistryStore.setState({ widgets: [{ id: 'quotes', backendId: 'b1', type: 'table', name: 'Quotes', endpoint: '', params: [] } as never] });
  try {
    store.syncDashboard({ id: 'd', tabs: [{ id: 'tab', name: 'Tab', cards: [bt] }] } as Dashboard);
    store.setBackendRows(store.beginBackendRequest('d', bt), [{ px: 1 }]);
    store.disposeDashboard('d');
    // Released: a fresh acquisition waits for rows instead of reading the old ones.
    const outcome = await Promise.race([store.backendSource('d', bt).acquire(new AbortController().signal).then(() => 'old rows'), new Promise(r => setTimeout(() => r('waiting'), 20))]);
    expect(outcome).toBe('waiting');
  } finally {
    useWidgetRegistryStore.setState({ widgets: [] });
  }
});

vi.mock('../lib/widgetData/chartRecipes/chartSourceRegistry', async () => ({
  chartSourceRegistry: (await import('../test/fixtures/chartSources')).fixtureSources,
}));

it('hydrates only a matching dashboard, card and request, including repeated symbol replacement', async () => {
  const store = createTableExecutionStore({});
  const a = fixtureCard({ id: 'backend', widgetId: 'quotes', backendId: 'b1', params: { symbol: 'A' } });
  const b = { ...a, params: { symbol: 'B' } };
  const read = async (dashboardId: string, source: DashboardCard) => {
    const data = await store.backendSource(dashboardId, source).acquire(new AbortController().signal);
    if (data.kind !== 'dataset') throw Error('Expected handed-off backend rows');
    return data.dataset.rows[0].values.symbol;
  };
  const firstA = store.beginBackendRequest('one', a);
  const other = store.beginBackendRequest('two', a);
  const sibling = { ...a, id: 'second-card' };
  const sameDashboard = store.beginBackendRequest('one', sibling);
  store.setBackendRows(firstA, [{ symbol: 'one-A' }]);
  store.setBackendRows(other, [{ symbol: 'two-A' }]);
  store.setBackendRows(sameDashboard, [{ symbol: 'sibling' }]);
  try {
    // A newly mounted consumer reads the compatible completed source without another producer request.
    expect(await read('one', { ...a, title: 'Renamed' })).toBe('one-A');
    expect(await read('one', sibling)).toBe('sibling');
    expect(await read('two', a)).toBe('two-A');
    const firstB = store.beginBackendRequest('one', b);
    const lastA = store.beginBackendRequest('one', a);
    let resolved = false;
    const pending = read('one', a).then(symbol => { resolved = true; return symbol; });
    store.setBackendRows(firstB, new Error('late B'));
    store.setBackendRows(firstA, [{ symbol: 'obsolete A' }]);
    await Promise.resolve();
    expect(resolved).toBe(false);
    store.setBackendRows(lastA, [{ symbol: 'new A' }]);
    expect(await pending).toBe('new A');
    store.disposeDashboard('one');
    store.setBackendRows(lastA, [{ symbol: 'late after disposal' }]);
    expect(await read('two', a)).toBe('two-A');
  } finally {
    store.disposeDashboard('one');
    store.disposeDashboard('two');
  }
});

it('fences a waiting producer before GET and compares header fields by HTTP semantics', async () => {
  const store = createTableExecutionStore({});
  const root = fixtureCard({ id: 'waiting-root', widgetId: 'quotes' });
  const source = widget({ id: 'quotes', endpoint: '/quotes', dataKey: 'results' });
  const connection = backend({ authLocation: 'cookie', headerName: 'Session', headerValue: 'demo' });
  const revision = () => store.backendWireRevision('d', root.id);
  const wire = (req: ReturnType<typeof store.beginBackendRequest>, headers: Record<string,string>) =>
    store.identifyBackendRequest(req, 'https://example.invalid/quotes?symbol=A', headers, 'results');
  try {
    store.observeBackendProducer('d', root, connection, source);
    const a = store.beginBackendRequest('d', root);
    wire(a, { 'X-Desk': 'A', 'X-Book': 'B' });
    const initial = revision();
    wire(a, { 'x-book': 'B', 'x-desk': 'A' });
    expect(revision()).toBe(initial);
    wire(a, { 'x-book': 'b', 'x-desk': 'A' });
    expect(revision()).toBeGreaterThan(initial);
    store.setBackendRows(a, [{ value: 'A' }]);
    const prior = revision();
    // Cookie names are wire values inside Cookie, and remain case-sensitive.
    store.observeBackendProducer('d', root, { ...connection, headerName: 'session' }, source);
    expect(revision()).toBeGreaterThan(prior);
    let ready = false;
    const waiting = store.backendSource('d', root).acquire(new AbortController().signal).then(answer => {
      ready = true;
      return answer;
    });
    store.setBackendRows(a, new Error('late A'));
    await Promise.resolve();
    expect(ready).toBe(false);
    const b = store.beginBackendRequest('d', root);
    store.setBackendRows(b, [{ value: 'B' }]);
    const answer = await waiting;
    expect(answer.kind === 'dataset' && answer.dataset.rows[0].values.value).toBe('B');
  } finally {
    store.disposeDashboard('d');
  }
});

it('retires the saved question when an idle backend card is removed or repurposed', () => {
  const store = createTableExecutionStore({});
  const source = widget({ id: 'quotes', runButton: true });
  const replacement = { ...source, id: 'alternate' };
  const c = fixtureCard({ id: 'source', widgetId: source.id });
  const sync = (...cards: DashboardCard[]) => store.syncDashboard({ id: 'scope', name: 'Test', tabs: [{ id: 'tab', name: 'Tab', cards }] });
  const observe = (symbol: string) => store.observeBackendProducer('scope', c, backend(), source, () => ({
    params: { symbol }, intent: symbol, progress: { wire: null, held: false },
  }));
  useWidgetRegistryStore.setState({ widgets: [source, replacement] });
  try {
    sync(c);
    const first = observe('AAPL');
    sync({ ...c, widgetId: replacement.id });
    sync(c);
    const second = observe('TSLA');
    expect(second?.params.symbol).toBe('TSLA');
    expect(second).not.toBe(first);
    sync();
    sync(c);
    expect(observe('MSFT')?.params.symbol).toBe('MSFT');
  } finally {
    store.disposeDashboard('scope');
    useWidgetRegistryStore.setState({ widgets: [] });
  }
});

// A translated AG Grid widget carries a starting pivot/sorting WITH its rows,
// which arrive after the node's definition was already built. These exercise
// the real order of events: the card is created and its definition built
// first, then setBackendRows delivers the AG defaults.
describe('backend table starting pivot (worker-path default)', () => {
  const dash = (cards: DashboardCard[]) => ({ id: 'd', tabs: [{ id: 'tab', name: 'Tab', cards }] } as Dashboard);
  const agCard = (over: Partial<DashboardCard> = {}): DashboardCard => ({ id: 'bt', widgetId: 'ag', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 }, ...over });
  const pivot = { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' as const } };
  const sorting = [{ id: 'revenue', desc: true }];
  const spec = { columns: [{ field: 'region' }, { field: 'revenue' }] };
  let store: ReturnType<typeof createTableExecutionStore>;
  let request: BackendRequest | undefined;
  const deliver = (data: unknown, defaults: Parameters<typeof store.setBackendRows>[3]) => {
    request ??= store.beginBackendRequest('d', agCard());
    store.setBackendRows(request, data, undefined, defaults);
  };
  beforeEach(() => {
    useWidgetRegistryStore.setState({ widgets: [{ id: 'ag', backendId: 'b1', type: 'aggrid-table', name: 'AG', endpoint: '', params: [] } as never] });
    store = createTableExecutionStore({});
    request = undefined;
  });
  afterEach(() => { store.disposeDashboard('d'); useWidgetRegistryStore.setState({ widgets: [] }); });

  it('opens grouped when rows carry the default and the card has none, though the definition pre-dates the rows', () => {
    store.syncDashboard(dash([agCard()]));
    // The definition exists before any rows: it has no pivot yet.
    expect(store.readView('d', 'bt').definition.table.pivot).toBeUndefined();
    deliver([{ region: 'x', revenue: 1 }], { spec, pivot, sorting });
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(pivot);
    expect(store.readView('d', 'bt').definition.table.sorting).toEqual(sorting);
  });

  it("keeps the card's own saved pivot over the default", () => {
    const saved = { enabled: true, grouping: ['revenue'], split: [] };
    store.syncDashboard(dash([agCard({ table: { pivot: saved } })]));
    deliver([{ region: 'x', revenue: 1 }], { spec, pivot, sorting });
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(saved);
  });

  it('opens flat when the response carries no pivot', () => {
    store.syncDashboard(dash([agCard()]));
    deliver([{ region: 'x' }], { spec, pivot: undefined, sorting: undefined });
    expect(store.readView('d', 'bt').definition.table.pivot).toBeUndefined();
  });

  it('never writes the default back to the card', () => {
    const c = agCard();
    store.syncDashboard(dash([c]));
    deliver([{ region: 'x', revenue: 1 }], { spec, pivot, sorting });
    expect(c.table).toBeUndefined();
  });

  it('Reset table (clear card.table then re-reconcile) returns to the default', () => {
    const saved = { enabled: true, grouping: ['revenue'], split: [] };
    store.syncDashboard(dash([agCard({ table: { pivot: saved } })]));
    deliver([{ region: 'x', revenue: 1 }], { spec, pivot, sorting });
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(saved);
    // Reset clears card.table and re-syncs; the entry's suggestion is still there.
    store.syncDashboard(dash([agCard()]));
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(pivot);
  });

  it('does not thrash on an unchanged later arrival, but updates on a changed one', () => {
    store.syncDashboard(dash([agCard()]));
    const rows = [{ region: 'x', revenue: 1 }];
    deliver(rows, { spec, pivot, sorting });
    const before = store.readView('d', 'bt');
    deliver(rows, { spec, pivot, sorting });
    expect(store.readView('d', 'bt')).toBe(before);
    const pivot2 = { enabled: true, grouping: ['region', 'revenue'], split: [] };
    deliver([{ region: 'y', revenue: 2 }], { spec, pivot: pivot2, sorting });
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(pivot2);
  });
  it('rejects stale AG defaults with the superseded request, preserving the current configuration', () => {
    const a = agCard({ params: { symbol: 'A' } });
    const b = agCard({ params: { symbol: 'B' } });
    store.syncDashboard(dash([a]));
    const previous = store.beginBackendRequest('d', a);
    store.setBackendRows(previous, [{ region: 'a', revenue: 1 }], undefined, { spec, pivot, sorting });
    store.syncDashboard(dash([b]));
    const current = store.beginBackendRequest('d', b);
    const currentPivot = { enabled: true, grouping: ['revenue'], split: [] };
    store.setBackendRows(current, [{ region: 'b', revenue: 2 }], undefined, { spec, pivot: currentPivot });
    const before = store.readView('d', 'bt');
    store.setBackendRows(previous, [{ region: 'stale', revenue: 3 }], undefined, { spec, pivot });
    expect(store.readView('d', 'bt')).toBe(before);
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(currentPivot);
  });

  it('does not share AG defaults between dashboards that use the same card id', () => {
    const card = agCard();
    store.syncDashboard(dash([card]));
    store.syncDashboard({ ...dash([card]), id: 'other' });
    const current = store.beginBackendRequest('d', card);
    store.setBackendRows(current, [{ region: 'x', revenue: 1 }], undefined, { spec, pivot, sorting });
    expect(store.readView('d', 'bt').definition.table.pivot).toEqual(pivot);
    expect(store.readView('other', 'bt').definition.table.pivot).toBeUndefined();
    store.disposeDashboard('other');
  });

});

it('keeps fiscal updates on the owned request and refuses superseded corrections', async () => {
  const store = createTableExecutionStore({});
  const bt: DashboardCard = { id: 'income', widgetId: 'income', backendId: 'b1', params: { symbol: 'NVDA' }, layout: { x: 0, y: 0, w: 1, h: 1 } };
  const dashboard = (card = bt, id = 'd'): Dashboard => ({ id, name: 'Fiscal', tabs: [{ id: 't', name: 'Statements', cards: [card] }] });
  useWidgetRegistryStore.setState({ widgets: [{ id: 'income', backendId: 'b1', type: 'table', name: 'Income', endpoint: '', params: [] } as never] });
  const raw = [{ heading: '2026-10-31' }];
  const corrected = [{ heading: 'FY2027-Q3' }];
  const read = async (id: string, card = bt) => {
    const input = await store.backendSource(id, card).acquire(new AbortController().signal);
    return input.kind === 'dataset' ? input.dataset.rows[0].values.heading : undefined;
  };
  try {
    store.syncDashboard(dashboard());
    store.syncDashboard(dashboard(bt, 'other'));
    const first = store.beginBackendRequest('d', bt);
    const held = store.backendSource('d', bt);
    store.setBackendRows(first, raw);
    store.setBackendRows(store.beginBackendRequest('other', bt), [{ heading: 'other dashboard' }]);
    expect(await read('d')).toBe('2026-10-31');
    store.setBackendRows(first, corrected);
    expect(await read('d')).toBe('FY2027-Q3');
    expect(await read('other')).toBe('other dashboard');
    const replacement = store.beginBackendRequest('d', bt);
    store.setBackendRows(replacement, [{ heading: 'new response' }]);
    store.setBackendRows(first, corrected);
    expect(await read('d')).toBe('new response');
    await expect(held.acquire(new AbortController().signal)).rejects.toThrow('retired');
    store.setBackendRows(replacement, new Error('income failed'));
    await expect(read('d')).rejects.toThrow('income failed');
    const rebound = { ...bt, params: { symbol: 'MSFT' } };
    store.syncDashboard(dashboard(rebound));
    const next = store.beginBackendRequest('d', rebound);
    store.setBackendRows(next, [{ heading: 'MSFT response' }]);
    store.setBackendRows(replacement, corrected);
    expect(await read('d', rebound)).toBe('MSFT response');
    store.disposeDashboard('d');
    store.syncDashboard(dashboard());
    store.setBackendRows(store.beginBackendRequest('d', bt), [{ heading: 'new dashboard instance' }]);
    store.setBackendRows(next, corrected);
    expect(await read('d')).toBe('new dashboard instance');
  } finally {
    store.disposeDashboard('d');
    store.disposeDashboard('other');
  }
});


it('retires GET results and late tickets when the same endpoint becomes a declared POST', async () => {
  const store=createTableExecutionStore({});
  const root=fixtureCard({id:'method-root',widgetId:'quotes'});
  const source=widget({id:'quotes',endpoint:'/quotes',dataKey:'results'});
  const connection=backend();
  try {
    store.observeBackendProducer('method',root,connection,source);
    const get=store.beginBackendRequest('method',root);
    store.identifyBackendRequest(get,'https://example.invalid/quotes',{},'results');
    store.setBackendRows(get,[{value:'GET'}]);
    const revision=store.backendWireRevision('method',root.id);
    store.observeBackendProducer('method',root,connection,{...source,method:'POST'});
    expect(store.backendWireRevision('method',root.id)).toBeGreaterThan(revision);
    let ready=false;
    const waiting=store.backendSource('method',root).acquire(new AbortController().signal).then(result=>{ready=true;return result;});
    store.setBackendRows(get,[{value:'late GET'}]);await Promise.resolve();expect(ready).toBe(false);
    const post=store.beginBackendRequest('method',root);
    store.setBackendRows(post,[{value:'POST'}]);
    const result=await waiting;expect(result.kind==='dataset'&&result.dataset.rows[0].values.value).toBe('POST');
  } finally {store.disposeDashboard('method');}
});


it('binds actual POST method/body while leaving identical POST wire identity stable', () => {
  const store=createTableExecutionStore({});const root=fixtureCard({id:'wire-method-root',widgetId:'quotes'});
  try {
    store.observeBackendProducer('wire-method',root,backend(),widget({id:'quotes',endpoint:'/quotes'}));
    const request=store.beginBackendRequest('wire-method',root),url='https://example.invalid/quotes';
    store.identifyBackendRequest(request,url,{},'results',{method:'GET',body:undefined});
    const get=store.backendWireRevision('wire-method',root.id);
    store.identifyBackendRequest(request,url,{},'results',{method:'POST',body:'{}'});
    const post=store.backendWireRevision('wire-method',root.id);expect(post).toBeGreaterThan(get);
    store.identifyBackendRequest(request,url,{},'results',{method:'POST',body:'{}'});
    expect(store.backendWireRevision('wire-method',root.id)).toBe(post);
  } finally {store.disposeDashboard('wire-method');}
});
