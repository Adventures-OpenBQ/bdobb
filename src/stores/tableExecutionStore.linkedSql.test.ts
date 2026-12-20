// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it, vi } from 'vitest';
import { createTableExecutionStore } from './tableExecutionStore';
import { holdings, prices, companies, sqlCard, valuationDefinition, allMatching } from '../lib/linkedSql/fixtures';
import { createTableProvider, type TableEngine } from '../lib/tableExecution/rust/providerFactory';
import { providerHandler } from '../test/tableProviderBoundary';
import type { ExecutionRequest } from '../lib/tableExecution/types';
import type { SqlExecutor } from '../lib/linkedSql/executor';
import type { DashboardCard } from '../lib/types';
import { LINKED_METRIC_ID, LOCAL_TABLE_ID } from '../lib/builtins';

class WorkerBoundary {
  onmessage: ((e: MessageEvent) => void) | null = null;
  handler;
  constructor(engine: TableEngine) { this.handler = providerHandler(engine, data => this.onmessage?.({ data } as MessageEvent)); }
  postMessage(data: ExecutionRequest) { void this.handler(data); }
  terminate() { }
}
const inputs = [holdings, prices, companies];
const roots = inputs.map(({ provenance: { sourceWidgetId: id } }) => ({
  ...sqlCard, id, widgetId: LOCAL_TABLE_ID, params: { file: id }, linkedSql: undefined,
}));
const dashboard = (cards: DashboardCard[]) => ({
  id: 'd', name: 'QA', tabs: [
    { id: 't', name: 'T', cards: roots }, { id: 'u', name: 'U', cards },
  ]
});
function setup(sqlExecutor: SqlExecutor | undefined, engine: TableEngine = "typescript", datasets = inputs) {
  return createTableExecutionStore({
    sqlExecutor,
    executor: id => createTableProvider(id, engine, { workerFactory: () => new WorkerBoundary(engine) as unknown as Worker }),
    source: card => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(datasets.find(i => i.provenance.sourceWidgetId === card.id)!) }) }),
  });
}

it.each(['rust', 'typescript'] as const)('settledDiamond %s', async engine => {
  const arms = ['armA', 'armB'].map(id => ({ ...sqlCard, id, linkedSql: undefined, linkedSource: { kind: 'widget' as const, sourceWidgetId: 'lots' } }));
  const join = { version: 1 as const, sources: arms.map(({ id }) => ({ alias: id, sourceWidgetId: id })), sql: 'SELECT a.symbol FROM armA a JOIN armB b USING(symbol)' };
  const count = { version: 1 as const, sources: [{ alias: 'items', sourceWidgetId: 'valuation' }], sql: 'SELECT count(*) AS n FROM items' };
  const left = { ...count, sources: [...count.sources, { alias: 'lots', sourceWidgetId: 'lots' }], sql: 'SELECT lots.* FROM lots LEFT JOIN items USING(symbol)' };
  const dash = dashboard([...arms, { ...sqlCard, linkedSql: join }, { ...sqlCard, id: 'n', linkedSql: count }, { ...sqlCard, id: 'l', linkedSql: left }]);
  let release: (() => void) | undefined, pause = false;
  const store = setup({
    async run({ definition, inputs }) {
      if (pause) await new Promise<void>(resolve => { release = resolve; });
      const data = structuredClone(holdings);
      if (definition.sql === join.sql) {
        data.rows = [];
        expect([...inputs.keys()]).toEqual(['armA', 'armB']);
      } else {
        const items = inputs.get('items')!.input;
        if (!items.columns.some(c => c.id === 'symbol')) throw Error('lost schema');
        if (definition.sql === count.sql) {
          data.rows = [{ id: 'n', values: { n: items.rows.length } }];
          data.columns = [{ id: 'n', label: 'n', dtype: 'number', sqlInteger: 'int64' }];
        } else data.rows = inputs.get('lots')!.input.rows;
      }
      data.completeness.acquiredRowCount = data.completeness.totalRowCount = data.rows.length;
      return data;
    }
  }, engine);
  store.acquireDashboard(dash);
  await store.settled('d');
  for (const [id, def] of [['valuation', join], ['n', count], ['l', left]] as const) {
    store.grantSql('d', id, def);
    store.ensureTable('d', id);
    await store.settled('d');
    expect(store.readView('d', id).active, store.readView('d', id).error).toBeDefined();
  }
  const publishedVectors: unknown[] = [];
  let previous = store.readView('d', 'valuation');
  store.subscribe(() => {
    const v = store.readView('d', 'valuation');
    if (previous === v) return;
    previous = v;
    if (v.status === 'empty') publishedVectors.push(v.sqlRevisions?.map(r => r.output));
  });
  store.updateDefinition('d', 'armB', { table: {}, search: 'A' }, allMatching);
  store.updateDefinition('d', 'lots', { table: {}, search: 'B' }, allMatching);
  expect(store.readView('d', 'n').stale).toBe(true);
  expect(store.readExecutor('d', 'n')).toBeUndefined();
  await store.settled('d');
  expect(publishedVectors).toEqual([[2, 3]]);
  const rows = async (id: string) => (await store.readExecutor('d', id)!.sqlSnapshot!(store.readView('d', id).active!, false, new AbortController().signal)).input.rows;
  expect(store.readView('d', 'n').ready?.inspection.inputColumns[0].sqlInteger).toBe('int64');
  const emptyCount = (await rows('n'))[0].values.n;
  const leftJoinAfterEmpty = await rows('l');
  expect(emptyCount).toBe(0);
  expect(leftJoinAfterEmpty).toHaveLength(3);
  pause = true;
  store.refresh('d', 'valuation');
  await vi.waitFor(() => expect(release).toBeDefined());
  store.refresh('d', 'profiles');
  await vi.waitFor(() => expect(store.readView('d', 'profiles').active?.output).toBe(2));
  store.disposeDashboard('d');
  store.acquireDashboard(dash);
  release!();
  await store.settled('d');
  const oldLifetimePublications = Number(!!store.readView('d', 'valuation').active);
  expect(oldLifetimePublications).toBe(0);
  store.disposeDashboard('d');
});

