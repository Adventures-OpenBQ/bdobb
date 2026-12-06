// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";
import { useMemo } from "react";
import { useSettingsStore } from "../stores/settingsStore";
import type { ResolvedPluginWidget } from "./plugins/manifest";
import { usePluginRegistryStore } from "./plugins/registry";

/**
 * Which engine draws the Live Chart (v10 KLineChart add-in staging,
 * 2026-12-06). Settings ▸ Layout ▸ Live Chart engine chooses; KLineChart is an
 * installed add-in (plugins/kline-charts), like Maps, so it can be absent:
 * then the card says how to install it and draws nothing, as Maps cards do.
 * Browser mode has no plugin host and always draws with Lightweight Charts.
 */
export const KLINE_LIVE_CHART_TYPE = "kline-live-chart";
export const KLINE_MISSING_MESSAGE = "Install the KLineChart add-in in Settings → Plugins to draw this chart.";
export const KLINECHART_CREDIT_URL = "https://klinecharts.com/";
export const KLINECHART_CREDIT_LABEL = "Rendered by KLineChart";

export type LiveChartEngineChoice = {
  /** Changes when the drawing engine does, so a renderer keyed on it remounts its chart. */
  key: string;
  /** The add-in that draws the chart; absent means Lightweight Charts. */
  addIn?: ResolvedPluginWidget;
  /** KLineChart was chosen in the native app and its add-in is not installed. */
  missing: boolean;
};

export function useLiveChartEngine(): LiveChartEngineChoice {
  const engine = useSettingsStore((s) => s.settings.liveChartEngine);
  // resolvePluginType's lookup, as selectors: the registry fills at startup and
  // on install, and the card re-renders when the add-in arrives or leaves.
  const handler = usePluginRegistryStore((s) => (Object.hasOwn(s.vizHandlers, KLINE_LIVE_CHART_TYPE) ? s.vizHandlers[KLINE_LIVE_CHART_TYPE] : undefined));
  const plugin = usePluginRegistryStore((s) => (handler ? s.plugins.find((p) => p.id === handler.pluginId) : undefined));
  return useMemo(() => {
    if (engine !== "klinecharts" || !isTauri()) return { key: "lightweight-charts", missing: false };
    const widget = handler && plugin?.widgets.find((w) => w.id === handler.widgetId);
    if (!plugin || !widget) return { key: "klinecharts-missing", missing: true };
    return { key: `${plugin.id}@${plugin.version}#${plugin.digest}`, addIn: { plugin, widget }, missing: false };
  }, [engine, handler, plugin]);
}
