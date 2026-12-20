// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, it } from 'vitest';
import { waitFor } from '@testing-library/react';
import { backendTableSource, createTableExecutionStore } from './tableExecutionStore';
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
    source: card => card.backendId === 'b1' ? backendTableSource(card) : { acquire: async () => ({ kind: 'dataset', dataset: structuredClone(input) }) },
  });
  stores.push(store);
  store.syncDashboard(dashboard([root]));
  store.setBackendRows('refresh-dashboard', root.id, [{ revenue: 5 }]);
  store.ensureTable('refresh-dashboard', root.id);
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('ready'));
  return store;
}

it.each(['delete', 'retype', 'dispose after delete'] as const)('retires a held backend refresh before %s and same-ID local reuse', async mode => {
  const store = await setup();
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {});
  store.refresh('refresh-dashboard', root.id);
  expect(store.readView('refresh-dashboard', root.id).stale).toBe(true);
  if (mode !== 'retype') store.syncDashboard(dashboard([]));
  if (mode === 'dispose after delete') store.disposeDashboard('refresh-dashboard');
  store.syncDashboard(dashboard([local]));
  store.ensureTable('refresh-dashboard', local.id);
  await waitFor(() => expect(store.readView('refresh-dashboard', local.id).status).toBe('ready'), { timeout: 500 });
  const view = store.readView('refresh-dashboard', local.id);
  expect((await store.readExecutor('refresh-dashboard', local.id)!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal)).rows.map(row => row.values.revenue)).toEqual([10, 20, 90]);
});

it('fails a held refresh when its last request owner unmounts rather than waiting forever', async () => {
  const store = await setup();
  const unbind = store.bindBackendRefresh('refresh-dashboard', root.id, () => {});
  store.refresh('refresh-dashboard', root.id);
  unbind();
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('failed'), { timeout: 500 });
  expect(store.readView('refresh-dashboard', root.id).stale).toBe(true);
});

it('keeps settled pending until the actual backend refresh is delivered', async () => {
  const store = await setup();
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {});
  store.refresh('refresh-dashboard', root.id);
  let settled = false;
  void store.settled('refresh-dashboard').then(() => { settled = true; });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(settled).toBe(false);
  store.setBackendRows('refresh-dashboard', root.id, [{ revenue: 9 }]);
  await store.settled('refresh-dashboard');
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('ready'));
  const view = store.readView('refresh-dashboard', root.id);
  expect((await store.readExecutor('refresh-dashboard', root.id)!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal)).rows.map(row => row.values.revenue)).toEqual([9]);
});

it('propagates a failed backend refresh while retaining the completed revision as stale', async () => {
  const store = await setup();
  const completed = store.readView('refresh-dashboard', root.id).active;
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {
    store.setBackendRows('refresh-dashboard', root.id, new Error('Controlled backend failure'));
  });
  store.refresh('refresh-dashboard', root.id);
  await store.settled('refresh-dashboard');
  const view = store.readView('refresh-dashboard', root.id);
  expect(view).toMatchObject({ status: 'failed', stale: true, active: completed, error: 'Controlled backend failure' });
});

it('old owner cleanup cannot unregister its replacement or trigger a second request', async () => {
  const store = await setup();
  let obsoleteRequests = 0;
  let currentRequests = 0;
  const oldUnmount = store.bindBackendRefresh('refresh-dashboard', root.id, () => { obsoleteRequests++; });
  store.bindBackendRefresh('refresh-dashboard', root.id, () => {
    currentRequests++;
    store.setBackendRows('refresh-dashboard', root.id, [{ revenue: 13 }]);
  });
  oldUnmount();
  store.refresh('refresh-dashboard', root.id);
  await store.settled('refresh-dashboard');
  await waitFor(() => expect(store.readView('refresh-dashboard', root.id).status).toBe('ready'));
  const view = store.readView('refresh-dashboard', root.id);
  expect((await store.readExecutor('refresh-dashboard', root.id)!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal)).rows.map(row => row.values.revenue)).toEqual([13]);
  expect(obsoleteRequests).toBe(0);
  expect(currentRequests).toBe(1);
});