it('privately stages drafts on unbound cards and preserves live results on failure', async () => {
  const run = vi.fn<SqlExecutor['run']>(async job => {
    if (job.definition.sql === 'SELECT 2') throw Error('SQL_FAILED');
    return structuredClone(holdings);
  });
  const store = setup({ run });
  store.acquireDashboard(dashboard([{ ...sqlCard, linkedSql: undefined }]));
  await store.settled('d');
  store.grantSql('d', 'valuation', valuationDefinition);
  const preview = await store.prepareSql('d', 'valuation', valuationDefinition, true, new AbortController().signal);
  expect(store.readView('d', 'valuation').active).toBeUndefined();
  await store.applySql('d', 'valuation', valuationDefinition);
  expect(preview.isCurrent()).toBe(false);
  preview.dispose();
  const executor = store.readExecutor('d', 'valuation');
  expect(executor).toBeDefined();
  await expect(store.applySql('d', 'valuation', { ...valuationDefinition, sql: 'SELECT 2' })).rejects.toThrow('SQL_FAILED');
  expect(store.readExecutor('d', 'valuation')).toBe(executor);
  store.updateDefinition('d', 'valuation', { table: { pivot: { enabled: true, grouping: ['sector'], split: [] } }, search: '' }, allMatching);
  await store.settled('d');
  expect(store.readView('d', 'valuation').status).toBe('ready');
  expect(run).toHaveBeenCalledTimes(3);
  store.refresh('d', 'valuation');
  await store.settled('d');
  expect(store.readView('d', 'valuation').selection.kind).toBe('none');
  store.disposeDashboard('d');
});

it('blocks late previews, stale ordinary descendants and revoked imports until review', async () => {
  let release: (() => void) | undefined;
  const run = vi.fn<SqlExecutor['run']>(async job => {
    if (job.preview) await new Promise<void>(resolve => { release = resolve; });
    return structuredClone(holdings);
  });
  const store = setup({ run });
  const child = { ...sqlCard, id: 'child', linkedSql: undefined, linkedSource: { kind: 'widget' as const, sourceWidgetId: sqlCard.id } };
  const dash = dashboard([sqlCard, child]);
  store.acquireDashboard(dash);
  await store.settled('d');
  expect(run).not.toHaveBeenCalled();
  store.grantSql('d', 'valuation', valuationDefinition);
  store.ensureTable('d', 'valuation');
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  const late = store.prepareSql('d', 'valuation', valuationDefinition, true, new AbortController().signal);
  await vi.waitFor(() => expect(release).toBeDefined());
  await store.applySql('d', 'valuation', valuationDefinition);
  release!();
  await expect(late).rejects.toThrow();
  await store.settled('d');
  store.syncDashboard({ ...dash, tabs: dash.tabs.map(tab => ({ ...tab, cards: tab.cards.map(c => ({ ...c, title: 'Renamed' })) })) });
  await store.settled('d');
  expect(run).toHaveBeenCalledTimes(3);
  store.refresh('d', 'quotes');
  expect(store.readExecutor('d', 'child')).toBeUndefined();
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  store.revokeSql('d', 'valuation');
  expect(store.readView('d', 'child').active).toBeUndefined();
  store.disposeDashboard('d');
});

