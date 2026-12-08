// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { CandleColors } from "./types";
import type { UdfBar } from "./udf";

/**
 * What a card holds of a mounted candle chart, whoever draws it: the bundled
 * KLineChart (klineChart.ts) or, in the native app, the KLineChart add-in in
 * its frame (mountLiveChart.ts). Every chart that is not a Plotly figure is
 * drawn with KLineChart (user ruling 2026-12-08).
 */
export type CandleChartHandle = {
  /** Replaces the series. The view is fitted to the data on the first non-empty call only, so a refetch keeps zoom and pan. */
  setBars(bars: UdfBar[]): void;
  /**
   * Replaces the newest bar when `bar.time` equals it, appends when later.
   * Never earlier: the caller (the Live Chart's fold) drops those.
   */
  updateBar(bar: UdfBar): void;
  applyTheme(theme: "dark" | "light"): void;
  /** New add-in settings for a chart drawn by an add-in (its `config` trait), applied in place. The bundled chart has none. */
  applyConfig?(config: Record<string, unknown> | undefined): void;
  latestPlottedBar?(): UdfBar | undefined;
  dispose(): void;
};

/** What a card asks of the chart. */
export type CandleChartOptions = {
  theme: "dark" | "light";
  colors: CandleColors;
  showVolume: boolean;
  /** The bar width. Under a day, the axis shows times; left out (or a day or more), dates only. */
  barSeconds?: number | null;
};
