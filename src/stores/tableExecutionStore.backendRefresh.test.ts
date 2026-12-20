// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, it } from 'vitest';
import { waitFor } from '@testing-library/react';
import { createTableExecutionStore } from './tableExecutionStore';
import { useWidgetRegistryStore } from './widgetRegistryStore';
import { createWorkerExecutor } from '../lib/tableExecution/workerClient';
import { createWorkerHandler } from '../lib/tableExecution/table.worker';
import { input } from '../lib/tableExecution/fixtures';
import type { Dashboard, DashboardCard } from '../lib/types';
import type { ExecutionRequest } from '../lib/tableExecution/types';

class Boundary {
  onmessage: ((event: MessageEvent) => void) | null = null;
  handler = createWorkerHandler(data => this.onmessage?.({ data } as MessageEvent));
  postMessage(data: ExecutionRequest) { void this.handler(data); }
  terminate() {}
}
const stores: ReturnType<typeof createTableExecutionStore>[] = [];
const root: DashboardCard = { id: 'refresh-root', backendId: 'b1', widgetId: 'rows', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } };
const local: DashboardCard = { ...root, backendId: 'builtin', widgetId: 'local_table', params: { file: 'local.csv' } };
const dashboard = (cards: DashboardCard[]): Dashboard => ({ id: 'refresh-dashboard', name: 'Refresh', tabs: [{ id: 't1', name: 'Main', cards }] });
const priorRegistry = useWidgetRegistryStore.getState().widgets;
beforeEach(() => useWidgetRegistryStore.setState({ widgets: [{ id: 'rows', backendId: 'b1', name: 'Rows', endpoint: 'rows', type: 'table', params: [], table: { columns: [{ field: 'revenue', cellDataType: 'number' }] } } as never] }));
afterEach(() => {
  for (const store of stores.splice(0)) store.disposeDashboard('refresh-dashboard');
  useWidgetRegistryStore.setState({ widgets: priorRegistry });
});
async function setup() {
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new Boundary() as unknown as Worker),
    source: card => card.backendId === 'builtin' ? { acquire: async () => ({ kind: 'dataset', dataset: structuredClone(input) }) } : undefined,
  });
  stores.push(store);
  store.syncDashboard(dashboard([root]));
  store.setBackendRows(store.beginBackendRequest('refresh-dashboard', root), [{ revenue: 5 }]);
  store.ensureTable('refresh-dashboard', root.id);
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('ready'));
  return store;
}
async function revenues(store: ReturnType<typeof createTableExecutionStore>) {
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('ready'));
  const view = store.readView('refresh-dashboard', root.id);
  return (await store.readExecutor('refresh-dashboard', root.id)!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal)).rows.map(row => row.values.revenue);
}

it.each(['delete', 'retype', 'dispose after delete'] as const)('retains request fencing across %s and same-ID local reuse', async mode => {
  const store = await setup();
  store.bindBackendRefresh('refresh-dashboard', root.id, () => { store.beginBackendRequest('refresh-dashboard', root); });
  store.refresh('refresh-dashboard', root.id);
  expect(store.readView('refresh-dashboard', root.id).stale).toBe(true);
  if (mode !== 'retype') store.syncDashboard(dashboard([]));
  if (mode === 'dispose after delete') store.disposeDashboard('refresh-dashboard');
  store.syncDashboard(dashboard([local]));
  store.ensureTable('refresh-dashboard', local.id);
  expect(await revenues(store)).toEqual([10, 20, 90]);
});

it('rejects an obsolete response after a newer refresh ticket completes', async () => {
  const store = await setup();
  let pending!: ReturnType<typeof store.beginBackendRequest>;
  store.bindBackendRefresh('refresh-dashboard', root.id, () => { pending = store.beginBackendRequest('refresh-dashboard', root); });
  store.refresh('refresh-dashboard', root.id);
  const newer = store.beginBackendRequest('refresh-dashboard', root);
  store.setBackendRows(newer, [{ revenue: 17 }]);
  store.setBackendRows(pending, [{ revenue: 999 }]);
  expect(await revenues(store)).toEqual([17]);
});

it('propagates a failed refreshed request as stale without replacing completed data', async () => {
  const store = await setup();
  const active = store.readView('refresh-dashboard', root.id).active;
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {
    store.setBackendRows(store.beginBackendRequest('refresh-dashboard', root), new Error('Controlled backend failure'));
  });
  store.refresh('refresh-dashboard', root.id);
  await store.settled('refresh-dashboard');
  expect(store.readView('refresh-dashboard', root.id)).toMatchObject({ status: 'failed', stale: true, active, error: 'Controlled backend failure' });
});

it('old callback cleanup cannot unregister its replacement', async () => {
  const store = await setup();
  let obsolete = 0;
  let current = 0;
  const oldUnmount = store.bindBackendRefresh('refresh-dashboard', root.id, () => { obsolete++; });
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {
    current++;
    store.setBackendRows(store.beginBackendRequest('refresh-dashboard', root), [{ revenue: 13 }]);
  });
  oldUnmount();
  store.refresh('refresh-dashboard', root.id);
  expect(await revenues(store)).toEqual([13]);
  expect(obsolete).toBe(0);
  expect(current).toBe(1);
});
