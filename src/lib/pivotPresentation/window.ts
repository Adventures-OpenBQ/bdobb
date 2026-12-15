// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { executionKey as key, type Style } from "./policy";
import type { RowBlock } from "../tableExecution/types";
import type { StatementIntent } from "../statementModel/types";
import { isOpen } from "../pivotConfig";
import type { PivotConfig } from "../types";
import type { PivotResult } from "../pivotTable";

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

export function lineRoles(raw: unknown) {
  const intent = raw as StatementIntent | undefined;
  return new Map(intent?.kind === "statement" ? intent.template.lines.flatMap(line =>
    line.emphasis ? [[line.id, line.emphasis] as const] : []) : []);
}
type Roles = ReturnType<typeof lineRoles>;
type IndexedGroup = GroupIndex & { summariesKnown: boolean };
export type Hierarchy = { groups: Map<string, IndexedGroup>; pages: Set<string>; roles: Roles };
export const pageKey = (path: string[], offset: number) => JSON.stringify([path, offset]);

/** Retain offsets and identities across cache eviction, never row data. */
export function indexBlock(block: RowBlock, previous: Hierarchy): Hierarchy {
  const { roles } = previous;
  const groups = new Map(previous.groups);
  const pages = new Set(previous.pages).add(pageKey(block.groupPath, block.offset));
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
  return { groups, pages, roles };
}

export type FoldIntent = { closed: boolean; exceptions: Set<string> };
export function executionIndex(blocks: RowBlock[], top: number, hierarchy: Hierarchy, folds: FoldIntent, style: Style) {
  const {groups, roles} = hierarchy;
  const closed = new Set([...groups.keys()].filter(id => folds.closed !== folds.exceptions.has(id)));
  const window = projectWindow([...groups.values()], top, closed, style);
  return { count: window.count, slot(i: number) {
    const {groupPath, offset} = window.locate(i);
    const block = blocks.find(b => key(b.groupPath) === key(groupPath) && offset >= b.offset && offset < b.offset + b.rows.length);
    const row = block?.rows[offset - block.offset];
    const group = block?.groups.find(g => g.rowId === row?.id);
    const id = row?.groupPath?.at(-1)?.value;
    const role = typeof id === 'string' ? roles.get(id) : undefined;
    return { rowId: row?.id, groupPath, offset, role: role ?? (group?.childCount ? "group" as const : "detail" as const),
      ...(group?.childCount ? {group: {...group, open: !style.collapsible || !closed.has(key(group.path))}} : {}) };
  }};
}

/** Discover only pages that may contain further headings or pinned summaries. */
export function nextDiscovery(hierarchy: Hierarchy, top: number, depth: number, folds: FoldIntent, style: Style, limit: number) {
  function missing(path: string[], count: number) {
    for (let offset = 0; offset < count; offset += limit)
      if (!hierarchy.pages.has(pageKey(path, offset))) return {groupPath:path, offset, limit};
  }
  const expand = !style.collapsible || !folds.closed;
  const summaries = style.collapsible && style.keepTotals && hierarchy.roles.size > 0;
  if (expand || summaries) {
    const root = missing([], top);
    if (root) return root;
  }
  const isOpen = (id: string) => !style.collapsible || folds.closed === folds.exceptions.has(id);
  for (const [id, group] of hierarchy.groups) {
    if (group.path.some((_, i) => i > 0 && !isOpen(key(group.path.slice(0, i))))) continue;
    const open = isOpen(id);
    if ((expand && open && group.path.length < depth) || (!open && summaries && !group.summariesKnown)) {
      const page = missing(group.path, group.childCount);
      if (page) return page;
    }
  }
}

type Success = Extract<PivotResult,{ok:true}>;
export function projectLegacy(full: Success, config: PivotConfig, collapsible: boolean): Success {
  if (!collapsible || config.expanded === true || !config.expanded) return full;
  const rows: Success['rows'] = [], meta: Success['meta'] = [];
  let hiddenBelow = Infinity;
  full.meta.forEach((item,i) => {
    if (item.depth > hiddenBelow) return;
    const closed = item.kind === "group" && item.expandable && !isOpen(config, item.path);
    hiddenBelow = closed ? item.depth : Infinity;
    meta.push(closed ? {...item, open:false} : item);
    rows.push(full.rows[i]);
  });
  return {...full, rows, meta};
}
