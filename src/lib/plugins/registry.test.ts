// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test } from "vitest";
import type { InstalledPlugin, PluginWidgetDef } from "./manifest";
import { getPluginVizTypes, pluginArtifactBackendId, resolvePluginArtifact, resolvePluginType, usePluginRegistryStore } from "./registry";
import { buildTraitState } from "./traits";

function widget(over: Partial<PluginWidgetDef> = {}): PluginWidgetDef {
  return { id: "fig", name: "Fig", description: "", params: [], handles: [{ type: "plotly" }], permissions: [], grid: { w: 6, h: 4 }, ...over };
}
function plugin(over: Partial<InstalledPlugin> = {}): InstalledPlugin {
  return { id: "plotly", version: "1.0.0", name: "Plotly", description: "", entry: { module: "entry.js", styles: [] }, files: {}, digest: "", csp: {}, widgets: [widget()], artifacts: [], ...over };
}

beforeEach(() => usePluginRegistryStore.getState().setInstalled([]));

describe("registry", () => {
  test("resolvePluginType returns the handler for an installed type and null for an unknown one", () => {
    const p = plugin();
    usePluginRegistryStore.getState().setInstalled([p]);
    expect(resolvePluginType("plotly")).toEqual({ plugin: p, widget: p.widgets[0] });
    expect(resolvePluginType("nope")).toBeNull();
    expect(resolvePluginType(undefined)).toBeNull();
  });

  test("getPluginVizTypes reflects setInstalled", () => {
    expect(getPluginVizTypes()).toEqual(new Set());
    usePluginRegistryStore.getState().setInstalled([plugin()]);
    expect(getPluginVizTypes()).toEqual(new Set(["plotly"]));
    expect(usePluginRegistryStore.getState().vizHandlers).toEqual({ plotly: { pluginId: "plotly", widgetId: "fig" } });
  });

  test("a native type is never resolved to a plugin", () => {
    usePluginRegistryStore.getState().setInstalled([plugin({ widgets: [widget({ handles: [{ type: "chart" }, { type: "table" }] })] })]);
    expect(resolvePluginType("chart")).toBeNull();
    expect(resolvePluginType("table")).toBeNull();
    expect(getPluginVizTypes()).toEqual(new Set());
  });

  test("resolvePluginArtifact answers the widget a plugin declares for an artifact type, else null", () => {
    const p = plugin({ artifacts: [{ type: "arts_chart_snapshot", widget: "fig" }] });
    usePluginRegistryStore.getState().setInstalled([p]);
    expect(resolvePluginArtifact("arts_chart_snapshot")).toEqual({ plugin: p, widget: p.widgets[0] });
    expect(resolvePluginArtifact("nope")).toBeNull();
    expect(resolvePluginArtifact(undefined)).toBeNull();
  });

  test("a tie between two installed plugins resolves to the first, as widget types do", () => {
    const a = plugin({ id: "a", artifacts: [{ type: "x", widget: "fig" }] });
    const b = plugin({ id: "b", artifacts: [{ type: "x", widget: "fig" }] });
    usePluginRegistryStore.getState().setInstalled([a, b]);
    expect(resolvePluginArtifact("x")!.plugin.id).toBe("a");
  });

  test("pluginArtifactBackendId returns the first registry widget whose type the plugin handles", () => {
    const p = plugin();
    const widgets = [
      { type: "chart", backendId: "b0" },
      { type: "plotly", backendId: "b1" },
      { type: "plotly", backendId: "b2" },
    ];
    expect(pluginArtifactBackendId(p, widgets)).toBe("b1");
    expect(pluginArtifactBackendId(p, [{ type: "chart", backendId: "b0" }])).toBeUndefined();
  });
});

describe("buildTraitState", () => {
  const base = {
    data: [1],
    params: { filter: "x", other: "y" },
    theme: { mode: "dark" },
    config: { k: 1 },
    state: { s: 2 },
    capabilities: ["core:ui:notify"],
  };

  test("with no model.traits the six base traits pass through, none writable", () => {
    expect(buildTraitState(widget(), base)).toEqual({ state: base, writable: [] });
  });

  test("a param:filter binding maps to params.filter and readwrite marks it writable", () => {
    const w = widget({
      model: {
        traits: {
          filter: { bind: "param:filter", access: "readwrite" },
          k: { bind: "config:k", access: "read" },
          rows: { bind: "data", access: "read" },
          look: { bind: "theme", access: "readwrite" },
        },
      },
    });
    expect(buildTraitState({ ...w, permissions: ["core:params:write"] }, base)).toEqual({
      state: { filter: "x", k: 1, rows: [1], look: { mode: "dark" } },
      writable: ["filter"],
    });
  });

  // As upstream's bindingsOf: a params binding is writable only with core:params:write.
  test("params and param:<name> bindings stay read-only without core:params:write", () => {
    const w = widget({
      model: { traits: { all: { bind: "params", access: "readwrite" }, one: { bind: "param:filter", access: "readwrite" }, s: { bind: "state", access: "readwrite" } } },
    });
    expect(buildTraitState({ ...w, permissions: [] }, base).writable).toEqual(["s"]);
    expect(buildTraitState({ ...w, permissions: ["core:params:write"] }, base).writable).toEqual(["all", "one", "s"]);
  });
});
