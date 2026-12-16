// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { exportCompatibleApp, importApps } from './appsJson';
import { card } from '../test/fixtures';
import { migratePivot } from './tableModel/migration';
import type { Dashboard } from './types';
import type { LinkedChartSettings } from './widgetData/types';
it('v4 portable exports retain analytical definitions, links and fiscal/dock/calendar choices with fresh card identities', () => {
  const analytical = migratePivot({ enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } });
  const producer = card({ id: 'private-source', widgetId: 'prices', tableDefinition: { table: {}, search: '', analytical }, tableSelection: { kind: 'allMatching', excludedIds: [] }, fiscalYearEnd: 9, hideTitleParams: true, compactRows: true, paramsOpen: true, calendar: { mode: 'paged', cursor: '2026-10-06' } });
  const linked = card({ id: 'private-child', widgetId: 'linked_table', linkedSource: { kind: 'widget', sourceWidgetId: producer.id } });
  const dashboard: Dashboard = { id: 'private-dashboard', name: 'Portable', tabs: [{ id: 't', name: 'Main', cards: [producer, linked] }] };
  const result = exportCompatibleApp(dashboard);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.issue.message);
  const text = JSON.stringify(result.value);
  expect(text).not.toContain('private-source');
  expect(text).not.toContain('private-child');
  const reopened = importApps(JSON.parse(`[${text}]`), []).dashboards[0];
  const [source, child] = reopened.tabs[0].cards;
  expect(source.id).not.toBe(producer.id);
  expect(source).toMatchObject({ tableDefinition: producer.tableDefinition, tableSelection: producer.tableSelection, fiscalYearEnd: 9, hideTitleParams: true, compactRows: true, paramsOpen: true, calendar: producer.calendar });
  expect(child.linkedSource?.sourceWidgetId).toBe(source.id);
  expect(child.compactRows).toBeUndefined();
  const invalid = JSON.parse(text);
  invalid.extensions.bdobb.cards[0].extras.compactRows = 'yes';
  expect(() => importApps([invalid], [])).toThrow(/compactRows/);
});
it('the v4 import boundary refuses unknown profiles before producing a write plan', () => {
  expect(() => importApps([{ name: 'Bad', tabs: { t: { name: 'Main', layout: [] } }, extensions: { bdobb: { schemaVersion: 1, profile: 'v999' } } }], [])).toThrow(/UNSUPPORTED_EXTENSION/);
});

it('v4 rejects missing/duplicate portable identities and unknown card state', () => {
  const dashboard: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] };
  const exported = exportCompatibleApp(dashboard);
  if (!exported.ok) throw new Error(exported.issue.message);
  const bad = JSON.parse(JSON.stringify(exported.value));
  bad.extensions.bdobb.cards.push(bad.extensions.bdobb.cards[0]);
  expect(() => importApps([bad], [])).toThrow(/duplicate card reference/i);
  const unknown = JSON.parse(JSON.stringify(exported.value));
  unknown.extensions.bdobb.cards[0].extras.futureSecret = 'no';
  expect(() => importApps([unknown], [])).toThrow(/Unknown v4/);
});
it('v4 refuses a foreign linked source rather than export an unrepairable relationship', () => {
  const d: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ linkedSource: { kind: 'widget', sourceWidgetId: 'foreign' } })] }] };
  const result = exportCompatibleApp(d);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.issue.message).toMatch(/outside this dashboard/);
});
it('reference pivot-v1 layout overlays import as the in-thread pivot their backend table runs (D-007)', () => {
  // User-approved assertion change 2026-10-08 (D-007): this asserted a worker
  // tableDefinition.analytical, which a backend table never executes.
  const imported = importApps([{ name: 'Reference', tabs: { t: { name: 'T', layout: [{ i: 'prices', x: 0, y: 0, w: 10, h: 8, extensions: { bdobb: { version: 1, profile: 'pivot-v1', pivot: { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } } } } }] } } }], []).dashboards[0];
  expect(imported.tabs[0].cards[0].table?.pivot).toEqual({ enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } });
  expect(imported.tabs[0].cards[0].tableDefinition?.analytical).toBeUndefined();
});

