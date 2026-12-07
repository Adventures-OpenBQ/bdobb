// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { DeepPartial, IndicatorTemplate, KLineData, Period, Styles } from "klinecharts";
import { CARD_BG, GRID, TEXT } from "./chartShapes";
import type { CandleChartHandle } from "./lwChart";
import type { CandleColors } from "./types";
import type { UdfBar } from "./udf";

/**
 * The web edition's Live Chart: candles and volume on KLineChart (Apache-2.0,
 * pinned at exactly 10.1.1, the version the bdobb-kline-charts add-in builds
 * with), behind the CandleChartHandle the Lightweight Charts module returns.
 *
 * Browser mode has no plugin host, so it cannot load the add-in the native app
 * draws with. This module is that add-in's chart (charting-plugins
 * kline-charts/src/chart.ts at 2f27716, add-in 0.3.1), so both editions draw
 * the Live Chart alike (user ruling 2026-12-07). Keep the two in step.
 *
 * The library is loaded with a dynamic import() inside the mount, so it is its
 * own chunk and arrives the first time a Live Chart renders in a browser.
 *
 * Only what the Live Chart asks for is supported: candles, a volume pane, the
 * theme and the interval. KLineChart's licence asks for no on-chart credit;
 * its notice is in THIRD_PARTY_NOTICES.md and Help > Credits.
 */
export type Palette = { background: string; text: string; grid: string };

/** The shared handle, whose re-theme also takes card colours other than the app's. */
export type KlineChartHandle = Omit<CandleChartHandle, "applyTheme"> & { applyTheme(theme: "dark" | "light", palette?: Palette): void };

export type KlineCandleOptions = {
  theme: "dark" | "light";
  colors: CandleColors;
  showVolume: boolean;
  /** The bar width. Under a day, the axis shows the reader's clock; left out (or a day or more), UTC dates. */
  barSeconds?: number | null;
  /** The legend's title; the card's symbol. */
  symbol?: string;
  /** Card colours other than the app's for the theme. */
  palette?: Palette;
};

export const defaultPalette = (t: "dark" | "light"): Palette => ({ background: CARD_BG[t], text: TEXT[t], grid: GRID[t] });

/** Lightweight Charts' own candle colours, so both engines look alike. */
const UP = "#26a69a";
const DOWN = "#ef5350";
export const VOLUME_INDICATOR = "BDOBB_LIVE_VOLUME";
const VOLUME_PANE = "volume";

type VolumeRow = { volume: number; up: boolean };
/** Each chart's volume colours, carried on its indicator instance. */
type VolumeColors = { up: string; down: string };
const results = new WeakMap<KLineData[], VolumeRow[]>();
const row = (bar: KLineData): VolumeRow => ({ volume: bar.volume ?? 0, up: bar.close >= bar.open });

/**
 * Volume as up/down bars. Not the built-in VOL: that adds moving averages and,
 * like every built-in indicator, recalculates the whole history on each tick.
 * The library hands calc the same array while it pushes or replaces the newest
 * bar, and a new one on a re-seed, so only the tail is recomputed per tick.
 */
export const volumeIndicator: IndicatorTemplate<VolumeRow, unknown, VolumeColors> = {
  name: VOLUME_INDICATOR,
  shortName: "Volume",
  series: "volume",
  precision: 0,
  minValue: 0,
  figures: [{
    key: "volume", title: "Volume: ", type: "bar", baseValue: 0,
    // The library types the styles callback's indicator without its extendData.
    styles: ({ data, indicator }) => {
      const colors = indicator.extendData as VolumeColors | undefined;
      return { color: data.current?.up === false ? colors?.down ?? DOWN : colors?.up ?? UP };
    },
  }],
  calc: (dataList) => {
    const kept = results.get(dataList);
    if (!kept) {
      const fresh = dataList.map(row);
      results.set(dataList, fresh);
      return fresh;
    }
    const from = Math.max(0, Math.min(kept.length, dataList.length) - 1);
    kept.splice(from);
    for (let i = from; i < dataList.length; i++) kept.push(row(dataList[i]));
    return kept;
  },
};
let registered = false;

function period(barSeconds: number | null | undefined): Period {
  if (barSeconds == null || barSeconds >= 86400) return { type: "day", span: barSeconds ? Math.round(barSeconds / 86400) : 1 };
  if (barSeconds >= 3600) return { type: "hour", span: Math.round(barSeconds / 3600) };
  if (barSeconds >= 60) return { type: "minute", span: Math.round(barSeconds / 60) };
  return { type: "second", span: barSeconds };
}

function toKline(b: UdfBar): KLineData {
  const ohlc = typeof b.open === "number" && typeof b.high === "number" && typeof b.low === "number";
  // A bar without OHLC still has a close and a volume: a flat candle keeps both.
  return ohlc
    ? { timestamp: b.time * 1000, open: b.open!, high: b.high!, low: b.low!, close: b.close, volume: b.volume }
    : { timestamp: b.time * 1000, open: b.close, high: b.close, low: b.close, close: b.close, volume: b.volume };
}