it('explains a never acquired off-tab arm without requesting provider data', async () => {
  const { useWidgetRegistryStore } = await import('./widgetRegistryStore');
  const previous = useWidgetRegistryStore.getState().widgets;
  useWidgetRegistryStore.setState({ widgets: [{ id: 'positions', backendId: 'b', type: 'table', name: 'Positions', endpoint: '', params: [] } as never] });
  const run = vi.fn<SqlExecutor['run']>();
  const store = createTableExecutionStore({ sqlExecutor: { run }, executor: id => createTableProvider(id, 'typescript', { workerFactory: () => new WorkerBoundary('typescript') as unknown as Worker }) });
  try {
    const backend = { ...roots[0], widgetId: 'positions', backendId: 'b' };
    const query = { ...valuationDefinition, sources: valuationDefinition.sources.slice(0, 1), sql: 'SELECT * FROM holdings' };
    store.acquireDashboard({
      id: 'd', name: 'QA', tabs: [
        { id: 'backend', name: 'Backend', cards: [backend] },
        { id: 'sql', name: 'SQL', cards: [{ ...sqlCard, linkedSql: query }] },
      ]
    });
    await vi.waitFor(() => expect(store.readView('d', 'valuation').error).toMatch(/holdings.*open/i), { timeout: 250 });
    expect(run).not.toHaveBeenCalled();
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: previous });
  }
});

it('rejects a changed live parent during durable Apply, then publishes only the repaired query', async () => {
  let live = dashboard([{ ...sqlCard, linkedSql: undefined }]);
  let interrupt = true;
  const store = createTableExecutionStore({
    liveDashboard: () => live,
    sqlExecutor: { async run() { return structuredClone(holdings); } },
    executor: id => createTableProvider(id, 'typescript', { workerFactory: () => new WorkerBoundary('typescript') as unknown as Worker }),
    source: card => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(inputs.find(i => i.provenance.sourceWidgetId === card.id)!) }) }),
    async reconcileSelection(_, id, definition, selection, guard) {
      expect(guard.linkedSql).toEqual(valuationDefinition);
      expect(store.readExecutor('d', id)).toBeUndefined();
      if (interrupt) {
        live = structuredClone(live);
        live.tabs[0].cards[1].tableSelection = allMatching;
      }
      if (!guard.isCurrent()) return false;
      guard.beforePublish();
      live.tabs[1].cards[0] = { ...live.tabs[1].cards[0], linkedSql: guard.linkedSql, table: definition.table, tableDefinition: definition, tableSelection: selection };
      store.syncDashboard(live);
      return true;
    },
  });
  store.acquireDashboard(live);
  await store.settled('d');
  await expect(store.applySql('d', 'valuation', valuationDefinition)).rejects.toThrow(/save refused/);
  expect(store.readView('d', 'valuation').active).toBeUndefined();
  interrupt = false;
  store.syncDashboard(live);
  await store.settled('d');
  await store.applySql('d', 'valuation', valuationDefinition);
  expect(store.readView('d', 'valuation').status).toBe('ready');
  live = structuredClone(live);
  live.tabs[0].cards[1].params.file = 'replacement';
  store.syncDashboard(live);
  await store.settled('d');
  expect(store.readView('d', 'valuation').active).toBeUndefined();
  store.disposeDashboard('d');
});

it('repairs missing aliases, preserves local sort identity and rejects incompatible fields', async () => {
  const run = vi.fn<SqlExecutor['run']>(async job => structuredClone(job.definition.sql === 'SELECT 2' ? companies : holdings));
  const store = setup({ run });
  const missing = { ...valuationDefinition, sources: [{ alias: 'holdings', missing: true as const }, ...valuationDefinition.sources.slice(1)] };
  store.acquireDashboard(dashboard([{ ...sqlCard, linkedSql: missing }]));
  await store.settled('d');
  expect(store.readView('d', 'valuation').error).toMatch(/holdings missing/);
  await store.applySql('d', 'valuation', valuationDefinition);
  const executor = store.readExecutor('d', 'valuation')!;
  const ids = async () => (await executor.sqlSnapshot!(store.readView('d', 'valuation').active!, false, new AbortController().signal)).input.rows.map(r => r.id);
  const before = await ids();
  store.updateDefinition('d', 'valuation', { table: { sorting: [{ id: 'quantity', desc: true }] }, search: '' }, allMatching);
  await store.settled('d');
  expect(await ids()).toEqual(before);
  expect(run).toHaveBeenCalledTimes(1);
  await expect(store.applySql('d', 'valuation', { ...valuationDefinition, sql: 'SELECT 2' })).rejects.toThrow(/quantity/);
  expect(store.readExecutor('d', 'valuation')).toBe(executor);
  expect(store.readView('d', 'valuation').selection).toEqual(allMatching);
  store.disposeDashboard('d');
});