it('v4 accepts omitted optional chart fields and refuses malformed chart/calendar settings', () => {
  const d: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ linkedChart: { type: 'line', display: 'grouped', category: undefined, measures: ['revenue'] }, paramsOpen: true })] }] };
  const exported = exportCompatibleApp(d);
  expect(exported.ok).toBe(true);
  if (!exported.ok) throw new Error(exported.issue.message);
  for (const invalid of [{ linkedChart: { type: 'line', display: 'grouped', measures: [], pageField: 1 } }, { linkedChart: { type: 'heatmap', display: 'grouped', measures: [], heatmapPercent: 1 } }, { linkedChart: { type: 'surface', display: 'grouped', measures: [], height: 4 } }, { linkedChart: { type: 'surface', display: 'grouped', measures: [], spaceRowsBy: 1 } }, { linkedChart: { type: 'surface', display: 'grouped', measures: [], spaceColumnsBy: false } }, { linkedChart: { type: 'unknown', display: 'grouped', measures: [] } }, { linkedChart: { type: 'column', display: 'percentage', measures: [] } }, { linkedChart: { type: 'column', display: 'grouped', measures: [], seriesFrom: 'diagonal' } }, { linkedChart: { type: 'bullet', display: 'grouped', measures: [], period: 3 } }, { linkedChart: { type: 'gauge', display: 'grouped', measures: [] } }, { calendar: { businessDays: [0, 8] } }, { calendar: { cursor: 'not-a-date' } }, { calendar: { mode: 'future' } }, { calendar: { future: true } }]) {
    const bad = structuredClone(exported.value);
    Object.assign((bad.extensions!.bdobb as { cards: Array<{ extras: object }> }).cards[0].extras, invalid);
    expect(() => importApps([bad], [])).toThrow(/Invalid|Unknown/);
  }
  const bad = structuredClone(exported.value);
  Object.assign((bad.extensions!.bdobb as { cards: Array<{ extras: object }> }).cards[0].extras, { linkedChart: { type: 'surface', display: 'grouped', measures: [], spaceRowsBy: 3 } });
  expect(() => importApps([bad], [])).toThrow(/Invalid linked chart(?: settings)?\./);
});
it('v4 round-trips every new linked chart value, in any combination', () => {
  const cases: LinkedChartSettings[] = [
    { type: 'heatmap', display: 'grouped', category: 'sector', pageField: 'year', measures: ['jan','feb'], heatmapPercent: true },
    { type: 'pie', display: 'grouped', category: 'region', measures: ['revenue'] },
    { type: 'column', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' },
    { type: 'pie', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' }, // leftover combination still imports
    { type: 'waterfall', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' }, // any valid display/seriesFrom imports
    { type: 'line', display: 'percent', measures: ['revenue'], seriesFrom: 'columns' },
    { type: 'surface', display: 'grouped', measures: [], height: 'iv', spaceRowsBy: 'lm', spaceColumnsBy: 'rt' },
  ];
  for (const linkedChart of cases) {
    const exported = exportCompatibleApp({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ linkedChart, paramsOpen: true })] }] });
    if (!exported.ok) throw new Error(exported.issue.message);
    expect(importApps([JSON.parse(JSON.stringify(exported.value))], []).dashboards[0].tabs[0].cards[0].linkedChart).toEqual(linkedChart);
  }
});
it('v4 round-trips every new linked chart value, in any combination', () => {
  const cases: LinkedChartSettings[] = [
    { type: 'pie', display: 'grouped', category: 'region', measures: ['revenue'] },
    { type: 'column', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' },
    { type: 'pie', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' }, // leftover combination still imports
    { type: 'line', display: 'percent', measures: ['revenue'], seriesFrom: 'columns' },
  ];
  for (const linkedChart of cases) {
    const exported = exportCompatibleApp({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ linkedChart, paramsOpen: true })] }] });
    if (!exported.ok) throw new Error(exported.issue.message);
    expect(importApps([JSON.parse(JSON.stringify(exported.value))], []).dashboards[0].tabs[0].cards[0].linkedChart).toEqual(linkedChart);
  }
});
it('v4 round-trips every new linked chart value, in any combination', () => {
  const cases: LinkedChartSettings[] = [
    { type: 'pie', display: 'grouped', category: 'region', measures: ['revenue'] },
    { type: 'column', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' },
    { type: 'pie', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' }, // leftover combination still imports
    { type: 'waterfall', display: 'percent', category: 'region', measures: ['revenue'], seriesFrom: 'rows' }, // any valid display/seriesFrom imports
    { type: 'line', display: 'percent', measures: ['revenue'], seriesFrom: 'columns' },
    { type: 'bullet', display: 'grouped', category: 'fiscal_period', measures: ['eps_actual'], period: 'FQ3 2026' },
  ];
  for (const linkedChart of cases) {
    const exported = exportCompatibleApp({ id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ linkedChart, paramsOpen: true })] }] });
    if (!exported.ok) throw new Error(exported.issue.message);
    expect(importApps([JSON.parse(JSON.stringify(exported.value))], []).dashboards[0].tabs[0].cards[0].linkedChart).toEqual(linkedChart);
  }
});
it('links across tabs with repeated widget ids retain their exact portable source', () => {
  const a = card({ id: 'a', widgetId: 'prices', paramsOpen: true });
  const b = card({ id: 'b', widgetId: 'prices' });
  const child = card({ id: 'child', widgetId: 'linked_table', linkedSource: { kind: 'widget', sourceWidgetId: b.id } });
  const d: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 'one', name: 'One', cards: [a] }, { id: 'two', name: 'Two', cards: [b, child] }] };
  const exported = exportCompatibleApp(d);
  if (!exported.ok) throw new Error(exported.issue.message);
  const reopened = importApps([exported.value], []).dashboards[0];
  expect(reopened.tabs[1].cards[1].linkedSource?.sourceWidgetId).toBe(reopened.tabs[1].cards[0].id);
  expect(reopened.tabs[1].cards[1].linkedSource?.sourceWidgetId).not.toBe(reopened.tabs[0].cards[0].id);
});

