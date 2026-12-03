// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Which installed plugin draws which widget type. A native renderer always wins: RENDERED_TYPES never resolve.
import { create } from "zustand";
import { RENDERED_TYPES } from "../widgetTypes";

// Minimal shapes; Task 6 moves the canonical types to manifest.ts.
export type TraitBinding = { bind: string; access: "read" | "readwrite" };
export type PluginWidgetDef = {
  id: string;
  handles: { type: string }[];
  permissions: string[];
  settings?: unknown;
  model?: { traits: Record<string, TraitBinding> };
  grid: { w: number; h: number; minW?: number; minH?: number };
};
export type InstalledPlugin = {
  id: string;
  version: string;
  entry: { module: string; styles: string[] };
  files: Record<string, { size: number; sha256: string }>;
  widgets: PluginWidgetDef[];
};
export type ResolvedPluginWidget = { plugin: InstalledPlugin; widget: PluginWidgetDef };

type RegistryState = {
  plugins: InstalledPlugin[];
  vizHandlers: Record<string, { pluginId: string; widgetId: string }>;
  setInstalled(plugins: InstalledPlugin[]): void;
};

function handlersOf(plugins: InstalledPlugin[]): RegistryState["vizHandlers"] {
  const handlers: RegistryState["vizHandlers"] = {};
  for (const plugin of plugins)
    for (const widget of plugin.widgets)
      for (const { type } of widget.handles)
        if (!RENDERED_TYPES.has(type) && !(type in handlers)) handlers[type] = { pluginId: plugin.id, widgetId: widget.id };
  return handlers;
}

export const usePluginRegistryStore = create<RegistryState>((set) => ({
  plugins: [],
  vizHandlers: {},
  setInstalled: (plugins) => set({ plugins, vizHandlers: handlersOf(plugins) }),
}));

export function getPluginVizTypes(): Set<string> {
  return new Set(Object.keys(usePluginRegistryStore.getState().vizHandlers));
}

export function resolvePluginType(type: string | undefined): ResolvedPluginWidget | null {
  if (!type || RENDERED_TYPES.has(type)) return null;
  const { plugins, vizHandlers } = usePluginRegistryStore.getState();
  const handler = Object.hasOwn(vizHandlers, type) ? vizHandlers[type] : undefined;
  const plugin = handler && plugins.find((p) => p.id === handler.pluginId);
  const widget = plugin?.widgets.find((w) => w.id === handler!.widgetId);
  return plugin && widget ? { plugin, widget } : null;
}
