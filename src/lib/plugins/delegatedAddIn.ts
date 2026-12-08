// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useMemo } from "react";
import type { ResolvedPluginWidget } from "./manifest";
import { usePluginRegistryStore } from "./registry";

export type DelegatedAddIn = {
  /** Changes when the drawing add-in does, so a renderer keyed on it remounts. */
  key: string;
  /** The installed add-in widget that handles the type, when there is one. */
  addIn?: ResolvedPluginWidget;
  /** No installed add-in handles the type. */
  missing: boolean;
};

/**
 * The installed add-in that draws a delegated native type (DELEGATED_TYPES)
 * in the native app. resolvePluginType's lookup, as selectors: the registry
 * fills at startup and on install, and the card re-renders when the add-in
 * arrives or leaves.
 */
export function useDelegatedAddIn(type: string): DelegatedAddIn {
  const handler = usePluginRegistryStore((s) => (Object.hasOwn(s.vizHandlers, type) ? s.vizHandlers[type] : undefined));
  const plugin = usePluginRegistryStore((s) => (handler ? s.plugins.find((p) => p.id === handler.pluginId) : undefined));
  return useMemo(() => {
    const widget = handler && plugin?.widgets.find((w) => w.id === handler.widgetId);
    if (!plugin || !widget) return { key: `${type}-missing`, missing: true };
    return { key: `${plugin.id}@${plugin.version}#${plugin.digest}`, addIn: { plugin, widget }, missing: false };
  }, [type, handler, plugin]);
}
