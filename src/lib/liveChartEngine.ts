// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";
import { useMemo } from "react";
import type { ResolvedPluginWidget } from "./plugins/manifest";
import { usePluginRegistryStore } from "./plugins/registry";

/**
 * What draws the Live Chart. In the native app it is the installed add-in that
 * handles `live_chart` (bdobb-kline-charts, from charting-plugins, 2026-12-06),
 * like Maps and Vega: without it the card says how to install it and draws
 * nothing. Browser mode has no plugin host and draws with Lightweight Charts.
 */
export const LIVE_CHART_TYPE = "live_chart";
export const KLINE_MISSING_MESSAGE = "Install the KLineChart add-in (bdobb-kline-charts, from charting-plugins) in Settings → Plugins to draw this chart.";
export const KLINECHART_CREDIT_URL = "https://klinecharts.com/";
export const KLINECHART_CREDIT_LABEL = "Rendered by KLineChart";

export type LiveChartEngineChoice = {
  /** Changes when the drawing add-in does, so a renderer keyed on it remounts its chart. */
  key: string;
  /** The add-in that draws the chart; absent in browser mode (Lightweight Charts) or when it is missing. */
  addIn?: ResolvedPluginWidget;
  /** The native app has no add-in for `live_chart`. */
  missing: boolean;
};

export function useLiveChartEngine(): LiveChartEngineChoice {
  // resolvePluginType's lookup, as selectors: the registry fills at startup and
  // on install, and the card re-renders when the add-in arrives or leaves.
  const handler = usePluginRegistryStore((s) => (Object.hasOwn(s.vizHandlers, LIVE_CHART_TYPE) ? s.vizHandlers[LIVE_CHART_TYPE] : undefined));
  const plugin = usePluginRegistryStore((s) => (handler ? s.plugins.find((p) => p.id === handler.pluginId) : undefined));
  return useMemo(() => {
    if (!isTauri()) return { key: "lightweight-charts", missing: false };
    const widget = handler && plugin?.widgets.find((w) => w.id === handler.widgetId);
    if (!plugin || !widget) return { key: "live-chart-missing", missing: true };
    return { key: `${plugin.id}@${plugin.version}#${plugin.digest}`, addIn: { plugin, widget }, missing: false };
  }, [handler, plugin]);
}