it('keeps local tables ready for repair on cold reopen and reconnects after discovery', async () => {
  const { useWidgetRegistryStore } = await import('./widgetRegistryStore');
  const previous = useWidgetRegistryStore.getState().widgets;
  const backend = { ...roots[0], id:'remote', widgetId:'positions', backendId:'b' };
  const query = { ...valuationDefinition, sources:[{alias:'holdings',sourceWidgetId:'remote'}], sql:'SELECT * FROM holdings' };
  const dash = dashboard([backend, {...sqlCard,linkedSql:query},
    {...sqlCard,id:'copy',linkedSql:undefined,linkedSource:{kind:'widget',sourceWidgetId:'remote'}}]);
  const remote = { ...holdings, provenance:{...holdings.provenance,sourceWidgetId:'remote'} };
  const store = setup({async run(){return structuredClone(holdings);}}, 'typescript', [...inputs,remote]);
  try {
    useWidgetRegistryStore.setState({widgets:[]});
    store.acquireDashboard(structuredClone(dash));
    await store.settled('d');
    expect(store.readView('d','lots').status).toBe('ready');
    expect(store.readView('d','copy').status).toBe('unavailable');
    expect(store.readView('d','valuation').error).toMatch(/holdings.*unavailable/i);
    await store.applySql('d','valuation',valuationDefinition);
    expect(store.readView('d','valuation').status).toBe('ready');
    useWidgetRegistryStore.setState({widgets:[{id:'positions',backendId:'b',type:'table',name:'Positions',endpoint:'',params:[]} as never]});
    store.syncDashboard(dash);
    await store.settled('d');
    expect(store.readView('d','remote').status).toBe('ready');
    expect(store.readView('d','copy').status).toBe('ready');
    expect(store.readView('d','lots').status).toBe('ready');
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({widgets:previous});
  }
});

it.each(['foreign','cycle'])('unresolved provider does not excuse a %s edge', async kind => {
  const remote = { ...roots[0], id:'remote', widgetId:'undiscovered', backendId:'b' };
  const child = {...sqlCard,id:'child',linkedSql:undefined,linkedSource:{kind:'widget' as const,sourceWidgetId:sqlCard.id}};
  const sources = [{alias:'lots',sourceWidgetId:remote.id},{alias:'other',sourceWidgetId:kind === 'cycle' ? child.id : 'foreign'}];
  const store = setup({run:vi.fn()});
  try {
    store.acquireDashboard(dashboard([remote,child,{...sqlCard,linkedSql:{...valuationDefinition,sources}}]));
    await store.settled('d');
    expect(store.readView('d','lots').error).toMatch(kind === 'cycle' ? /cycle/i : /unknown source/i);
  } finally { store.disposeDashboard('d'); }
});

it('mirrors a direct metric at the SQL revision and clears it when review is revoked', async () => {
  const metric = { ...sqlCard, id: 'total', widgetId: LINKED_METRIC_ID, linkedSql: undefined,
    linkedSource: { kind: 'widget' as const, sourceWidgetId: sqlCard.id } };
  const store = setup({ async run() { return structuredClone(holdings); } });
  try {
    store.acquireDashboard(dashboard([sqlCard, metric]));
    await store.settled('d');
    store.grantSql('d', sqlCard.id, valuationDefinition);
    store.ensureTable('d', sqlCard.id);
    await store.settled('d');
    const revision = store.readView('d', sqlCard.id).active;
    expect(revision).toBeDefined();
    expect(store.readView('d', metric.id)).toMatchObject({ status: 'ready', sourceRevision: revision, active: revision });
    store.revokeSql('d', sqlCard.id);
    expect(store.readView('d', metric.id)).toMatchObject({ status: 'blocked', sourceRevision: undefined, active: undefined });
  } finally {
    store.disposeDashboard('d');
  }
});

