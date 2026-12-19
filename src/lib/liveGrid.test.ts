// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from "vitest";
import { LiveGrid } from "./liveGrid";

it("keeps snapshot order, typed keys and untouched rows, and only publishes changed fields", () => {
  const grid = new LiveGrid("key", { columns: [] });
  const original = [{ key: "1", price: 4 }, { key: 1, price: 5 }];
  const first = grid.finishSnapshot(original)!;
  grid.enqueue([{ key: 1, price: 7 }, { key: 1, price: 6 }]);
  const changed = grid.flush()!;
  expect(changed.columns).toBe(first.columns);
  expect(changed.rows[0]).toBe(first.rows[0]);
  expect(changed.rows[1]).toEqual({ key: 1, price: 6 });
  expect(first.rows[1].price).toBe(5);
  grid.enqueue({ key: 1, price: 6 });
  expect(grid.flush()).toBeUndefined();
  grid.enqueue({ key: "extra", price: 9 });
  grid.enqueue({ key: "extra", high: 10 });
  const more = grid.flush()!;
  expect(more.rows[2]).toEqual({ key: "extra", price: 9, high: 10 });
  expect(more.columns.map((c) => c.field)).toEqual(["key", "price", "high"]);
});

it("ignores malformed frames and IDs inherited from Object.prototype", () => {
  const grid = new LiveGrid("constructor");
  grid.enqueue({ price: 3 });
  grid.enqueue([{ constructor: "new" }, null]);
  expect(grid.flush()).toBeUndefined();
});

it("replaces the index on refresh and reapplies only ticks since the request", () => {
  const grid = new LiveGrid("key");
  grid.finishSnapshot([{ key: "a" }, { key: "b" }]);
  grid.enqueue({ key: "a", stale: 12 });
  grid.startSnapshot();
  grid.enqueue({ key: "b", price: 3 });
  grid.flush();
  grid.enqueue({ key: "c", price: 5 });
  expect(grid.finishSnapshot([{ key: "b", price: 2, high: 4 }])?.rows)
    .toEqual([{ key: "b", price: 3, high: 4 }, { key: "c", price: 5 }]);
  grid.enqueue({ key: "b", price: 4 });
  expect(grid.flush()?.rows[0]).toEqual({ key: "b", price: 4, high: 4 });
});