it('v4 refuses a future analytical schema before import allocation', () => {
  const d: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ tableDefinition: { table: {}, search: '', analytical: migratePivot({ enabled: true, grouping: [], split: [] }) } })] }] };
  const exported = exportCompatibleApp(d);
  if (!exported.ok) throw new Error(exported.issue.message);
  const bad = JSON.parse(JSON.stringify(exported.value));
  bad.extensions.bdobb.cards[0].extras.tableDefinition.analytical.schemaVersion = 44;
  expect(() => importApps([bad], [])).toThrow(/Unsupported analytical schema/);
});

it('V4-004: a linked table whose source is a backend card survives compatible export and re-import with the identity remapped', async () => {
  const { createTableExecutionStore } = await import('../stores/tableExecutionStore');
  const backend = card({ id: 'backend-root', widgetId: 'income', backendId: 'b1' });
  const linked = card({ id: 'linked-child', widgetId: 'linked_table', linkedSource: { kind: 'widget', sourceWidgetId: backend.id } });
  const result = exportCompatibleApp({ id: 'd', name: 'V4-004', tabs: [{ id: 't', name: 'Main', cards: [backend, linked] }] });
  if (!result.ok) throw new Error(result.issue.message);
  expect(result.value.extensions?.bdobb.profile).toBe('v4');
  expect(JSON.stringify(result.value)).not.toContain('backend-root');
  const reopened = importApps(JSON.parse(JSON.stringify([result.value])), []).dashboards[0];
  const [source, child] = reopened.tabs[0].cards;
  expect(source.widgetId).toBe('income');
  expect(source.id).not.toBe(backend.id);
  expect(child.linkedSource).toEqual({ kind: 'widget', sourceWidgetId: source.id });
  // The imported backend is present but has not been discovered yet.
  const store = createTableExecutionStore({ executor: () => { throw Error(); }, source: () => undefined });
  store.syncDashboard(reopened);
  store.ensureTable(reopened.id, child.id);
  expect(store.readView(reopened.id, child.id)).toMatchObject({
    status: 'unavailable', error: `Source ${source.id} unavailable; choose a source`,
  });

  // Reusing the old dashboard's identity instead would be a foreign edge.
  const foreign = structuredClone(reopened);
  foreign.tabs[0].cards[1].linkedSource = { kind: 'widget', sourceWidgetId: backend.id };
  store.syncDashboard(foreign);
  store.ensureTable(foreign.id, child.id);
  expect(store.readView(foreign.id, child.id)).toMatchObject({
    status: 'blocked', error: `Unknown source ${backend.id}; choose a source in this dashboard`,
  });
});
it('managed source references and linked definitions round trip without transient provider state',()=>{
 const source=card({id:'managed-root',widgetId:'managed',managedSource:{sourceId:'durable-source',version:1,kind:'upload'},tableDefinition:{table:{},search:'saved'},tableSelection:{kind:'allMatching',excludedIds:['r204']}});
 const child=card({id:'child',widgetId:'linked_table',linkedSource:{kind:'widget',sourceWidgetId:source.id}});
 const exported=exportCompatibleApp({id:'d',name:'D',tabs:[{id:'t',name:'T',cards:[source,child]}]});
 expect(exported.ok).toBe(true);if(!exported.ok)throw new Error(exported.issue.message);
 const [a,b]=importApps([exported.value],[]).dashboards[0].tabs[0].cards;
 expect(a.managedSource).toEqual(source.managedSource);expect(a.tableDefinition).toEqual(source.tableDefinition);expect(b.linkedSource?.sourceWidgetId).toBe(a.id);
 const malformed=structuredClone(exported.value);
 Object.assign((malformed.extensions!.bdobb as {cards:Array<{extras:Record<string,unknown>}>}).cards[0].extras,{managedSource:{...source.managedSource,sessionId:'transient',token:'secret'}});
 expect(()=>importApps([malformed],[])).toThrow(/Unknown|source/);
});
it('a Workspace-synced card with a v4 field still exports in the BDOBB format', () => {
  // Cards pulled from a Workspace server carry extensions.workspace; docking Parameters open sets paramsOpen.
  const extensions = { workspace: { widget: { id: 'x' }, layout: {}, params: { symbol: 'AAPL' } } };
  for (const extra of [{ paramsOpen: true }, { fiscalYearEnd: 9 }]) {
    const dashboard: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ id: 'c1', extensions, ...extra })] }] };
    expect(exportCompatibleApp(dashboard)).toMatchObject({ ok: true });
  }
});