it('serializes acquisition and stops pulling source batches on cancellation or overflow', async () => {
  const { collectSnapshot, snapshotBatches } = await import('../lib/linkedSql/transfer');
  const store = setup(undefined);
  const ids = ['draft1', 'draft2', 'draft3'];
  const release = store.acquireDashboard(dashboard(ids.map(id => ({ ...sqlCard, id, linkedSql: undefined }))));
  vi.stubGlobal('Worker', class {
    onmessage!: (event: {data:unknown}) => void;
    constructor() { queueMicrotask(() => this.onmessage({data:{ready:true}})); }
    terminate() {}
  });
  try {
    await store.settled('d');
    const source = store.readExecutor('d','lots')!;
    let pulls = 0, closed = 0;
    const text = 'x'.repeat(1024 * 1024);
    const snapshot = vi.spyOn(source,'sqlSnapshot').mockImplementation(async (revision, _, signal, charge) => {
      const first = snapshot.mock.calls.length === 1;
      async function* stream() {
        try {
          if (first) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
          signal.throwIfAborted();
          const data = { ...holdings, rows: Array.from({length:1025}, (_, i) => ({
            id:String(i), values:{...holdings.rows[0].values, symbol: i < 33 ? text : 'A'}
          })) };
          const flags = {filtered:new Uint8Array(1025), selected:new Uint8Array(1025)};
          for (const batch of snapshotBatches(data, flags, {revision,requestId:'test',completeness:data.completeness,diagnostics:[]}, 'tx')) {
            pulls++;
            yield batch;
          }
        } finally { closed++; }
      }
      return collectSnapshot(revision, stream(), undefined, signal, charge);
    });
    const stops = ids.map(() => new AbortController());
    const previews = ids.map((id,i) => {
      store.grantSql('d',id,valuationDefinition);
      return store.prepareSql('d',id,valuationDefinition,true,stops[i].signal).catch(e => e.message);
    });
    await vi.waitFor(() => expect(snapshot).toHaveBeenCalledTimes(1));
    stops[0].abort();
    expect(await Promise.all(previews)).toEqual(['SQL_CANCELLED','SQL_INPUT_BYTES','SQL_INPUT_BYTES']);
    expect(pulls).toBe(2);
    expect(closed).toBe(3);
  } finally { release(); vi.unstubAllGlobals(); }
});

it('coalesces simultaneous inputs per dashboard and per refresh', () => {
  const store = setup(undefined);
  const dash = dashboard([sqlCard]);
  store.syncDashboard(dash);
  store.syncDashboard({ ...dash, id: 'other' });
  const revision = (d = 'd') => store.readView(d, sqlCard.id).requested.output;
  const before = revision();
  const edited = dashboard([sqlCard]);
  edited.tabs[0].cards = roots.map(card => ({ ...card, tableSelection: { kind: 'explicit' as const, ids: ['r1'] } }));
  store.syncDashboard(edited);
  expect(revision()).toBe(before + 1);
  store.syncDashboard(edited);
  expect(revision()).toBe(before + 1);
  store.refreshDashboard('d');
  expect(revision()).toBe(before + 2);
  expect(revision('other')).toBe(before);
  store.disposeDashboard('d');
  store.disposeDashboard('other');
});

it('switches dependency edges only when the SQL draft is applied', async () => {
  const run = vi.fn<SqlExecutor['run']>(async () => structuredClone(holdings));
  const store = setup({ run });
  const query = (sourceWidgetId: string) => ({
    version: 1 as const, sources: [{ alias: 'items', sourceWidgetId }], sql: 'SELECT * FROM items',
  });
  store.acquireDashboard(dashboard([{ ...sqlCard, linkedSql: query('lots') }]));
  await store.settled('d');
  await store.applySql('d', 'valuation', query('lots'));
  const draft = query('quotes');
  store.grantSql('d', 'valuation', draft);
  const preview = await store.prepareSql('d', 'valuation', draft, true, new AbortController().signal);
  preview.dispose();
  const revision = () => store.readView('d', 'valuation').requested.output;
  const initial = revision();
  store.refresh('d', 'quotes');
  await store.settled('d');
  expect(revision()).toBe(initial);
  await store.applySql('d', 'valuation', draft);
  const published = revision();
  run.mockClear();
  store.refresh('d', 'lots');
  await store.settled('d');
  expect(revision()).toBe(published);
  expect(run).not.toHaveBeenCalled();
  store.refresh('d', 'quotes');
  await store.settled('d');
  expect(run).toHaveBeenCalledTimes(1);
  expect(store.readView('d', 'valuation').status).toBe('ready');
  store.disposeDashboard('d');
});
