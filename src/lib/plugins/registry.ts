// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Which installed plugin draws which widget type. A native renderer wins: RENDERED_TYPES never resolve, except the
// DELEGATED_TYPES an add-in may claim (WidgetCard asks for those by name where the add-in host runs).
import { create } from "zustand";
import { DELEGATED_TYPES, RENDERED_TYPES } from "../widgetTypes";
import type { InstalledPlugin, ResolvedPluginWidget } from "./manifest";

const claimable = (type: string) => !RENDERED_TYPES.has(type) || DELEGATED_TYPES.has(type);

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
        if (claimable(type) && !(type in handlers)) handlers[type] = { pluginId: plugin.id, widgetId: widget.id };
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
  if (!type || !claimable(type)) return null;
  const { plugins, vizHandlers } = usePluginRegistryStore.getState();
  const handler = Object.hasOwn(vizHandlers, type) ? vizHandlers[type] : undefined;
  const plugin = handler && plugins.find((p) => p.id === handler.pluginId);
  const widget = plugin?.widgets.find((w) => w.id === handler!.widgetId);
  return plugin && widget ? { plugin, widget } : null;
}