const correlationSettings: LinkedChartSettings = {
  type: 'correlation', display: 'grouped', measures: [],
  recipe: {
    version: 1, kind: 'correlation', fields: { date: 'date', price: 'adjusted_close', symbol: 'ticker' },
    symbols: ['AMD', 'AVGO'], lookback: 252, minOverlap: 60,
  },
};

it('recipe_options_round_trip preserves correlation settings and the remapped source', () => {
  const producer = card({ id: 'prices-source', widgetId: 'prices' });
  const linked = card({ id: 'chart', widgetId: 'linked_chart', linkedSource: { kind: 'widget', sourceWidgetId: producer.id }, linkedChart: correlationSettings });
  const exported = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [producer, linked] }] });
  if (!exported.ok) throw new Error(exported.issue.message);
  const [source, chart] = importApps(JSON.parse(JSON.stringify([exported.value])), []).dashboards[0].tabs[0].cards;
  expect(chart.linkedSource).toEqual({ kind: 'widget', sourceWidgetId: source.id });
  expect(chart.linkedChart).toEqual(correlationSettings);
});

it.each([
  [{ version: 2 }, /version 1/i],
  [{ kind: 'drawdown' }, /kind.*match/i],
  [{ lookback: 10.5 }, /lookback.*integer/i],
  [{ minOverlap: 253 }, /minOverlap.*lookback/i],
  [{ fields: { date: 'date', price: '' } }, /price.*binding/i],
  [{ plotly: { data: [] } }, /unsupported.*option/i],
  [{ calculate: () => 0 }, /finite acyclic JSON/i],
])('v4 import refuses malformed recipe options %j', (update, message) => {
  const exported = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!exported.ok) throw new Error(exported.issue.message);
  const { cards } = exported.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  Object.assign(cards[0].extras, { linkedChart: { ...correlationSettings, recipe: { ...correlationSettings.recipe, ...update } } });
  expect(() => importApps([exported.value], [])).toThrow(message);
});

