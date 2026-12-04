// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeEach, describe, expect, it } from "vitest";
import { importApps, pinResolvedBackends, UNRESOLVED_BACKEND_ID } from "./appsJson";
import { widget as baseWidget } from "../test/fixtures";
import type { Dashboard, DashboardCard, WidgetDef } from "./types";
import { RENAMED_WIDGET_IDS, renamedWidgetId } from "./widgetIdRenames";
import { useWidgetRegistryStore } from "../stores/widgetRegistryStore";

const OLD = "tmx_equity_quote_tmx_obb";
const NEW = "equity_price_quote_tmx_obb";

function widget(backendId: string, id: string): WidgetDef {
  return baseWidget({ id, backendId, name: id, params: [{ paramName: "symbol" }, { paramName: "provider" }] });
}

function card(widgetId: string, backendId = "odp"): DashboardCard {
  return { id: "c1", widgetId, backendId, params: { symbol: "RY" }, layout: { x: 0, y: 0, w: 20, h: 9 } };
}

function dashboard(c: DashboardCard): Dashboard {
  return { id: "d1", name: "TMX", tabs: [{ id: "t1", name: "Main", cards: [c] }] };
}

describe("the renamed-widget table", () => {
  it("holds openbq-docker's 166 renames, each to a different, standard-route id", () => {
    expect(Object.keys(RENAMED_WIDGET_IDS)).toHaveLength(166);
    for (const [from, to] of Object.entries(RENAMED_WIDGET_IDS)) {
      expect(to).not.toBe(from);
      expect(to.endsWith("_obb")).toBe(true);
      expect(RENAMED_WIDGET_IDS[to]).toBeUndefined(); // no chains
    }
    expect(renamedWidgetId(OLD)).toBe(NEW);
    expect(renamedWidgetId(NEW)).toBeUndefined();
    expect(renamedWidgetId("toString")).toBeUndefined(); // own keys only
  });

  it("leaves out the widgets openbq-docker keeps under their old ids", () => {
    for (const kept of ["tmx_equity_historical_tmx_obb", "usda_psd_report_custom_obb", "sec_equity_ftd_sec_obb",
      "tmx_fixedincome_trades_tmx_obb", "tmx_index_info_tmx_obb"]) {
      expect(renamedWidgetId(kept)).toBeUndefined();
    }
  });
});

describe("a saved card naming an old id", () => {
  beforeEach(() => {
    useWidgetRegistryStore.setState({ widgets: [widget("odp", NEW), widget("other", OLD)], apps: [] });
  });

  it("finds the renamed widget on its own backend", () => {
    expect(useWidgetRegistryStore.getState().find("odp", OLD)?.id).toBe(NEW);
  });

  it("keeps the old widget where a backend still serves it", () => {
    expect(useWidgetRegistryStore.getState().find("other", OLD)?.id).toBe(OLD);
  });

  it("takes the new id on the next save, and only then", () => {
    const registry = useWidgetRegistryStore.getState().widgets;
    expect(pinResolvedBackends(dashboard(card(OLD)), registry).tabs[0].cards[0]).toMatchObject({
      widgetId: NEW,
      backendId: "odp",
      params: { symbol: "RY" },
    });
    // A backend still serving the old id keeps the card as it is, the same object.
    const unchanged = dashboard(card(OLD, "other"));
    expect(pinResolvedBackends(unchanged, registry)).toBe(unchanged);
  });

  it("resolves an unresolved card to the backend serving the new id", () => {
    const pinned = pinResolvedBackends(dashboard(card(OLD, UNRESOLVED_BACKEND_ID)), [widget("odp", NEW)]);
    expect(pinned.tabs[0].cards[0]).toMatchObject({ widgetId: NEW, backendId: "odp" });
  });
});

describe("importing an app that names old ids", () => {
  const app = {
    name: "TMX",
    tabs: {
      t1: {
        name: "Main",
        layout: [{ i: OLD, x: 0, y: 0, w: 20, h: 9, state: { params: { symbol: "RY" } } }],
      },
    },
    groups: [{ name: "Ticker", type: "param", paramName: "symbol", defaultValue: "RY", widgetIds: [OLD] }],
  };

  it("binds each card to the renamed widget and keeps its groups", () => {
    const { dashboards, unresolved } = importApps([app], [widget("odp", NEW)]);
    const imported = dashboards[0];
    expect(unresolved).toBe(0);
    expect(imported.tabs[0].cards[0]).toMatchObject({ widgetId: NEW, backendId: "odp" });
    // The file's group lists the old id; the renamed card is still its member.
    const group = imported.groups?.find((g) => g.name === "Ticker");
    expect(group).toBeDefined();
    expect(imported.tabs[0].cards[0].bindings).toEqual([{ groupId: group!.id, paramName: "symbol" }]);
  });

  it("keeps the old id where a backend still serves it", () => {
    const { dashboards } = importApps([app], [widget("old", OLD), widget("odp", NEW)]);
    expect(dashboards[0].tabs[0].cards[0]).toMatchObject({ widgetId: OLD, backendId: "old" });
  });
  it("keeps an old-id group away from a distinct new-id card when both ids are served", () => {
    const mixed = { ...app, tabs: { t1: { ...app.tabs.t1, layout: [app.tabs.t1.layout[0], { ...app.tabs.t1.layout[0], i: NEW, x: 20 }] } } };
    const { dashboards } = importApps([mixed], [widget("odp", OLD), widget("odp", NEW)]);
    const cards = dashboards[0].tabs[0].cards;
    expect(cards[0].bindings).toHaveLength(1);
    expect(cards[1].bindings ?? []).toEqual([]);
  });

  it("retains the original group on an unresolved old-id card", () => {
    const { dashboards } = importApps([app], []);
    expect(dashboards[0].tabs[0].cards[0]).toMatchObject({ widgetId: OLD, backendId: UNRESOLVED_BACKEND_ID });
    expect(dashboards[0].tabs[0].cards[0].bindings).toHaveLength(1);
  });

});
