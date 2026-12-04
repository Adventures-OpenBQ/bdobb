// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Dashboard, DashboardCard } from '../lib/types';
import { DOCKS_ID } from '../lib/dashboardsFile';
import { isCardAgentOffLimits, keyMaintBackendIds } from '../lib/providerKeys';
import { ownerOfCard, useDashboardStore } from '../stores/dashboardStore';
import { useWidgetRegistryStore } from '../stores/widgetRegistryStore';

export type CardDashboard = Pick<Dashboard, 'id' | 'groups' | 'groupsDisabled' | 'exchange' | 'presets'>;
type OwnerState = Pick<ReturnType<typeof useDashboardStore.getState>, 'dashboards' | 'docks' | 'activeId'>;
/** Same ownership rules for render context, live permission checks and actions. */
export function resolveCardDashboard(state: OwnerState, cardId: string, explicitId?: string): Dashboard | undefined {
  if (explicitId === DOCKS_ID) return state.docks;
  if (explicitId !== undefined) return state.dashboards.find(d => d.id === explicitId);
  return ownerOfCard(state, cardId) ?? state.dashboards.find(d => d.id === state.activeId);
}
export function useCardDashboard(cardId: string, explicitId?: string): CardDashboard | undefined {
  return useDashboardStore(useShallow(state => {
    const owner = resolveCardDashboard(state, cardId, explicitId);
    return owner ? { id: owner.id, groups: owner.groups, groupsDisabled: owner.groupsDisabled,
      exchange: owner.exchange, presets: owner.presets } : undefined;
  }));
}
const subscribePolicy = (listener: () => void) => {
  const dashboard = useDashboardStore.subscribe(listener);
  const registry = useWidgetRegistryStore.subscribe(listener);
  return () => { dashboard(); registry(); };
};
/** Boolean snapshot reads both current stores; never retain a projected/stale ancestry. */
export function useCardSharingPolicy(card: DashboardCard, explicitId?: string): boolean {
  return useSyncExternalStore(subscribePolicy, () => {
    const registry = useWidgetRegistryStore.getState();
    const owner = resolveCardDashboard(useDashboardStore.getState(), card.id, explicitId);
    return registry.find(card.backendId, card.widgetId) !== undefined
      && isCardAgentOffLimits(card, owner?.tabs.flatMap(tab => tab.cards) ?? [card],
        registry.find, keyMaintBackendIds(registry.widgets));
  });
}