it.each([
  [{ ...correlationSettings, recipe: undefined }, /version 1.*recipe options/i],
  [{ ...correlationSettings, type: 'line' }, /recipe options.*type/i],
])('v4 import refuses incompatible recipe and chart type pairings', (linkedChart, message) => {
  const exported = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!exported.ok) throw new Error(exported.issue.message);
  const { cards } = exported.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  Object.assign(cards[0].extras, { linkedChart });
  expect(() => importApps([exported.value], [])).toThrow(message);
});

it('v4 import refuses options declared as accessors without invoking them', () => {
  const exported = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!exported.ok) throw new Error(exported.issue.message);
  const { cards } = exported.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  const recipe = { ...correlationSettings.recipe, get lookback(): number { throw new Error('Option accessor ran'); } };
  Object.assign(cards[0].extras, { linkedChart: { ...correlationSettings, recipe } });
  expect(() => importApps([exported.value], [])).toThrow(/lookback.*expected JSON data/i);
});

it('round-trips a binding-only recipe with omitted legacy measures', () => {
  const template = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!template.ok) throw new Error(template.issue.message);
  const { cards } = template.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  const { measures: _, ...bindingOnly } = correlationSettings;
  Object.assign(cards[0].extras, { linkedChart: bindingOnly });
  const imported = importApps([template.value], []).dashboards[0];
  expect(imported.tabs[0].cards[0].linkedChart).toEqual(correlationSettings);
  expect(Object.hasOwn(bindingOnly, 'measures')).toBe(false);

  const exported = exportCompatibleApp(imported);
  if (!exported.ok) throw new Error(exported.issue.message);
  const reopened = importApps(JSON.parse(JSON.stringify([exported.value])), []).dashboards[0];
  expect(reopened.tabs[0].cards[0].linkedChart).toEqual(correlationSettings);
});

it.each([
  { type: 'line', display: 'grouped' },
  { ...correlationSettings, measures: [19] },
  { ...correlationSettings, measures: null },
])('still requires valid legacy measures when supplied or used by a legacy chart', linkedChart => {
  const template = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!template.ok) throw new Error(template.issue.message);
  const { cards } = template.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  Object.assign(cards[0].extras, { linkedChart });
  expect(() => importApps([template.value], [])).toThrow(/invalid linked chart settings/i);
});

it('v4 import refuses a non-enumerable recipe getter without invoking it', () => {
  const template = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ paramsOpen: true })] }] });
  if (!template.ok) throw new Error(template.issue.message);
  const { cards } = template.value.extensions!.bdobb as { cards: Array<{ extras: object }> };
  let reads = 0;
  const linkedChart = Object.defineProperty({ ...correlationSettings }, 'recipe', {
    enumerable: false,
    get() { reads++; return correlationSettings.recipe; },
  });
  Object.assign(cards[0].extras, { linkedChart });
  let failure: unknown;
  try {
    importApps([template.value], []);
  } catch (error) {
    failure = error;
  }
  expect(reads).toBe(0);
  expect(failure).toMatchObject({ message: expect.stringMatching(/recipe options.*enumerable JSON data/i) });
});

it('v4 export refuses a hidden recipe property that would be lost when cloned', () => {
  const linkedChart = Object.defineProperty({ ...correlationSettings }, 'recipe', {
    enumerable: false, value: correlationSettings.recipe,
  });
  const exported = exportCompatibleApp({ id: 'd', name: 'Recipes', tabs: [{ id: 't', name: 'T', cards: [card({ linkedChart })] }] });
  expect(exported).toMatchObject({ ok: false, issue: { message: expect.stringMatching(/recipe options.*enumerable JSON data/i) } });
});
it('v4 round-trips a category sort field unchanged', () => {
  const analytical = { ...migratePivot({ enabled: true, grouping: [], split: [] }), categories: [{ id: 'expiry', name: 'Expiry', sourceFieldId: 'tenor', transform: 'native' as const, sortFieldId: 'tenor_months' }], layout: { rows: [], columns: ['expiry'], values: [] } };
  const d: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [card({ tableDefinition: { table: {}, search: '', analytical } })] }] };
  const exported = exportCompatibleApp(d);
  if (!exported.ok) throw new Error(exported.issue.message);
  expect(importApps([JSON.parse(JSON.stringify(exported.value))], []).dashboards[0].tabs[0].cards[0].tableDefinition?.analytical).toEqual(analytical);
});
