// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from "vitest";
import { changeFolds, executionKey, parseStyle, pivotKey, sectionKey, statementStyle, visible } from "./policy";
it("retains direct summaries and independent duplicate labels", () => {
  const s = statementStyle
  expect(s).toEqual({collapsible:true,indent:true,bold:true,keepTotals:true,lines:"sections"})
  const closed = changeFolds(new Set(["other"]), ["a"], true)
  const line = {key:"profit",parents:["a"],role:"subtotal"} as const
  const row = {...line,parents:["a"]}
  expect(visible(row,closed,s)).toBe(true)
  expect(visible({...row,role:"detail"},closed,s)).toBe(false)
  expect(visible({...row,parents:["a","child"]},closed,s)).toBe(false)
  expect(visible({...row,parents:["b"],role:"detail"},closed,s)).toBe(true)
  expect(visible(row,closed,{...s,keepTotals:false})).toBe(false)
  expect(changeFolds(closed,["a"],false)).toEqual(new Set(["other"]))
  expect(parseStyle({...s,lines:"dotted"})).toBeUndefined()
})

it("keys folds by source identity, including the full execution path", () => {
  expect(sectionKey({ id: "s", name: "Renamed" })).toBe("s");
  expect(sectionKey({ name: "Legacy" })).toBe("Legacy");
  expect(pivotKey({ path: "a\u001fb" })).toBe("a\u001fb");
  const a = executionKey(["a", "Profit"]);
  const b = executionKey(["b", "Profit"]);
  expect(a).toBe('["a","Profit"]');
  expect(a).not.toBe(executionKey(["a,Profit"]));
  const closed = changeFolds(new Set(), [a, b, "parent"], true);
  const reopened = changeFolds(closed, ["parent", b], false);
  expect(reopened).toEqual(new Set([a]));
  expect(closed).toEqual(new Set([a, b, "parent"]));
});

it("keeps headings and grand totals outside the fold and respects nested folds", () => {
  const closed = new Set(["a", "child"]);
  const heading = { key: "a", parents: [], role: "group" as const };
  expect(visible(heading, closed, statementStyle)).toBe(true);
  expect(visible({ ...heading, role: "grand" }, closed, statementStyle)).toBe(true);
  expect(visible({ ...heading, key: "child", parents: ["a"] }, closed, statementStyle)).toBe(false);
  const total = { key: "t", parents: ["a", "child"], role: "total" as const };
  expect(visible(total, closed, statementStyle)).toBe(false);
  expect(visible(total, new Set(["child"]), statementStyle)).toBe(true);
  expect(visible({ ...total, role: "detail" }, closed, { ...statementStyle, collapsible: false })).toBe(true);
});

it("accepts only complete styles with known fields and exact types", () => {
  const custom = { collapsible: false, indent: false, bold: false, keepTotals: false, lines: "none" };
  for (const lines of ["all", "none", "sections"]) {
    expect(parseStyle({ ...custom, lines })).toEqual({ ...custom, lines });
  }
  for (const key of Object.keys(custom)) {
    const partial = { ...custom } as Record<string, unknown>;
    delete partial[key];
    expect(parseStyle(partial)).toBeUndefined();
    expect(parseStyle({ ...custom, [key]: 1 })).toBeUndefined();
  }
  for (const bad of [null, undefined, [], "Statement", { ...custom, extra: true }]) {
    expect(parseStyle(bad)).toBeUndefined();
  }
});
