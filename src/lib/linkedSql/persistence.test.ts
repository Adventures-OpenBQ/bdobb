// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it, beforeEach } from 'vitest';
import { useDashboardStore as store } from '../../stores/dashboardStore';
import { createTableExecutionStore } from '../../stores/tableExecutionStore';
import { createWorkerExecutor } from '../tableExecution/workerClient';
import { ProviderBoundary } from '../../test/tableProviderBoundary';
import { __reset } from '../../test/memfs';
import { BUILTIN_WIDGETS, LOCAL_TABLE_ID, LINKED_METRIC_ID, LINKED_CHART_ID } from '../builtins';
import { exportApp, exportCompatibleApp, importApps } from '../appsJson';
import { workspaceApp } from '../saveWorkspace';
import { loadDashboard, readStoredDashboard, storedDashboard } from '../dashboardsFile';
import { fromWorkspace, toWorkspace } from '../workspaceDashboards';
import type { Dashboard, DashboardCard } from '../types';
import { sqlCard, valuationDefinition as def, holdings, prices, companies } from './fixtures';
import { deriveAuthority, grant, requireAccess, revokeAll } from './trust';
import { decodeSql, encodeSql } from './persistence';

const inputs = [holdings, prices, companies];
const roots: DashboardCard[] = inputs.map(input => ({
  ...sqlCard, params: {}, id: input.provenance.sourceWidgetId, linkedSql: undefined, widgetId: LOCAL_TABLE_ID,
}));
const dashboard: Dashboard = { id: 'd', name: 'Portfolio', tabs: [
  { id: 'calc', name: 'Results', cards: [sqlCard] },
  { id: 'data', name: 'Data', cards: roots },
]};
const refs = new Map([['lots','a'],['quotes','b'],['profiles','c']]);
const newIds = new Map([['a','new1'],['b','new2'],['c','new3']]);
const remapped = { ...def, sources: [
  { alias: 'holdings', sourceWidgetId: 'new1' }, { alias: 'prices', sourceWidgetId: 'new2' },
  { alias: 'companies', sourceWidgetId: 'new3' },
]};
beforeEach(() => {
  __reset();
  store.setState({ dashboards: [structuredClone(dashboard)], activeId: 'd', activeTabId: 'calc', pendingCardRemoval: null });
});

function authorityFor(copy: Dashboard) {
  const card = copy.tabs[0].cards[0];
  return deriveAuthority(copy.id, card.id, card.linkedSql!, false, copy.tabs[1].cards,
    c => ({ complete: true, columns: inputs[copy.tabs[1].cards.indexOf(c)].columns, canRead: () => true }));
}

function verifyCopy(copy: Dashboard) {
  const card = copy.tabs[0].cards[0];
  expect(card.id).not.toBe(sqlCard.id);
  expect(card.linkedSql).toEqual({ ...def, sources: ['holdings','prices','companies'].map((alias,i) =>
    ({ alias, sourceWidgetId: copy.tabs[1].cards[i].id })) });
  expect(copy.tabs[1].cards.map(c => c.id)).not.toEqual(roots.map(c => c.id));
  const reopenedImport = authorityFor(copy);
  expect(reopenedImport.canReadAll).toBe(true);
  expect(()=>requireAccess(reopenedImport)).toThrow(/review required/i);
}

it('portableReferences', async () => {
  expect(decodeSql(encodeSql(def,refs),newIds)).toEqual(remapped);
  verifyCopy(fromWorkspace(toWorkspace(dashboard,'dashboard'),'dashboard',BUILTIN_WIDGETS));
  await store.getState().removeCard('quotes');
  const reopened = (await loadDashboard('d'))!;
  const localAfterDelete = reopened.tabs[0].cards[0].linkedSql!;
  expect(localAfterDelete.sources[1]).toEqual({alias:'prices',missing:true});
  expect(()=>encodeSql(localAfterDelete,refs)).toThrow();
  expect(exportCompatibleApp(reopened).ok).toBe(false);
  expect(()=>toWorkspace(reopened,'app')).toThrow();
});

