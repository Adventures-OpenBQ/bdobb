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

/** One index per dashboard. Bind only published inputs, never editor drafts. */
export class DependencyGraph {
  private readonly parents = new Map<string, readonly string[]>();
  private readonly children = new Map<string, Set<string>>();

  bind(id: string, sources: readonly string[]) {
    const previous = this.parents.get(id) ?? [];
    if (previous.length === sources.length && previous.every((s, i) => sources[i] === s)) return;
    for (const source of previous) {
      const consumers = this.children.get(source);
      consumers?.delete(id);
      if (!consumers?.size) this.children.delete(source);
    }
    if (sources.length) this.parents.set(id, [...sources]);
    else this.parents.delete(id);
    for (const source of sources) {
      let consumers = this.children.get(source);
      if (!consumers) this.children.set(source, consumers = new Set());
      consumers.add(id);
    }
  }

  childrenOf(id: string): Iterable<string> {
    return this.children.get(id) ?? [];
  }

  /** Set iteration visits newly added descendants once, including converging paths. */
  affected(roots: Iterable<string>): Set<string> {
    const result = new Set(roots);
    for (const id of result)
      for (const child of this.childrenOf(id)) result.add(child);
    return result;
  }

  hasChangedInput(id: string, affected: ReadonlySet<string>): boolean {
    return this.parents.get(id)?.some(parent => affected.has(parent)) ?? false;
  }
}
