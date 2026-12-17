// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { createTableExecutionStore } from './tableExecutionStore';
import { card, widget } from '../test/fixtures';
import { useWidgetRegistryStore } from './widgetRegistryStore';
import { createWorkerExecutor } from '../lib/tableExecution/workerClient';
import { Boundary } from '../test/tableWorkerBoundary';
it('pairs backend rows with their dashboard and refuses an un-run draft source configuration', async () => {
 const source = card({ id: crypto.randomUUID(), widgetId: 'run-owned', params: { symbol: 'AAPL' } });
 useWidgetRegistryStore.setState({ widgets: [widget({ id: source.widgetId, type: 'table', runButton: true })] });
 const store = createTableExecutionStore({ executor: id => createWorkerExecutor(id, () => new Boundary() as unknown as Worker) });
 const waiting = store.backendSource('first-dashboard',source).acquire(new AbortController().signal);
 const first = store.beginBackendRequest('first-dashboard',source);
 const other = store.beginBackendRequest('other-dashboard',source);
 store.setBackendRows(first, [{ price: 10 }]);
 store.setBackendRows(other, [{ price: 20 }]);
 const read = (dashboardId: string, c = source) => store.backendSource(dashboardId,c).acquire(new AbortController().signal);
 expect((await waiting).kind).toBe('dataset');
 const a = await read('first-dashboard'), b = await read('other-dashboard');
 expect(a.kind === 'dataset' && a.dataset.rows[0].values.price).toBe(10);
 expect(b.kind === 'dataset' && b.dataset.rows[0].values.price).toBe(20);
 let draftResolved=false;
 const draft=read('first-dashboard', { ...source, params: { symbol: 'MSFT' } }).then(result=>{draftResolved=true;return result;});
 const retired=expect(draft).rejects.toThrow('Backend input retired');
 await Promise.resolve();
 expect(draftResolved).toBe(false);
 store.disposeDashboard('first-dashboard');store.disposeDashboard('other-dashboard');
 await retired;
});

it('invalidates linked authoring when a bound group changes before dashboard synchronization', async () => {
 const root = card({ id: crypto.randomUUID(), widgetId: 'group-owned', params: {}, bindings: [{ groupId: 'symbol', paramName: 'symbol' }] });
 useWidgetRegistryStore.setState({ widgets: [widget({ id: root.widgetId, type: 'table', params: [{ paramName: 'symbol', label: 'Symbol', type: 'text' }] })] });
 const child = card({ id: crypto.randomUUID(), widgetId: 'linked_table', linkedSource: { kind: 'widget', sourceWidgetId: root.id } });
 const live = { id: crypto.randomUUID(), name: 'Groups', groups: [{ id: 'symbol', name: 'Symbol', paramName: 'symbol', value: 'AAPL', groupType: 'symbol' }], tabs: [{ id: 'tab', name: 'Tab', cards: [root, child] }] };
 const { datasetFromRows } = await import('../lib/localTableData');
 const store = createTableExecutionStore({ liveDashboard: () => live, source: c => ({ async acquire() { return { kind: 'dataset', dataset: datasetFromRows([{ price: 10 }], c.id, 0, 'backend') }; } }), executor: id => createWorkerExecutor(id, () => new Boundary() as unknown as Worker) });
 store.syncDashboard(live);store.ensureTable(live.id, child.id);await store.settled(live.id);
 expect(store.sourceMatches(live.id, child.id, [root, child])).toBe(true);
 live.groups[0].value = 'MSFT';
 expect(store.sourceMatches(live.id, child.id, [root, child])).toBe(false);
 store.disposeDashboard(live.id);
});
