// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { BUILTIN_BACKEND_ID, isLinkedMetricCard } from '../builtins';
import { effectiveParams } from '../paramGroups';
import { queryParams } from '../params';
import { useWidgetRegistryStore } from '../../stores/widgetRegistryStore';
import { parentIds } from '../linkedSql/model';
import type { Dashboard, DashboardCard } from '../types';
import { isWorkerTableProducer } from '../tableExecution/eligibility';
import { validateGraph } from './graph';

export type SourceGroups = Pick<Dashboard, 'groups' | 'groupsDisabled'>;
/** A backend table's GET uses bound parameters and omits unsubmitted form fields. */
export function acquisitionParams(card: DashboardCard, scope?: SourceGroups) {
  if (card.linkedSql !== undefined || card.linkedSource || card.backendId === BUILTIN_BACKEND_ID) return card.params;
  const widget = useWidgetRegistryStore.getState().find(card.backendId, card.widgetId);
  if (widget?.type !== 'table') return card.params;
  return queryParams(widget, effectiveParams(card, scope?.groups, widget, scope?.groupsDisabled));
}

/** Persisted inputs that identify the acquisition. Refresh and visual settings do not change ownership. */
export function acquisitionConfiguration(card: DashboardCard, scope?: SourceGroups) {
  return [card.widgetId, card.backendId, acquisitionParams(card, scope), card.linkedSource, card.managedSource, card.view, ...(card.linkedSql ? [card.linkedSql] : [])];
}

/** Validate the proposed ancestry without preventing repair of unrelated invalid cards. */
export function linkedSourceAncestry(dashboard: Dashboard, targetId: string, sourceId: string): string[] | undefined {
  const cards = new Map<string, DashboardCard | undefined>();
  for (const tab of dashboard.tabs) {
    for (const card of tab.cards) cards.set(card.id, cards.has(card.id) ? undefined : card);
  }
  if (cards.has(targetId) && !cards.get(targetId)) return;
  const target = cards.get(targetId);
  if (target && isLinkedMetricCard(target) && !cards.get(sourceId)?.linkedSql) return;
  const nodes = [{ id: targetId, sources: [sourceId] }];
  const seen = new Set<string>([targetId]);
  function collect(id: string) {
    if (seen.has(id)) return;
    const card = cards.get(id);
    if (!card || !isWorkerTableProducer(card)) throw new Error('Unavailable table source');
    seen.add(id);
    const sources = parentIds(card);
    nodes.push({ id, sources });
    sources.forEach(collect);
  }
  try {
    collect(sourceId);
    validateGraph(nodes);
    return nodes.slice(1).map(node => node.id);
  } catch { return; }
}

export function canUseLinkedSource(dashboard: Dashboard, targetId: string, sourceId: string): boolean {
  return linkedSourceAncestry(dashboard, targetId, sourceId) !== undefined;
}
