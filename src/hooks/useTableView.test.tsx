// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createTableExecutionStore } from '../stores/tableExecutionStore';
import { useTableView } from './useTableView';

it('keeps a stable subscription until its identity changes and releases on unmount', () => {
  const store = createTableExecutionStore({ executor: vi.fn(), source: vi.fn() });
  store.syncDashboard({ id: 'first', name: 'First', tabs: [] });
  store.syncDashboard({ id: 'second', name: 'Second', tabs: [] });
  const subscribe = vi.spyOn(store, 'subscribeView');
  const hook = renderHook(({ dashboardId, widgetId }) => useTableView(dashboardId, widgetId, store), {
    initialProps: { dashboardId: 'first', widgetId: 'w' },
  });
  const first = hook.result.current;
  hook.rerender({ dashboardId: 'first', widgetId: 'w' });
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(hook.result.current).toBe(first);
  hook.rerender({ dashboardId: 'second', widgetId: 'next' });
  expect(subscribe).toHaveBeenCalledTimes(2);
  const second = hook.result.current;
  act(() => store.disposeDashboard('first'));
  expect(hook.result.current).toBe(second);
  act(() => store.disposeDashboard('second'));
  expect(hook.result.current).not.toBe(second);
  hook.unmount();
  const reads = vi.spyOn(store, 'readView');
  store.syncDashboard({ id: 'third', name: 'Third', tabs: [] });
  expect(reads).not.toHaveBeenCalled();
});
