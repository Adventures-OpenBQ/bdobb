// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test } from "vitest";
import type { InstalledPlugin, PluginWidgetDef } from "./manifest";
import * as registry from "./registry";
import { getPluginVizTypes, resolvePluginType, usePluginRegistryStore } from "./registry";
import { buildTraitState } from "./traits";

function widget(over: Partial<PluginWidgetDef> = {}): PluginWidgetDef {
  return { id: "fig", name: "Fig", description: "", params: [], handles: [{ type: "plotly" }], permissions: [], grid: { w: 6, h: 4 }, ...over };
}
function plugin(over: Partial<InstalledPlugin> = {}): InstalledPlugin {
  return { id: "plotly", version: "1.0.0", name: "Plotly", description: "", entry: { module: "entry.js", styles: [] }, files: {}, digest: "", csp: {}, widgets: [widget()], ...over };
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

  test("there is no plugin artifact surface", () => {
    expect(Object.keys(registry).sort()).toEqual(["getPluginVizTypes", "resolvePluginType", "usePluginRegistryStore"]);
    expect("artifactHandlers" in usePluginRegistryStore.getState()).toBe(false);
  });

  test("a delegated native type resolves to the add-in that claims it", () => {
    const p = plugin({ id: "bdobb-vega", widgets: [widget({ id: "vega", handles: [{ type: "chart-vegalite" }] })] });
    usePluginRegistryStore.getState().setInstalled([p]);
    expect(resolvePluginType("chart-vegalite")).toEqual({ plugin: p, widget: p.widgets[0] });
  });
});

describe("buildTraitState", () => {
  const base = {
    data: [1],
    widgetData: { map: { latitude: "lat", longitude: "lon" } },
    definition: { latitude: "lat", longitude: "lon" },
    params: { filter: "x", other: "y" },
    theme: { mode: "dark" },
    config: { k: 1 },
    state: { s: 2 },
    capabilities: ["core:ui:notify"],
  };

  test("with no model.traits the base traits pass through, none writable", () => {
    expect(buildTraitState(widget(), base)).toEqual({ state: base, writable: [] });
  });

  test("widget metadata is readable but cannot be granted write access", () => {
    const w = widget({ model: { traits: { mapping: { bind: "widgetData", access: "readwrite" } } } });
    expect(buildTraitState(w, base)).toEqual({ state: { mapping: base.widgetData }, writable: [] });
  });

  test("parameter and state bindings require independent grants while config retains its access", () => {
    const w = widget({ model: { traits: {
      all: { bind: "params", access: "readwrite" },
      filter: { bind: "param:filter", access: "readwrite" },
      readonly: { bind: "param:other", access: "read" },
      state: { bind: "state", access: "readwrite" },
      settings: { bind: "config", access: "readwrite" },
      setting: { bind: "config:k", access: "readwrite" },
    } } });
    const denied = buildTraitState({ ...w, permissions: ["core:data:read"] }, base);
    expect(denied.state).toMatchObject({ all: base.params, filter: "x" });
    expect(denied.state.state).toEqual(base.state);
    expect(denied.writable).toEqual(["settings", "setting"]);
    expect(buildTraitState({ ...w, permissions: ["core:params:write"] }, base).writable)
      .toEqual(["all", "filter", "settings", "setting"]);
    expect(buildTraitState({ ...w, permissions: ["core:state:write"] }, base).writable)
      .toEqual(["state", "settings", "setting"]);
    expect(buildTraitState({ ...w, permissions: ["core:params:write", "core:state:write"] }, base).writable)
      .toEqual(["all", "filter", "state", "settings", "setting"]);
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
    expect(buildTraitState({ ...w, permissions: ["core:state:write"] }, base).writable).toEqual(["s"]);
    expect(buildTraitState({ ...w, permissions: ["core:params:write", "core:state:write"] }, base).writable).toEqual(["all", "one", "s"]);
  });

  // As upstream's bindingsOf: a state binding is writable only with core:state:write.
  test("a state binding stays read-only without core:state:write", () => {
    const w = widget({ model: { traits: { s: { bind: "state", access: "readwrite" } } } });
    expect(buildTraitState({ ...w, permissions: [] }, base).writable).toEqual([]);
    expect(buildTraitState({ ...w, permissions: ["core:state:write"] }, base).writable).toEqual(["s"]);
  });
});
