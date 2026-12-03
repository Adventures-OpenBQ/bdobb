// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createTableExecutionStore } from '../stores/tableExecutionStore';
import { createWorkerExecutor } from '../lib/tableExecution/workerClient';
import { Boundary } from '../test/tableWorkerBoundary';
import { input } from '../lib/tableExecution/fixtures';
import { useTableView } from './useTableView';
import { useTableParameters } from './useTableParameters';
import type { Dashboard } from '../lib/types';

const dashboard: Dashboard = { id: 'd', name: 'D', tabs: [{ id: 't', name: 'T', cards: [
  { id: 'w', widgetId: 'local_table', backendId: 'builtin', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 } },
] }] };
it('discovers parameter state, keeps equal aggregate snapshots and releases the dispatcher', () => {
  const store = createTableExecutionStore({ executor: vi.fn(), source: vi.fn() });
  const subscribe = vi.spyOn(store, 'subscribeParameters');
  const hook = renderHook(() => useTableParameters('d', 'w', store));
  const missing = hook.result.current;
  act(() => store.syncDashboard(dashboard));
  const registered = hook.result.current;
  expect(registered).not.toBe(missing);
  expect(Object.isFrozen(registered.candidates)).toBe(true);
  act(() => store.syncDashboard({ ...dashboard, name: 'Renamed' }));
  hook.rerender();
  expect(hook.result.current).toBe(registered); expect(subscribe).toHaveBeenCalledTimes(1);
  act(() => store.disposeDashboard('d'));
  expect(hook.result.current.runtime).toEqual({}); expect(hook.result.current.candidates).toEqual([]);
  expect(hook.result.current).not.toBe(registered);
  hook.unmount();
  const reads = vi.spyOn(store, 'readRuntimeParams');
  store.syncDashboard({ id: 'empty', name: 'Empty', tabs: [] });
  expect(reads).not.toHaveBeenCalled();
});
it('rebinds only when the table or store identity changes and leaves no old subscriptions', () => {
  const store = createTableExecutionStore({ executor: vi.fn(), source: vi.fn() });
  const replacement = createTableExecutionStore({ executor: vi.fn(), source: vi.fn() });
  store.syncDashboard(dashboard);
  const subscribe = vi.spyOn(store, 'subscribeParameters');
  const hook = renderHook(({ id, source }) => useTableParameters('d', id, source), { initialProps: { id: 'w', source: store } });
  hook.rerender({ id: 'other', source: store }); expect(subscribe).toHaveBeenCalledTimes(2);
  const other = hook.result.current;
  act(() => store.syncDashboard({ ...dashboard, tabs: [] })); expect(hook.result.current).toBe(other);
  hook.rerender({ id: 'w', source: replacement });
  const reads = vi.spyOn(store, 'readRuntimeParams');
  act(() => store.disposeDashboard('d')); expect(reads).not.toHaveBeenCalled();
  hook.unmount();
});

it('updates a mounted hook for a masked baseline while its ViewState stays identical', async () => {
  const model = { schemaVersion: 1, enabled: false,
    params: { promotePage: false, filters: [{ id: 'p', categoryId: 'cat', label: 'Region', multiSelect: true }] },
    categories: [{ id: 'cat', name: 'Region', sourceFieldId: 'region', transform: 'native' }],
    measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [],
    subtotals: { grandTotal: false, groups: false },
  };
  const grouped = (value: string): Dashboard => ({ ...dashboard,
    groups: [{ id: 'g', name: 'Region', paramName: 'region', groupType: 'region', value }],
    tabs: [{ ...dashboard.tabs[0], cards: [{ ...dashboard.tabs[0].cards[0],
      bindings: [{ paramName: 'pivot:filter:cat', groupId: 'g' }],
      tableDefinition: { search: '', table: {}, analytical: model },
    }] }],
  });
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new Boundary() as unknown as Worker),
    source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(input) }) }),
    viewerAuthority: { isViewer: () => true, subscribe: () => () => {} },
  });
  store.syncDashboard(grouped('A')); store.ensureTable('d', 'w'); await store.settled('d');
  store.setViewerParam('d', 'w', 'pivot:filter:cat', null); await store.settled('d');
  const hook = renderHook(() => ({ view: useTableView('d', 'w', store), parameters: useTableParameters('d', 'w', store) }));
  const before = hook.result.current;
  await act(async () => { store.syncDashboard(grouped('B')); await store.settled('d'); });
  expect(hook.result.current.view).toBe(before.view);
  expect(hook.result.current.parameters.runtime).toBe(before.parameters.runtime);
  expect(hook.result.current.parameters).not.toBe(before.parameters);
  expect(hook.result.current.parameters.candidates[0].entry.transportValue).toBe('B');
  hook.unmount(); store.disposeDashboard('d');
});
