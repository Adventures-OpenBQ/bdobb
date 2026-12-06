// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
/**
 * The host contract this add-in implements, restated here so the package
 * builds and typechecks on its own, as Maps does. test/contract.test.ts checks
 * every value and shape below to the host's own (src/lib/chartShapes.ts,
 * lwChart.ts, liveChartPaint.ts, udf.ts, types.ts), so they cannot drift.
 */

/** One bar, `time` in UTC seconds (host: UdfBar). */
export type UdfBar = { time: number; open?: number; high?: number; low?: number; close: number; volume: number };

/** A paint change the host pushes as the `paint` trait (host: CandlePaint). */
export type CandlePaint = { kind: "replace" | "update"; bars: UdfBar[] };

/** What the host drives (host: CandleChartHandle). */
export type CandleChartHandle = {
  setBars(bars: UdfBar[]): void;
  updateBar(bar: UdfBar): void;
  applyTheme(theme: "dark" | "light"): void;
  latestPlottedBar?(): UdfBar | undefined;
  dispose(): void;
};

/** The candle colours a widget may name (host: CandleColors). */
export type CandleColors = Partial<Record<
  "upColor" | "downColor" | "borderUpColor" | "borderDownColor" | "wickUpColor" | "wickDownColor" | "volumeUpColor" | "volumeDownColor",
  string
>>;

/** The card colour tokens (host: chartShapes CARD_BG, TEXT, GRID). */
export const CARD_BG = { dark: "#1e242e", light: "#ffffff" };
export const TEXT = { dark: "#dfe4ec", light: "#1a1f28" };
export const GRID = { dark: "#2b323d", light: "#d7dce3" };
