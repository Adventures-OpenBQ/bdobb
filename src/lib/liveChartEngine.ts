// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";
import { useMemo } from "react";
import { useDelegatedAddIn } from "./plugins/delegatedAddIn";
import type { ResolvedPluginWidget } from "./plugins/manifest";

/**
 * What draws the Live Chart. In the native app it is the installed add-in that
 * handles `live_chart` (bdobb-kline-charts, from charting-plugins, 2026-12-06),
 * like Maps and Vega: without it the card says how to install it and draws
 * nothing. Browser mode has no plugin host and draws with Lightweight Charts.
 */
export const LIVE_CHART_TYPE = "live_chart";
/** Shown in place of the Live Chart and the Day Chart when the add-in that draws them is not installed. */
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
  const native = useDelegatedAddIn(LIVE_CHART_TYPE);
  return useMemo(() => {
    if (!isTauri()) return { key: "lightweight-charts", missing: false };
    return native.missing ? { key: "live-chart-missing", missing: true } : native;
  }, [native]);
}
