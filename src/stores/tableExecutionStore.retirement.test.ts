// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import type { Dashboard, DashboardCard } from '../lib/types';
// Observe real weak associations without exporting production internals or relying on GC timing.
const observed: WeakMap<object, unknown>[] = [];
let createStore: typeof import('./tableExecutionStore').createTableExecutionStore;
let registry: typeof import('./widgetRegistryStore').useWidgetRegistryStore;
let backends: typeof import('./backendsStore').useBackendsStore;
const stores: ReturnType<typeof import('./tableExecutionStore').createTableExecutionStore>[] = [];
beforeAll(async () => {
  const Original = globalThis.WeakMap;
  class Observed extends Original<object, unknown> {
    constructor(entries?: Iterable<readonly [object, unknown]> | null) { super(entries ?? []); observed.push(this); }
  }
  vi.stubGlobal('WeakMap', Observed);
  try {
    ({ createTableExecutionStore: createStore } = await import('./tableExecutionStore'));
    ({ useWidgetRegistryStore: registry } = await import('./widgetRegistryStore'));
    ({ useBackendsStore: backends } = await import('./backendsStore'));
  } finally { vi.unstubAllGlobals(); }
});
afterEach(() => { for (const s of stores.splice(0)) s.disposeDashboard('retirement'); });
const dashboard = (cards: DashboardCard[]) => ({ id: 'retirement', tabs: [{ id: 't', name: 'Table', cards }] }) as Dashboard;
function fixture() {
  const card: DashboardCard = { id: 'source', backendId: 'fixture', widgetId: 'prices', params: {symbol: 'A'}, layout: {x: 0,y: 0,w: 1,h: 1} };
  registry.setState({widgets: [{id: 'prices',backendId: 'fixture',type: 'table',name: 'Prices',endpoint: '/prices',params: []}] as never});
  const store = createStore({}); stores.push(store); store.syncDashboard(dashboard([card]));
  const rows = [{price: 7}]; const defaults = {spec: {columns: [{field: 'price'}]}, pivot: {enabled: false, grouping: ['price'], split: []}, sorting: [{id: 'price',desc: false}]};
  store.setBackendRows('retirement',card.id,rows,defaults);
  const associations = observed.map(w => w.get(card)).find(x => x instanceof Map) as Map<string, Record<string, unknown>> | undefined;
  expect(associations).toBeDefined(); const entry = associations!.get('retirement')!;
  expect(entry.data).toBe(rows); expect(entry.spec).toBe(defaults.spec);
  return {store,card,entry,rows};
}
it.each(['dispose','delete','rebind'] as const)('releases the real payload/default references on %s while the saved card stays alive', action => {
  const {store,card,entry} = fixture();
  if (action === 'dispose') store.disposeDashboard('retirement');
  if (action === 'delete') store.syncDashboard(dashboard([]));
  if (action === 'rebind') store.syncDashboard(dashboard([{...card, params: {symbol: 'B'}}]));
  expect(card.params.symbol).toBe('A'); // The old saved object is deliberately retained.
  for (const field of ['data','spec','pivot','sorting','scope','finishLabels']) expect(entry[field],field).toBeUndefined();
});
it('keeps the active payload while retiring another dashboard', () => {
  const {store,card,entry,rows} = fixture();
  store.syncDashboard({...dashboard([card]),id: 'other'}); store.disposeDashboard('other');
  expect(entry.data).toBe(rows);
});
it('releases aliased payload/defaults when the owning backend changes', async () => {
  const previous = backends.getState();
  backends.setState({backends: [{id: 'fixture',name: 'Fixture',baseUrl: 'https://old.invalid'}] as never,refresh: async () => {}});
  try {
    const {entry,card} = fixture();
    await backends.getState().updateBackend('fixture',{baseUrl: 'https://next.invalid'});
    expect(card.backendId).toBe('fixture');
    for (const field of ['data','spec','pivot','sorting','scope','finishLabels']) expect(entry[field],field).toBeUndefined();
  } finally { backends.setState(previous); }
});
