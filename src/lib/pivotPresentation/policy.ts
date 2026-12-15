// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { PivotRowMeta } from "../pivotTable";
import type { StatementSection } from "../statementRows";

export type Style = {
  collapsible: boolean;
  indent: boolean;
  bold: boolean;
  keepTotals: boolean;
  lines: "none" | "sections" | "all";
};
export type Context = "statement" | "pivot";
export type Role = "group" | "detail" | "subtotal" | "total" | "grand";
/** Parents are ordered from the root to the immediate owner. */
export type NodeMeta = { key: string; parents: string[]; role: Role };

export const statementStyle: Style = Object.freeze({
  collapsible: true,
  indent: true,
  bold: true,
  keepTotals: true,
  lines: "sections",
});

export function parseStyle(value: unknown): Style | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const keys = Object.keys(value);
  if (keys.length !== 5 || !keys.every(key => Object.hasOwn(statementStyle, key))) return;
  const { collapsible, indent, bold, keepTotals, lines } = value as Record<string, unknown>;
  if (typeof collapsible !== "boolean" || typeof indent !== "boolean" ||
      typeof bold !== "boolean" || typeof keepTotals !== "boolean") return;
  if (lines !== "none" && lines !== "sections" && lines !== "all") return;
  return { collapsible, indent, bold, keepTotals, lines };
}

export function sectionKey(section: Pick<StatementSection, "id" | "name">): string {
  return section.id ?? section.name;
}

export function pivotKey(group: Pick<Extract<PivotRowMeta, { kind: "group" }>, "path">): string {
  return group.path;
}

export function executionKey(path: readonly string[]): string {
  return JSON.stringify(path);
}

export function visible({ parents, role }: NodeMeta, closed: ReadonlySet<string>, style: Style): boolean {
  if (!style.collapsible) return true;
  for (const [depth, key] of parents.entries()) {
    if (closed.has(key)) {
      return depth === parents.length - 1 && style.keepTotals && (role === "subtotal" || role === "total");
    }
  }
  return true;
}

export function changeFolds(old: ReadonlySet<string>, keys: readonly string[], close: boolean): Set<string> {
  const next = new Set(old);
  for (const key of keys) {
    if (close) next.add(key);
    else next.delete(key);
  }
  return next;
}
