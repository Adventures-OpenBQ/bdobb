// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An AG Grid backend source on another tab runs headless (BackendSourceRunner).
 * Its linked children must get the TRANSLATED rows and the carried starting
 * pivot/sorting its card would hand over -- not the raw AG envelope -- and an
 * unmappable AG response must feed the store nothing.
 */
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: globalThis.fetch }));
vi.mock("../lib/plotly", () => ({ renderPlot: () => Promise.resolve(), purgePlot: () => {}, REGISTERED_TRACE_TYPES: new Set(["scatter"]) }));
vi.mock("react-grid-layout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, WidthProvider: (C: unknown) => C }));
import { DashboardGrid } from "./DashboardGrid";
import { TableExecutionRuntime } from "./TableExecutionRuntime";
import { __resetStatementYearEndsForTests } from "../hooks/useStatementYearEnds";
import { tableExecutionStore } from "../stores/tableExecutionStore";
import { useBackendsStore } from "../stores/backendsStore";
import { useDashboardStore } from "../stores/dashboardStore";
import { useWidgetRegistryStore } from "../stores/widgetRegistryStore";
import { backend, card as makeCard, widget as makeWidget } from "../test/fixtures";
import { startMockServer } from "../test/mockServer";
import { Boundary } from "../test/tableWorkerBoundary";

afterEach(() => __resetStatementYearEndsForTests());

/** Render a linked table on tab A whose AG source lives (unmounted) on tab B, and
 * return every setBackendRows call the headless runner made for that source. */
async function fedCalls(response: unknown) {
  vi.stubGlobal("Worker", Boundary);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const s = await startMockServer({ "/grid": response });
  const spy = vi.spyOn(tableExecutionStore, "setBackendRows");
  const view = render(<></>);
  try {
    useBackendsStore.setState({ backends: [backend({ baseUrl: s.url })], statuses: { b1: "online" } });
    useWidgetRegistryStore.getState().seedBuiltins();
    useWidgetRegistryStore.setState((st) => ({ widgets: [...st.widgets, makeWidget({ id: "ag", type: "aggrid-table", endpoint: "grid", params: [] as never })] }));
    const source = makeCard({ id: "src", widgetId: "ag", params: {} });
    const child = makeCard({ id: "child", widgetId: "linked_table", backendId: "builtin", linkedSource: { kind: "widget", sourceWidgetId: "src" } });
    const tabs = [{ id: "a", name: "A", cards: [child] }, { id: "b", name: "B", cards: [source] }];
    useDashboardStore.setState({ dashboards: [{ id: "d1", name: "Main", tabs }], activeId: "d1", activeTabId: "a" });
    view.rerender(<><TableExecutionRuntime /><DashboardGrid onOpenLibrary={() => {}} /></>);
    // The headless runner fetches then feeds; wait for the fetch to settle.
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    return spy.mock.calls.filter((c) => c[0].dashboardId === "d1" && c[0].cardId === "src");
  } finally { view.unmount(); spy.mockRestore(); tableExecutionStore.disposeDashboard("d1"); vi.unstubAllGlobals(); await s.close(); }
}

describe("off-tab AG Grid backend source", () => {
  it("feeds its linked table the translated rows and the carried pivot/sorting", async () => {
    const calls = await fedCalls({
      columnDefs: [{ field: "region", rowGroup: true }, { field: "revenue", aggFunc: "sum", sort: "desc" }],
      rowData: [{ region: "APAC", revenue: 100 }, { region: "EMEA", revenue: 50 }],
    });
    const ready = calls.find((c) => Array.isArray(c[1]));
    expect(ready).toBeDefined();
    // Translated rows (rowData), not the AG envelope object.
    expect(ready![1]).toEqual([{ region: "APAC", revenue: 100 }, { region: "EMEA", revenue: 50 }]);
    // The carried starting arrangement: spec, pivot and sorting (4th argument).
    const defaults = ready![3] as { spec?: { columns: { field: string }[] }; pivot?: { grouping: string[] }; sorting?: { id: string; desc: boolean }[] };
    expect(defaults?.spec?.columns.map((col) => col.field)).toEqual(["region", "revenue"]);
    expect(defaults?.pivot?.grouping).toEqual(["region"]);
    expect(defaults?.sorting).toEqual([{ id: "revenue", desc: true }]);
  });

  it("feeds no ROWS for an unmappable AG response", async () => {
    const calls = await fedCalls({ not: "a grid" });
    // No rows (or envelope) fed; an Error is a different outcome, not a row feed.
    expect(calls.filter((c) => c[1] !== null && !(c[1] instanceof Error))).toHaveLength(0);
  });

  it("propagates a failed AG source as an Error (even though its response does not translate)", async () => {
    const calls = await fedCalls({ __status: 500 });
    expect(calls.some((c) => c[1] instanceof Error)).toBe(true);
  });
});
