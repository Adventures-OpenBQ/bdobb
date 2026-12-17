// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, it } from 'vitest';
import type { Dashboard, DashboardCard } from '../lib/types';
import { createTableExecutionStore as createStore } from './tableExecutionStore';
import { useWidgetRegistryStore as registry } from './widgetRegistryStore';
import { useBackendsStore as backends } from './backendsStore';
// Inspect the real nested ownership slot without a production debug API or GC timing.
const NativeMap = globalThis.Map;
const stores: ReturnType<typeof createStore>[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.disposeDashboard('retirement'); });
const dashboard = (cards: DashboardCard[]) => ({ id: 'retirement', tabs: [{ id: 't', name: 'Table', cards }] }) as Dashboard;
function fixture() {
  const card: DashboardCard = { id: 'source', backendId: 'fixture', widgetId: 'prices', params: {symbol: 'A'}, layout: {x: 0,y: 0,w: 1,h: 1} };
  registry.setState({widgets: [{id: 'prices',backendId: 'fixture',type: 'table',name: 'Prices',endpoint: '/prices',params: []}] as never});
  const observed: Map<unknown, unknown>[] = [];
  class Observed<K, V> extends NativeMap<K, V> {
    constructor(entries?: Iterable<readonly [K, V]> | null) { super(entries); observed.push(this); }
  }
  globalThis.Map = Observed;
  try {
    const store = createStore({}); stores.push(store); store.syncDashboard(dashboard([card]));
    const rows = [{price: 7}];
    const defaults = {spec: {columns: [{field: 'price'}]}, pivot: {enabled: false, grouping: ['price'], split: []}, sorting: [{id: 'price',desc: false}]};
    const request = store.beginBackendRequest('retirement', card);
    store.setBackendRows(request, rows, undefined, defaults);
    const owners = observed.map(map => map.get('retirement')).filter(value => value instanceof NativeMap);
    const owner = owners.map(map => map.get(card.id)).find(value => value && typeof value === 'object' && 'slots' in value) as {slots: Record<string, unknown>[]} | undefined;
    expect(owner).toBeDefined();
    const entry = owner!.slots.find(slot => slot.request === request)!;
    expect(entry.data).toBe(rows); expect(entry.spec).toBe(defaults.spec);
    return {store,card,entry,rows};
  } finally { globalThis.Map = NativeMap; }
}
it.each(['dispose','delete','rebind'] as const)('releases the real payload/default references on %s while the saved card stays alive', action => {
  const {store,card,entry} = fixture();
  if (action === 'dispose') store.disposeDashboard('retirement');
  if (action === 'delete') store.syncDashboard(dashboard([]));
  if (action === 'rebind') store.syncDashboard(dashboard([{...card, params: {symbol: 'B'}}]));
  expect(card.params.symbol).toBe('A'); // The old saved object is deliberately retained.
  for (const field of ['data','spec','pivot','sorting','scope','requestScope','acquisition']) expect(entry[field],field).toBeUndefined();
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
    for (const field of ['data','spec','pivot','sorting','scope','requestScope','acquisition']) expect(entry[field],field).toBeUndefined();
  } finally { backends.setState(previous); }
});
