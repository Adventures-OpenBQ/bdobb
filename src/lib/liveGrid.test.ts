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


it("retains the HTTP floor across repeated subscription pruning while retiring queued and streamed-only rows", () => {
  const grid = new LiveGrid("symbol", undefined, String);
  grid.startSnapshot();
  grid.finishSnapshot([{ symbol: "AAPL", price: 100 }, { symbol: "MSFT", price: 200 }]);
  grid.enqueue([{ symbol: "AAPL", price: 105 }, { symbol: "NVDA", price: 300 }]);
  grid.flush();
  expect(grid.pruneUpdates(id => id === "MSFT")?.rows).toEqual([{ symbol: "AAPL", price: 100 }, { symbol: "MSFT", price: 200 }]);
  grid.enqueue({ symbol: "AAPL", price: 107 });
  grid.flush();
  expect(grid.pruneUpdates(id => id === "MSFT")?.rows).toEqual([{ symbol: "AAPL", price: 100 }, { symbol: "MSFT", price: 200 }]);
  grid.enqueue({ symbol: "NVDA", price: 301 });
  grid.pruneUpdates(id => id === "MSFT");
  expect(grid.flush()).toBeUndefined();
});

it("updates presentation metadata without losing queued fields or newer in-flight ticks", () => {
  const grid = new LiveGrid("symbol", undefined, String);
  grid.startSnapshot(); grid.finishSnapshot([{ symbol: "AAPL", price: 100, high: 110 }]);
  grid.enqueue({ symbol: "AAPL", price: 105 });
  grid.updateSpec({ columns: [{ field: "price", headerName: "Latest" }] });
  expect(grid.flush()?.rows).toEqual([{ symbol: "AAPL", price: 105, high: 110 }]);
  grid.startSnapshot(); grid.enqueue({ symbol: "AAPL", price: 106 });
  grid.updateSpec({ columns: [{ field: "price", headerName: "Quote" }] });
  expect(grid.finishSnapshot([{ symbol: "AAPL", price: 99, high: 120 }])?.rows).toEqual([{ symbol: "AAPL", price: 106, high: 120 }]);
});