it('round trips apps, refuses lossy strict projection and rejects malformed imports', () => {
  expect(workspaceApp(dashboard,'strict')).toMatchObject({ ok:false, issue:{message:expect.stringMatching(/BDOBB Workspace/)} });
  expect(()=>exportApp(dashboard)).toThrow();
  const result = exportCompatibleApp(dashboard);
  if (!result.ok) throw Error(result.issue.message);
  verifyCopy(importApps([result.value],BUILTIN_WIDGETS).dashboards[0]);
  const app = JSON.parse(JSON.stringify(result.value));
  const sql = app.extensions.bdobb.cards[0].extras.linkedSql;
  expect(sql.sources[1]).toEqual({alias:'prices',sourceRef:'c2'});
  for (const binding of [{missing:true},{sourceRef:'c0'},{sourceRef:'foreign'},{sourceRef:2},{sourceRef:'c2',trust:true}]) {
    sql.sources[1] = {alias:'prices',...binding};
    expect(()=>importApps([app],BUILTIN_WIDGETS)).toThrow();
  }
});

it('rejects unknown versions and cycles through ordinary links, and keeps legacy files', () => {
  const app = JSON.parse(JSON.stringify(toWorkspace(dashboard,'app')));
  const sql = app.widgets[0].extensions.bdobbTable.state.linkedSql;
  sql.version = 2;
  expect(()=>fromWorkspace(app,'app',BUILTIN_WIDGETS)).toThrow();
  sql.version = 1;
  app.widgets[2].extensions = {bdobbTable:{schemaVersion:1,state:{sourceRef:'valuation'}}};
  expect(()=>fromWorkspace(app,'app',BUILTIN_WIDGETS)).toThrow();
  const bad = structuredClone(dashboard);
  bad.tabs[1].cards[1].widgetId = LINKED_CHART_ID;
  expect(exportCompatibleApp(bad).ok).toBe(false);
  expect(readStoredDashboard({id:'legacy',name:'Legacy',cards:roots})?.tabs[0].cards).toEqual(roots);
  const saved = storedDashboard(dashboard);
  expect(saved.tabs[0].cards[0].linkedSql).toEqual(def);
  Object.assign(saved.tabs[0].cards[0].linkedSql!,{version:2});
  expect(readStoredDashboard(saved)).toBeNull();
});

it('drops runtime data, keeps same-dashboard bindings, remaps whole copies and blocks foreign copies', async () => {
  const runtime = structuredClone(dashboard);
  Object.assign(runtime.tabs[0].cards[0],{rows:['private'],trust:true,preview:'private'});
  expect(JSON.stringify(storedDashboard(runtime))).not.toMatch(/private|trust/);
  const id = await store.getState().duplicateDashboard('d');
  const copy = store.getState().dashboards.find(d=>d.id===id)!;
  verifyCopy(copy);
  expect(await store.getState().copyCardTo('valuation',copy.id,copy.tabs[0].id)).toBeNull();
  const fresh = await store.getState().duplicateCard('valuation');
  expect(fresh).not.toBe('valuation');
  expect(store.getState().dashboards[0].tabs[0].cards.find(c=>c.id===fresh)?.linkedSql).toEqual(def);
  await store.getState().removeTab('data');
  const cards = (await loadDashboard('d'))!.tabs[0].cards;
  for (const card of cards) expect(card.linkedSql?.sources).toEqual(['holdings','prices','companies'].map(alias=>({alias,missing:true})));
});

it('keeps a single applied definition after Workspace import and removes stale bindings on deletion', async () => {
  const native = toWorkspace(dashboard, 'app');
  const copy = fromWorkspace(native, 'app', BUILTIN_WIDGETS);
  expect(toWorkspace(copy,'app')).toEqual(native);
  store.setState({ dashboards: [copy], activeId: copy.id, activeTabId: copy.tabs[0].id });
  await store.getState().removeCard(copy.tabs[1].cards[1].id);
  const reopened = (await loadDashboard(copy.id))!;
  expect(reopened.tabs[0].cards[0].linkedSql?.sources[1]).toEqual({ alias:'prices', missing:true });
  expect(JSON.stringify(reopened)).not.toContain('"sourceRef":"quotes"');
});

it('blocks portable marker and definition smuggling and mixed acquisition', () => {
  const mixed = structuredClone(dashboard);
  Object.assign(mixed.tabs[0].cards[0], { queryBinding:{kind:'execution',executionId:'qa'} });
  expect(exportCompatibleApp(mixed).ok).toBe(false);
  const encoded = encodeSql(def,refs) as object;
  for (const extra of [{version:2}, {trust:true}, {sources:[{alias:'prices',missing:true}]},
    {sources:[{alias:'prices',sourceWidgetId:'a'}]}]) {
    expect(()=>decodeSql({...encoded,...extra},newIds)).toThrow();
  }
  const app = JSON.parse(JSON.stringify(toWorkspace(dashboard,'app')));
  app.widgets[2].id = app.widgets[1].id;
  expect(()=>fromWorkspace(app,'app',BUILTIN_WIDGETS)).toThrow();
});

