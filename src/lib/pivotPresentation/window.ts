// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { executionKey as key, type Style } from "./policy";
import type { RowBlock, RowRequest } from "../tableExecution/types";
import type { StatementIntent } from "../statementModel/types";
import { EMPHASIS } from "../statementModel/vocabulary";
import { statementOwnedIds } from "../statementModel/types";

export type GroupIndex = { path: string[]; offset: number; childCount: number; summaries: number[] };
type Span = { start: number; groupPath: string[]; offset: number };

/** One span per uninterrupted run of siblings, never one slot per detail. */
export function projectWindow(groups: readonly GroupIndex[], top: number, closed: ReadonlySet<string>, style: Style) {
  const children = new Map<string, GroupIndex[]>();
  for (const group of groups) {
    const parent = key(group.path.slice(0, -1));
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(group);
  }
  let count = 0;
  const spans: Span[] = [];
  const append = (groupPath: string[], offset: number, length: number) => {
    if (length <= 0) return;
    spans.push({ start: count, groupPath, offset });
    count += length;
  };
  function visit(path: string[], size: number) {
    let cursor = 0;
    for (const group of children.get(key(path))?.sort((a,b) => a.offset - b.offset) ?? []) {
      const folded = style.collapsible && closed.has(key(group.path));
      if (folded && !(style.keepTotals && group.summaries.length)) continue;
      append(path, cursor, group.offset + 1 - cursor);
      cursor = group.offset + 1;
      if (folded) for (const offset of group.summaries) append(group.path, offset, 1);
      else visit(group.path, group.childCount);
    }
    append(path, cursor, size - cursor);
  }
  visit([], top);
  return { count, locate(i: number) {
    let lo = 0, hi = spans.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (spans[mid].start <= i) lo = mid;
      else hi = mid;
    }
    const span = spans[lo];
    return span ? { groupPath: span.groupPath, offset: span.offset + i - span.start } : {groupPath: [], offset: i};
  }};
}

// V5 templates are immutable. Resolve their known totals without changing saved definitions.
export function lineRoles(raw: unknown) {
  const intent = raw as StatementIntent | undefined;
  const roles = new Map<string, "subtotal" | "total">();
  if (intent?.kind !== "statement") return roles;
  const template = intent.template;
  const prefix = statementOwnedIds(template).line("");
  const fields = Object.hasOwn(EMPHASIS, template.id) ? EMPHASIS[template.id as keyof typeof EMPHASIS] : undefined;
  for (const line of template.lines) {
    const field = line.id.slice(prefix.length);
    const role = line.emphasis ?? (fields && line.id.startsWith(prefix) && Object.hasOwn(fields, field) ? fields[field] : undefined);
    if (role) roles.set(line.id, role);
  }
  return roles;
}
type Roles = ReturnType<typeof lineRoles>;
type IndexedGroup = GroupIndex & { summariesKnown: boolean };
export type Hierarchy = { groups: Map<string, IndexedGroup>; pages: Set<string>; roles: Roles };
export const pageKey = (path: string[], offset: number) => JSON.stringify([path, offset]);

/** Retain offsets and identities across cache eviction, never row data. */
export function indexBlock(block: RowBlock, previous: Hierarchy): Hierarchy {
  if (previous.pages.has(pageKey(block.groupPath, block.offset))) return previous;
  const parent = previous.groups.get(key(block.groupPath));
  if (block.groupPath.length && !block.groups.some(g => g.childCount) && parent?.summariesKnown) return previous;
  const next = copyHierarchy(previous);
  addBlock(next, block);
  return next;
}

function copyHierarchy({groups, pages, roles}: Hierarchy): Hierarchy {
  return { groups:new Map(groups), pages:new Set(pages), roles };
}

function addBlock({groups, pages, roles}: Hierarchy, block: RowBlock) {
  pages.add(pageKey(block.groupPath, block.offset));
  const offsets = new Map(block.rows.map((row,i) => [row.id, block.offset + i]));
  for (const {path, childCount, rowId} of block.groups) {
    if (!childCount) continue;
    const offset = offsets.get(rowId)!;
    const prior = groups.get(key(path));
    const summaries = block.summaryOffsets?.[offset - block.offset];
    groups.set(key(path), {path, childCount, offset, summaries: summaries ?? prior?.summaries ?? [],
      summariesKnown: !!summaries || !!prior?.summariesKnown || !roles.size});
  }
  // Providers without the worker hint expose the same surviving IDs on child pages.
  const parent = groups.get(key(block.groupPath));
  if (parent && !parent.summariesKnown) {
    const summaries = new Set(parent.summaries);
    block.rows.forEach((row,i) => {
      const id = row.groupPath?.at(-1)?.value;
      if (typeof id === "string" && roles.has(id)) summaries.add(block.offset + i);
    });
    groups.set(key(parent.path), {...parent, summaries: [...summaries].sort((a,b) => a-b)});
  }
}

/** Build a private index, visiting each group once. Map iteration includes newly added children. */
export async function discoverHierarchy(base: Hierarchy, top: number, depth: number, limit: number,
  read: (request: RowRequest, groupOffsets: number[]) => Promise<RowBlock>) {
  const tree = copyHierarchy(base);
  async function scan(groupPath: string[], count: number) {
    let positions: number[] | undefined;
    for (let offset = 0; offset < count; offset += limit) {
      if (tree.pages.has(pageKey(groupPath, offset))) continue;
      // Offsets are scoped to this result. Providers also verify the entire typed path.
      positions ??= groupPath.map((_,i) => tree.groups.get(key(groupPath.slice(0,i+1)))!.offset);
      addBlock(tree, await read({groupPath, offset, limit}, positions));
    }
  }
  await scan([], top);
  for (const group of tree.groups.values()) {
    if (group.path.length < depth || !group.summariesKnown) await scan(group.path, group.childCount);
  }
  return tree.pages.size === base.pages.size ? base : tree;
}

export function executionIndex(top: number, hierarchy: Hierarchy, opened: ReadonlySet<string>, style: Style, statement: boolean) {
  const {groups, roles} = hierarchy;
  const closed = new Set([...groups.keys()].filter(id => !opened.has(id)));
  const window = projectWindow([...groups.values()], top, closed, style);
  return { count: window.count, slot(i: number, blocks: RowBlock[]) {
    const {groupPath, offset} = window.locate(i);
    const block = blocks.find(b => key(b.groupPath) === key(groupPath) && offset >= b.offset && offset < b.offset + b.rows.length);
    const row = block?.rows[offset - block.offset];
    const group = block?.groups.find(g => g.rowId === row?.id);
    const id = row?.groupPath?.at(-1)?.value;
    const role = typeof id === 'string' ? roles.get(id) : undefined;
    return { rowId: row?.id, groupPath, offset, role: role ?? (group && (!statement || group.childCount) ? "group" as const : "detail" as const),
      ...(group?.childCount ? {group: {...group, open: !style.collapsible || !closed.has(key(group.path))}} : {}) };
  }};
}
