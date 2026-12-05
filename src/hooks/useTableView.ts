// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useSyncExternalStore } from 'react';
import { tableExecutionStore } from '../stores/tableExecutionStore';

/** For ViewState only; runtime parameters/candidates retain their own subscriptions. */
export function useTableView(dashboardId: string, widgetId: string, store = tableExecutionStore) {
  const subscribe = useCallback((listener: () => void) => store.subscribeView(dashboardId, widgetId, listener), [store, dashboardId, widgetId]);
  const snapshot = useCallback(() => store.readView(dashboardId, widgetId), [store, dashboardId, widgetId]);
  return useSyncExternalStore(subscribe, snapshot);
}