it('keeps a repaired definition detached from subsequent draft edits', async () => {
  await store.getState().removeCard('quotes');
  await store.getState().undoCardRemoval();
  const applied = () => store.getState().dashboards[0].tabs[0].cards[0].linkedSql;
  expect(applied()?.sources[1]).toEqual({ alias:'prices', missing:true });
  const draft = structuredClone(def);
  expect(await store.getState().commitTableDefinition('d','valuation',{ table:{}, search:'' },{ kind:'none' },{
    linkedSql:draft, expected:{}, isCurrent:()=>true, beforePublish:()=>{},
  })).toBe(true);
  draft.sql = 'SELECT 42';
  expect(applied()).toEqual(def);
  expect((await loadDashboard('d'))?.tabs[0].cards[0].linkedSql).toEqual(def);
});

it('preserves the local asset boundary in both portable formats', () => {
  const local = structuredClone(dashboard);
  local.tabs[1].cards[0].params.file = 'qa-local-asset';
  expect(exportCompatibleApp(local)).toMatchObject({ok:false,issue:{code:'MISSING_LOCAL_ASSET'}});
  const wire = toWorkspace(local,'dashboard');
  expect(JSON.stringify(wire)).not.toContain('qa-local-asset');
  verifyCopy(fromWorkspace(wire,'dashboard',BUILTIN_WIDGETS));
});

it.each(['table', 'ssrm_table'])('preserves unrelated %s links and isolates SQL trust on both imports', type => {
  const widget = { ...BUILTIN_WIDGETS[0], backendId:'qa', id:'qa-table', type, provider:'managed-native', protocolVersion:1 };
  const registry = [...BUILTIN_WIDGETS, widget];
  const original = structuredClone(dashboard);
  original.tabs.push({ id:'ordinary', name:'Ordinary', cards:[
    { ...roots[0], id:'parent', widgetId:widget.id, backendId:widget.backendId },
    { ...sqlCard, id:'child', linkedSql:undefined, linkedSource:{kind:'widget',sourceWidgetId:'parent'} },
  ] });
  const trusted = authorityFor(original);
  grant(trusted);
  const generation = requireAccess(trusted);
  try {
    const app = exportCompatibleApp(original);
    if (!app.ok) throw Error(app.issue.message);
    const verify = (copy: Dashboard) => {
      const [parent,child] = copy.tabs[2].cards;
      expect(parent.backendId).toBe('qa');
      expect(child.linkedSource).toEqual({kind:'widget', sourceWidgetId:parent.id});
      verifyCopy(copy);
      expect(requireAccess(authorityFor(original))).toBe(generation);
    };
    verify(importApps([app.value],registry).dashboards[0]);
    verify(fromWorkspace(toWorkspace(original,'dashboard'),'dashboard',registry));
  } finally { revokeAll(); }
});

it('refuses chart presentation as a parent before discovery', () => {
  const bad = structuredClone(dashboard);
  bad.tabs[1].cards[0].view = 'chart';
  expect(exportCompatibleApp(bad).ok).toBe(false);
});

const managedWidget = { ...BUILTIN_WIDGETS[0], backendId:'qa', id:'qa-managed', type:'ssrm_table', provider:'managed-native', protocolVersion:1 };
const managedRegistry = [...BUILTIN_WIDGETS, managedWidget];

function managedChartWire() {
  const original = structuredClone(dashboard);
  original.tabs.push({ id:'ordinary', name:'Ordinary', cards:[
    { ...roots[0], id:'parent', widgetId:managedWidget.id, backendId:managedWidget.backendId },
    { ...sqlCard, id:'child', linkedSql:undefined, linkedSource:{kind:'widget',sourceWidgetId:'parent'} },
  ] });
  const wire = JSON.parse(JSON.stringify(toWorkspace(original,'app')));
  wire.widgets[4].storage.chartView = {enabled:true,chartType:'line'};
  return wire;
}

it('rejects a managed chart bound directly to SQL even when an ordinary link also references it', () => {
  const wire = managedChartWire();
  wire.widgets[0].extensions.bdobbTable.state.linkedSql.sources[1].sourceRef = 'parent';
  expect(()=>fromWorkspace(wire,'app',managedRegistry)).toThrow();
});

it('saves and re-exports an ordinary managed chart link without a registry', () => {
  const imported = fromWorkspace(managedChartWire(),'app',managedRegistry);
  const saved = readStoredDashboard(storedDashboard(imported))!;
  const app = exportCompatibleApp(saved);
  if (!app.ok) throw Error(app.issue.message);
  for (const copy of [importApps([app.value],managedRegistry).dashboards[0],
    fromWorkspace(toWorkspace(saved,'app'),'app',managedRegistry)]) {
    const [parent,child] = copy.tabs[2].cards;
    expect(parent.view).toBe('chart');
    expect(child.linkedSource?.sourceWidgetId).toBe(parent.id);
    verifyCopy(copy);
  }
});

