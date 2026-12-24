// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Every row React draws, in order, by its symbol cell's row id.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock("./PivotRows", async (orig) => {
  const actual = await orig<typeof import("./PivotRows")>();
  return { ...actual, PivotRow: (props: Parameters<typeof actual.PivotRow>[0] & { "data-row-id"?: string }) => { drawn.push(props["data-row-id"]!); return actual.PivotRow(props); } };
});

import { TableRenderer } from "./TableRenderer";
import { tableColumns, type Row } from "../../lib/tableColumns";
import type { TableSpec } from "../../lib/types";
import { installVirtualizerDom } from "../../test/virtualizer";

installVirtualizerDom();
beforeEach(() => { vi.useFakeTimers(); drawn.length = 0; });
afterEach(() => vi.useRealTimers());

const spec = { columns: [
  { field: "symbol", renderFn: [] },
  { field: "price", renderFn: ["showCellChange", "cellOnClick"], renderFnParams: { actionType: "groupBy", groupBy: { paramName: "symbol" } } },
] } as unknown as TableSpec;
const A: Row = { symbol: "A", price: 1 }, B: Row = { symbol: "B", price: 2 }, C: Row = { symbol: "C", price: 3 };
const columns = tableColumns([A], spec);
type Props = Partial<Parameters<typeof TableRenderer>[0]>;
const grid = (rows: Row[], props: Props = {}) => <TableRenderer data={rows} spec={spec} liveColumns={columns} rowIdColumn="symbol" onStateChange={() => {}} {...props} />;
const text = () => [...document.querySelectorAll("tr[data-row-id]")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent).join(" "));

it("a tick draws the row it changed, and its flash's end draws that row alone", () => {
  const view = render(grid([A, B, C]));
  drawn.length = 0;
  view.rerender(grid([A, { ...B, price: 5 }, C]));
  expect(new Set(drawn)).toEqual(new Set(["1"]));
  expect(text()).toEqual(["A 1", "B 5", "C 3"]);
  expect(document.querySelectorAll("td[data-flash]")).toHaveLength(1);
  drawn.length = 0;
  act(() => { vi.advanceTimersByTime(300); });
  expect(drawn).toEqual(["1"]);
  expect(document.querySelectorAll("td[data-flash]")).toHaveLength(0);
});

it("a tick to a cell that does not flash is drawn", () => {
  const view = render(grid([A, B]));
  view.rerender(grid([A, { ...B, symbol: "B2" }]));
  expect(text()).toEqual(["A 1", "B2 2"]);
});

// One change a step, all else held: a second change would redraw the rows and hide a missing input.
it("a reused row still follows the click handler, sort, order, pins, hidden columns and filter row", () => {
  const rows = [A, B, C], keep = () => {}, first = vi.fn(), second = vi.fn();
  let props: Props = { onStateChange: keep, onCellClick: first, state: {} };
  const view = render(grid(rows, props));
  const step = (next: Props) => { props = { ...props, ...next, state: { ...props.state, ...next.state } }; view.rerender(grid(rows, props)); };
  const trs = () => [...document.querySelectorAll("tr[data-row-id]")];

  step({ onCellClick: second });
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);

  step({ state: { sorting: [{ id: "price", desc: true }] } });
  expect(text()).toEqual(["C 3", "B 2", "A 1"]);
  // The virtualizer measures a row by the position in its data-index.
  expect(trs().map((tr) => tr.getAttribute("data-index"))).toEqual(["0", "1", "2"]);

  step({ state: { columnOrder: ["price", "symbol"] } });
  expect(text()).toEqual(["3 C", "2 B", "1 A"]);
  step({ state: { pinned: { symbol: "right" } } });
  expect(document.querySelectorAll("tr[data-row-id] td.pin-right")).toHaveLength(3);
  step({ filterRow: true });
  expect(document.querySelectorAll("tr[data-row-id] td.filter-actions-col")).toHaveLength(3);
  step({ state: { hidden: ["price"] } });
  expect(trs().map((tr) => tr.querySelector("td")!.textContent)).toEqual(["C", "B", "A"]);
});
