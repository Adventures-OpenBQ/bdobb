// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useMemo, useSyncExternalStore } from 'react';
import { tableExecutionStore } from '../stores/tableExecutionStore';

/** Aggregate identity is cached only for this hook's current table/store. */
export function useTableParameters(dashboardId: string, widgetId: string, store = tableExecutionStore) {
  const source = useMemo(() => {
    let snapshot: { runtime: ReturnType<typeof store.readRuntimeParams>; candidates: ReturnType<typeof store.readGroupCandidates> } | undefined;
    return {
      subscribe: (listener: () => void) => store.subscribeParameters(dashboardId, widgetId, listener),
      read: () => {
        const runtime = store.readRuntimeParams(dashboardId, widgetId);
        const candidates = store.readGroupCandidates(dashboardId, widgetId);
        if (!snapshot || snapshot.runtime !== runtime || snapshot.candidates !== candidates) snapshot = { runtime, candidates };
        return snapshot;
      },
    };
  }, [store, dashboardId, widgetId]);
  return useSyncExternalStore(source.subscribe, source.read);
}
