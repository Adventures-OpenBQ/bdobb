// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { extensionError } from '../appsExtensionsV3';
import { BUILTIN_BACKEND_ID, LINKED_TABLE_ID, LOCAL_TABLE_ID, SSRM_TYPES, isLinkedMetricCard, isTableType } from '../builtins';
import { isRecord } from '../isRecord';
import type { Dashboard, DashboardCard, WidgetDef } from '../types';
import { validateGraph } from '../widgetData/graph';
import { parentIds, validateDefinition, type SqlDefinition } from './model';

const invalid = (): never => extensionError('$.linkedSql', 'Invalid linked SQL or missing table. Repair source bindings before exporting.');

export function encodeSql(d: SqlDefinition, refs: Map<string,string>): unknown {
  try {
    const { version, sql, sources } = validateDefinition(d, false);
    const seen = new Set<string>();
    return { version, sql, sources: sources.map(binding => {
      const sourceRef = 'sourceWidgetId' in binding && refs.get(binding.sourceWidgetId);
      if (!sourceRef || !sourceRef.trim() || seen.has(sourceRef)) return invalid();
      seen.add(sourceRef);
      return { alias: binding.alias, sourceRef };
    }) };
  } catch { return invalid(); }
}

export function decodeSql(raw: unknown, ids: Map<string,string>): SqlDefinition {
  if (!isRecord(raw) || !Array.isArray(raw.sources)) return invalid();
  try {
    const sources = raw.sources.map(binding => {
      if (!isRecord(binding) || Object.keys(binding).length !== 2 ||
          typeof binding.sourceRef !== 'string' || !binding.sourceRef.trim()) return invalid();
      return { alias: binding.alias, sourceWidgetId: ids.get(binding.sourceRef) };
    });
    return validateDefinition({ ...raw, sources }, false);
  } catch { return invalid(); }
}

export function hasSql(dashboard: Dashboard): boolean {
  return dashboard.tabs.some(t => t.cards.some(c => c.linkedSql !== undefined));
}

/** Validate after every overlay has been restored. Undiscovered backend types
 * are checked again at acquisition. Ordinary dangling links can exist locally. */
export function validateSqlGraph(cards: DashboardCard[], registry?: WidgetDef[], local = false) {
  const metrics = cards.filter(isLinkedMetricCard);
  if (!metrics.length && !cards.some(c => c.linkedSql !== undefined)) return;
  const byId = new Map(cards.map(c => [c.id, c]));
  for (const metric of metrics) {
    const source = metric.linkedSource && byId.get(metric.linkedSource.sourceWidgetId);
    // Keep a dangling local reference repairable after the SQL parent is removed.
    if (!metric.linkedSource || (source ? !source.linkedSql : !local)) invalid();
  }
  try {
    const edges = cards.map(parentIds);
    const sqlInputs = new Set(cards.flatMap((card, index) => card.linkedSql ? edges[index] : []));
    validateGraph(cards.map((card, index) => {
      const sources = edges[index];
      const tableView = !card.view || card.view === 'table' || card.view === 'statement';
      if (card.linkedSql !== undefined && (!tableView || (!local && sources.length !== card.linkedSql.sources.length))) invalid();
      const widget = registry?.find(w => w.id === card.widgetId && w.backendId === card.backendId);
      // Ordinary links can consume managed output. SQL acquisition
      // independently checks completeness, membership and current access.
      const managed = !!widget && SSRM_TYPES.has(widget.type) && widget.provider === 'managed-native' && widget.protocolVersion === 1;
      // Saving has no registry. Preserve ordinary backend links until discovery
      // can verify managed support, but never accept a direct SQL chart input.
      const ordinaryBackend = !sqlInputs.has(card.id) && card.backendId !== BUILTIN_BACKEND_ID && (!widget || managed);
      const producer = (tableView || ordinaryBackend) && !card.linkedChart &&
        (card.backendId === BUILTIN_BACKEND_ID
          ? card.widgetId === LOCAL_TABLE_ID || (card.widgetId === LINKED_TABLE_ID && !!(card.linkedSource || card.linkedSql))
          : !widget || isTableType(widget.type) || managed);
      return { id: card.id, producer, sources: local && card.linkedSource ? sources.filter(id => byId.has(id)) : sources };
    }));
  } catch { invalid(); }
}

/** Apply to both the durable deletion and the latest optimistic dashboard. */
export function markDeletedSources(dashboard: Dashboard, removed: Set<string>): Dashboard {
  if (!hasSql(dashboard)) return dashboard;
  return { ...dashboard, tabs: dashboard.tabs.map(tab => ({ ...tab, cards: tab.cards.map(card => {
    if (!card.linkedSql || !parentIds(card).some(id => removed.has(id))) return card;
    const sources = card.linkedSql.sources.map(binding =>
      'sourceWidgetId' in binding && removed.has(binding.sourceWidgetId)
        ? { alias: binding.alias, missing: true as const } : binding);
    return { ...card, linkedSql: { ...card.linkedSql, sources } };
  }) })) };
}