function themed({ text, grid }: Palette, colors: CandleColors): DeepPartial<Styles> {
  const up = colors.upColor ?? UP;
  const down = colors.downColor ?? DOWN;
  const axis = { axisLine: { color: grid }, tickLine: { color: grid }, tickText: { color: text } };
  return {
    grid: { horizontal: { color: grid }, vertical: { color: grid } },
    candle: {
      bar: {
        compareRule: "current_open",
        upColor: up, downColor: down, noChangeColor: up,
        upBorderColor: colors.borderUpColor ?? up, downBorderColor: colors.borderDownColor ?? down, noChangeBorderColor: colors.borderUpColor ?? up,
        upWickColor: colors.wickUpColor ?? up, downWickColor: colors.wickDownColor ?? down, noChangeWickColor: colors.wickUpColor ?? up,
      },
      tooltip: { title: { color: text, template: "{ticker}" }, legend: { color: text } },
    },
    indicator: { tooltip: { title: { color: text }, legend: { color: text } } },
    xAxis: axis,
    yAxis: axis,
    separator: { color: grid },
  };
}

export async function mountKlineCandleChart(el: HTMLElement, { theme, colors, showVolume, barSeconds, symbol = "", palette }: KlineCandleOptions): Promise<KlineChartHandle> {
  const { dispose: disposeChart, init, registerIndicator } = await import("klinecharts");
  if (!registered) {
    registerIndicator(volumeIndicator);
    registered = true;
  }
  // The library draws into its own element inside `el`, so a capture listener
  // on `el` can keep the wheel from it: the wheel belongs to the card (user
  // ruling 2026-10-04) and scrolls the dashboard. No preventDefault -- that
  // would stop the scroll too. Dragging still pans.
  const host = document.createElement("div");
  host.style.cssText = "width:100%;height:100%";
  el.append(host);
  const keepWheel = (event: WheelEvent) => event.stopPropagation();
  el.addEventListener("wheel", keepWheel, { capture: true });
  const paint = (p: Palette) => { el.style.backgroundColor = p.background; };
  const first = palette ?? defaultPalette(theme);
  paint(first);

  const chart = init(host);
  if (!chart) throw new Error("KLineChart could not start");
  // The library's container is overflow:hidden with overscroll-behavior:none,
  // which stops a wheel the library never saw from scrolling the dashboard.
  for (const child of host.children) if (child instanceof HTMLElement && child.style.overscrollBehavior === "none") child.style.overscrollBehavior = "auto";
  chart.setStyles(themed(first, colors));
  // Intraday bars are read in the reader's own clock (the library's default
  // zone); daily bars are UTC dates, as the live grid writes them.
  const intraday = barSeconds != null && barSeconds < 86400;
  if (!intraday) chart.setTimezone("UTC");
  // As Lightweight Charts: the widget's volume colours, else its candle defaults.
  const volumeColors: VolumeColors = { up: colors.volumeUpColor ?? UP, down: colors.volumeDownColor ?? DOWN };
  if (showVolume) chart.createIndicator({ name: VOLUME_INDICATOR, paneId: VOLUME_PANE, extendData: volumeColors });

  let bars: KLineData[] = [];
  let push: ((bar: KLineData) => void) | undefined;
  let fitted = false;
  chart.setSymbol({ ticker: symbol, pricePrecision: 2, volumePrecision: 0 });
  chart.setPeriod(period(barSeconds));
  chart.setDataLoader({
    getBars: ({ type, callback }) => callback(type === "init" ? bars : [], false),
    subscribeBar: ({ callback }) => { push = callback; },
    unsubscribeBar: () => { push = undefined; },
  });

  return {
    setBars(next) {
      bars = next.map(toKline);
      chart.resetData();
      if (!fitted && bars.length > 0) {
        // Lightweight Charts' fitContent, within the library's spacing limits:
        // never wider than the current spacing, never under one pixel a bar.
        const width = chart.getSize()?.width ?? el.clientWidth;
        chart.setBarSpace(Math.max(1, Math.min(chart.getBarSpace().bar, Math.floor(width / bars.length))));
        chart.scrollToRealTime();
        fitted = true;
      }
    },
    updateBar(b) {
      push?.(toKline(b));
    },
    latestPlottedBar() {
      const b = chart.getDataList().at(-1);
      return b && { time: b.timestamp / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 };
    },
    applyTheme(t, p) {
      const next = p ?? defaultPalette(t);
      paint(next);
      chart.setStyles(themed(next, colors));
    },
    dispose() {
      el.removeEventListener("wheel", keepWheel, { capture: true });
      disposeChart(host);
      host.remove();
    },
  };
}
