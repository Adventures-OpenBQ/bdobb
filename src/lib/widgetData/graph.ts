// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/** Pure dashboard dependency validation, before allocating executors. */
export function validateGraph(nodes: {
  id: string;
  source?: string;
  sources?: string[];
  producer?: boolean;
}[]): string[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  if (byId.size !== nodes.length)
    throw new Error('Duplicate table identity');
  const visiting = new Set<string>(), visited = new Set<string>(), order: string[] = [];
  function visit(id: string) {
    if (visiting.has(id))
      throw new Error(`Dependency cycle at ${id}; choose another source`);
    if (visited.has(id))
      return;
    const node = byId.get(id);
    if (!node)
      throw new Error(`Unknown source ${id}; choose a source in this dashboard`);
    visiting.add(id);
    if (node.source !== undefined && node.sources !== undefined)
      throw new Error('Ambiguous table sources');
    const sources = node.sources ?? (node.source ? [node.source] : []);
    if (new Set(sources).size !== sources.length) throw new Error('Duplicate source identity');
    for (const source of sources) {
      if (byId.get(source)?.producer === false)
        throw new Error(`Chart or metric ${source} cannot be a table source; choose a table`);
      visit(source);
    }
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  }
  nodes.forEach(n => visit(n.id));
  return order;
}

/** Runtime traversal also runs during teardown of rejected documents. */
export function dependsOn(card:import('../types').DashboardCard,id:string):boolean {
  return card.linkedSource?.sourceWidgetId===id || (Array.isArray(card.linkedSql?.sources) &&
    card.linkedSql.sources.some(s=>s && typeof s==='object' && 'sourceWidgetId' in s && s.sourceWidgetId===id));
}