it('supports SQL scalar and V9 native KPI links through both portable formats', async () => {
  const addMetric = (sourceWidgetId: string) => store.getState().addLinkedCard({
    dashboardId: 'd', tabId: 'calc', presentation: 'metric', sourceWidgetId,
  });
  const ordinary = await addMetric('lots');
  expect(ordinary).toBeTruthy(); // V9 already admits an unconfigured native KPI question.
  await store.getState().removeCard(ordinary!);
  const metric = await addMetric('valuation');
  expect(metric).toBeTruthy();
  expect(await store.getState().replaceLinkedSource(metric!, 'lots')).toBe(true);
  expect(await store.getState().replaceLinkedSource(metric!, 'valuation')).toBe(true);
  const saved = (await loadDashboard('d'))!;
  const app = exportCompatibleApp(saved);
  if (!app.ok) throw Error(app.issue.message);
  for (const copy of [importApps([app.value], BUILTIN_WIDGETS).dashboards[0],
    fromWorkspace(toWorkspace(saved, 'app'), 'app', BUILTIN_WIDGETS)]) {
    const [sql, child] = copy.tabs[0].cards;
    expect(child.widgetId).toBe(LINKED_METRIC_ID);
    expect(child.linkedSource?.sourceWidgetId).toBe(sql.id);
    child.linkedSource!.sourceWidgetId = copy.tabs[1].cards[0].id;
    expect(exportCompatibleApp(copy).ok).toBe(true); // A V9 native KPI may bind an ordinary acquired table.
  }
  const foreign = JSON.parse(JSON.stringify(app.value));
  foreign.extensions.bdobb.cards[1].extras.sourceRef = 'missing';
  expect(() => importApps([foreign], BUILTIN_WIDGETS)).toThrow();
  const wire = JSON.parse(JSON.stringify(toWorkspace(saved, 'app')));
  wire.widgets[1].extensions.bdobbTable.state.sourceRef = 'missing';
  expect(() => fromWorkspace(wire, 'app', BUILTIN_WIDGETS)).toThrow();

  await store.getState().removeCard('valuation');
  const orphaned = (await loadDashboard('d'))!;
  expect(orphaned.tabs[0].cards[0].linkedSource?.sourceWidgetId).toBe('valuation');
  expect(storedDashboard(orphaned).tabs[0].cards[0].linkedSource).toEqual({ kind: 'widget', sourceWidgetId: 'valuation' });
  expect(exportCompatibleApp(orphaned).ok).toBe(false);
  expect(workspaceApp(orphaned, "strict").ok).toBe(false);
  expect(() => toWorkspace(orphaned, 'app')).toThrow();

  let quantity = 7;
  const runtime = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new ProviderBoundary('table.worker') as unknown as Worker),
    source: card => ({ acquire: async () => {
      const dataset = structuredClone(inputs.find(i => i.provenance.sourceWidgetId === card.id)!);
      if (card.id === 'lots') dataset.rows[0].values.quantity = quantity;
      return { kind: 'dataset', dataset };
    } }),
  });
  const release = runtime.acquireDashboard(orphaned);
  try {
    const firstQuantity = async () => {
      await runtime.settled('d');
      expect(runtime.readView('d', metric!).status).toBe('unavailable');
      const view = runtime.readView('d', 'lots');
      expect(view.status, view.error).toBe('ready');
      const result = await runtime.readExecutor('d', 'lots')!.rows(
        view.active!, { groupPath: [], offset: 0, limit: 1 }, new AbortController().signal);
      return result.rows[0].values.quantity;
    };
    expect(await firstQuantity()).toBe(7);
    quantity = 11;
    runtime.refresh('d', 'lots');
    expect(await firstQuantity()).toBe(11);

    // A missing local edge cannot excuse another unknown reference to the same ID.
    orphaned.tabs[0].cards.push({ ...sqlCard, id: 'foreign-child', linkedSql: undefined,
      linkedSource: { kind: 'widget', sourceWidgetId: 'valuation' } });
    runtime.syncDashboard(orphaned);
    expect(runtime.readView('d', 'foreign-child')).toMatchObject({
      status: 'blocked', error: expect.stringContaining('Unknown source valuation'),
    });
  } finally { release(); }
});
