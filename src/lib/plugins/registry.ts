// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Which installed plugin draws which widget type. A native renderer always wins: RENDERED_TYPES never resolve.
import { create } from "zustand";
import { RENDERED_TYPES } from "../widgetTypes";
import type { InstalledPlugin, ResolvedPluginWidget } from "./manifest";

type RegistryState = {
  plugins: InstalledPlugin[];
  vizHandlers: Record<string, { pluginId: string; widgetId: string }>;
  artifactHandlers: Record<string, { pluginId: string; widgetId: string }>;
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

function artifactsOf(plugins: InstalledPlugin[]): RegistryState["artifactHandlers"] {
  const handlers: RegistryState["artifactHandlers"] = {};
  for (const plugin of plugins)
    for (const { type, widget } of plugin.artifacts) if (!(type in handlers)) handlers[type] = { pluginId: plugin.id, widgetId: widget };
  return handlers;
}

export const usePluginRegistryStore = create<RegistryState>((set) => ({
  plugins: [],
  vizHandlers: {},
  artifactHandlers: {},
  setInstalled: (plugins) => set({ plugins, vizHandlers: handlersOf(plugins), artifactHandlers: artifactsOf(plugins) }),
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

export function resolvePluginArtifact(type: string | undefined): ResolvedPluginWidget | null {
  if (!type) return null;
  const { plugins, artifactHandlers } = usePluginRegistryStore.getState();
  const handler = Object.hasOwn(artifactHandlers, type) ? artifactHandlers[type] : undefined;
  const plugin = handler && plugins.find((p) => p.id === handler.pluginId);
  const widget = plugin?.widgets.find((w) => w.id === handler!.widgetId);
  return plugin && widget ? { plugin, widget } : null;
}

export function pluginArtifactBackendId(plugin: InstalledPlugin, widgets: readonly { type: string; backendId: string }[]): string | undefined {
  const handled = new Set(plugin.widgets.flatMap((w) => w.handles.map((h) => h.type)));
  return widgets.find((w) => handled.has(w.type))?.backendId;
}
