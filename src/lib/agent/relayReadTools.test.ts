// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { Dashboard, DashboardCard, WidgetDef } from "../types";
import { RELAY_READ_TOOLS, runRelayReadTool, type ReadDeps } from "./relayReadTools";

const widget = (id: string, extra: Partial<WidgetDef> = {}): WidgetDef =>
  ({ id, name: `Widget ${id}`, description: "", endpoint: `/${id}`, params: [{ paramName: "symbol", value: "AAPL" }], ...extra }) as unknown as WidgetDef;
const card = (id: string, widgetId: string, extra: Partial<DashboardCard> = {}): DashboardCard =>
  ({ id, widgetId, backendId: "b1", params: {}, layout: { x: 0, y: 0, w: 4, h: 3 }, ...extra }) as DashboardCard;

const macro: Dashboard = {
  id: "d1",
  name: "Macro",
  tabs: [
    { id: "t1", name: "Overview", cards: [card("c1", "prices", { params: { symbol: "MSFT" }, title: "My prices" }), card("c2", "gone"), card("c3", "keys", { backendId: "kb" })] },
    { id: "t2", name: "Rates", cards: [card("c4", "prices", { layout: { x: 2, y: 5, w: 6, h: 4 } })] },
  ],
};
const other: Dashboard = { id: "d2", name: "Equities", tabs: [{ id: "t3", name: "Tab 1", cards: [] }] };

const deps = (activeId: string | null = "d1"): ReadDeps => ({
  dashboards: [macro, other],
  activeId,
  // A widget knows its backend: the off-limits rule reads it from there.
  findWidget: (backendId, widgetId) => (widgetId === "gone" ? undefined : widget(widgetId, { backendId } as Partial<WidgetDef>)),
  backendName: (id) => (id === "b1" ? "OpenBQ" : undefined),
  keyMaintBackends: new Set(["kb"]),
});

describe("the reading tools' declarations", () => {
  it("are list_dashboards and get_dashboard, each with an object schema", () => {
    expect(RELAY_READ_TOOLS.map((t) => t.name)).toEqual(["list_dashboards", "get_dashboard"]);
    for (const t of RELAY_READ_TOOLS) expect(t.inputSchema.type).toBe("object");
  });
});

describe("list_dashboards", () => {
  it("names every dashboard with its tabs, counting only cards an agent may see, and says which is on screen", () => {
    expect(runRelayReadTool("list_dashboards", {}, deps())).toEqual({
      on_screen: "Macro",
      dashboards: [
        { name: "Macro", tabs: [{ tab_id: "t1", name: "Overview", cards: 1 }, { tab_id: "t2", name: "Rates", cards: 1 }] },
        { name: "Equities", tabs: [{ tab_id: "t3", name: "Tab 1", cards: 0 }] },
      ],
    });
  });

  it("says null when nothing is on screen", () => {
    expect(runRelayReadTool("list_dashboards", {}, deps(null))).toMatchObject({ on_screen: null });
  });
});

describe("get_dashboard", () => {
  it("reads the dashboard on screen: card ids, titles, widgets, backend names, effective params and layout", () => {
    expect(runRelayReadTool("get_dashboard", {}, deps())).toEqual({
      name: "Macro",
      on_screen: true,
      tabs: [
        {
          tab_id: "t1",
          name: "Overview",
          cards: [{ card_id: "c1", title: "My prices", widget_id: "prices", widget_name: "Widget prices", backend: "OpenBQ", params: { symbol: "MSFT" }, layout: { x: 0, y: 0, w: 4, h: 3 } }],
        },
        {
          tab_id: "t2",
          name: "Rates",
          cards: [{ card_id: "c4", title: "Widget prices", widget_id: "prices", widget_name: "Widget prices", backend: "OpenBQ", params: { symbol: "AAPL" }, layout: { x: 2, y: 5, w: 6, h: 4 } }],
        },
      ],
    });
  });

  it("leaves out a card whose widget is gone and a card on a key-maintenance backend", () => {
    const ids = JSON.stringify(runRelayReadTool("get_dashboard", {}, deps()));
    expect(ids).not.toContain("c2");
    expect(ids).not.toContain("c3");
  });

  it("finds a dashboard by name, exactly first and then without regard to case", () => {
    expect(runRelayReadTool("get_dashboard", { dashboard_name: "Equities" }, deps())).toMatchObject({ name: "Equities", on_screen: false });
    expect(runRelayReadTool("get_dashboard", { dashboard_name: " equities " }, deps())).toMatchObject({ name: "Equities" });
  });

  it("refuses an unknown name, and a missing one with nothing on screen, listing the names there are", () => {
    expect(runRelayReadTool("get_dashboard", { dashboard_name: "Nope" }, deps())).toEqual({ error: { code: "UNKNOWN_DASHBOARD", message: "no dashboard is named Nope" }, dashboards: ["Macro", "Equities"] });
    expect(runRelayReadTool("get_dashboard", {}, deps(null))).toMatchObject({ error: { code: "NO_DASHBOARD" }, dashboards: ["Macro", "Equities"] });
  });
});

describe("any other name", () => {
  it("is not this module's to answer", () => {
    expect(runRelayReadTool("add_widget", {}, deps())).toBeNull();
  });
});
