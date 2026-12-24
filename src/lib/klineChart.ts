// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { DeepPartial, IndicatorTemplate, KLineData, Period, Styles } from "klinecharts";
import { CARD_BG, GRID, TEXT } from "./chartShapes";
import type { CandleChartHandle, CandleChartOptions } from "./candleChart";
import { nextPaint } from "./liveChartPaint";
import type { CandleColors } from "./types";
import type { UdfBar } from "./udf";

/**
 * The one module that touches KLineChart (Apache-2.0, pinned at exactly
 * 10.1.1, the version the bdobb-kline-charts add-in builds with): candles and
 * volume behind a CandleChartHandle. It draws the `advanced_charting` card in
 * both editions and the web edition's Live Chart (user rulings 2026-12-07 and
 * 2026-12-08: every chart that is not a Plotly figure is KLineChart).
 *
 * Browser mode has no plugin host, so it cannot load the add-in the native app
 * draws the Live Chart with. This module is that add-in's chart
 * (charting-plugins kline-charts/src/chart.ts at 2f27716, add-in 0.3.1), so
 * both editions draw the Live Chart alike. Keep the two in step; `closeOnly`
 * is this module's own, for the `advanced_charting` card, and so is setBars'
 * tail-only draw, which the native app does before the add-in (mountLiveChart.ts).
 *
 * The library is loaded with a dynamic import() inside the mount, so it is its
 * own chunk and arrives the first time one of these cards renders.
 *
 * Only what the cards ask for is supported: candles (or a line of closes), a
 * volume pane, the theme and the interval. KLineChart's licence asks for no
 * on-chart credit; its notice is in THIRD_PARTY_NOTICES.md and Help > Credits.
 */
export type Palette = { background: string; text: string; grid: string };

/** The shared handle, whose re-theme also takes card colours other than the app's. */
export type KlineChartHandle = Omit<CandleChartHandle, "applyTheme"> & { applyTheme(theme: "dark" | "light", palette?: Palette): void };

/** `barSeconds` under a day: the axis shows the reader's clock; left out (or a day or more), UTC dates. */
export type KlineCandleOptions = CandleChartOptions & {
  /** The legend's title; the card's symbol. */
  symbol?: string;
  /** Card colours other than the app's for the theme. */
  palette?: Palette;
  /** A line of closes instead of candles, for a feed that sends no open, high or low. */
  closeOnly?: boolean;
};

export const defaultPalette = (t: "dark" | "light"): Palette => ({ background: CARD_BG[t], text: TEXT[t], grid: GRID[t] });

/** The candle colours for a widget that names none. */
const UP = "#26a69a";
const DOWN = "#ef5350";
/** The close-only line. */
const LINE = "#4d9de0";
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

function toKline(b: UdfBar, previousClose?: number): KLineData {
  const ohlc = typeof b.open === "number" && typeof b.high === "number" && typeof b.low === "number";
  // A bar without OHLC still has a close and a volume: a flat candle keeps
  // both. In a close-only series its open is the close before it, which
  // nothing draws or prints: it only colours the volume bar by the day's move.
  return ohlc
    ? { timestamp: b.time * 1000, open: b.open!, high: b.high!, low: b.low!, close: b.close, volume: b.volume }
    : { timestamp: b.time * 1000, open: previousClose ?? b.close, high: b.close, low: b.close, close: b.close, volume: b.volume };
}

/** A close-only chart's legend: the library's own, without the open, high and low the feed never sent. */
const CLOSE_LEGEND = [{ title: "time", value: "{time}" }, { title: "close", value: "{close}" }, { title: "volume", value: "{volume}" }];

function themed({ text, grid }: Palette, colors: CandleColors, closeOnly = false): DeepPartial<Styles> {
  const up = colors.upColor ?? UP;
  const down = colors.downColor ?? DOWN;
  const axis = { axisLine: { color: grid }, tickLine: { color: grid }, tickText: { color: text } };
  return {
    grid: { horizontal: { color: grid }, vertical: { color: grid } },
    candle: {
      // The library's area type is its line of closes; no fill under it, and no pulsing point on the newest close.
      ...(closeOnly ? { type: "area" as const, area: { lineColor: LINE, lineSize: 2, value: "close", backgroundColor: "transparent", point: { show: false } } } : {}),
      bar: {
        compareRule: "current_open",
        upColor: up, downColor: down, noChangeColor: up,
        upBorderColor: colors.borderUpColor ?? up, downBorderColor: colors.borderDownColor ?? down, noChangeBorderColor: colors.borderUpColor ?? up,
        upWickColor: colors.wickUpColor ?? up, downWickColor: colors.wickDownColor ?? down, noChangeWickColor: colors.wickUpColor ?? up,
      },
      tooltip: { title: { color: text, template: "{ticker}" }, legend: { color: text, ...(closeOnly ? { template: CLOSE_LEGEND } : {}) } },
    },
    indicator: { tooltip: { title: { color: text }, legend: { color: text } } },
    xAxis: axis,
    yAxis: axis,
    separator: { color: grid },
  };
}

export async function mountKlineCandleChart(el: HTMLElement, { theme, colors, showVolume, barSeconds, symbol = "", palette, closeOnly = false }: KlineCandleOptions): Promise<KlineChartHandle> {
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
  chart.setStyles(themed(first, colors, closeOnly));
  // Intraday bars are read in the reader's own clock (the library's default
  // zone); daily bars are UTC dates, as the live grid writes them.
  const intraday = barSeconds != null && barSeconds < 86400;
  if (!intraday) chart.setTimezone("UTC");
  // The widget's volume colours, else the candle defaults.
  const volumeColors: VolumeColors = { up: colors.volumeUpColor ?? UP, down: colors.volumeDownColor ?? DOWN };
  if (showVolume) chart.createIndicator({ name: VOLUME_INDICATOR, paneId: VOLUME_PANE, extendData: volumeColors });

  let bars: KLineData[] = [];
  /** The bars on the chart as the card gave them, to tell a changed tail from a new series. */
  let drawn: UdfBar[] = [];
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
      // A live card hands over its whole series on every message; a reload redoes every bar, so only the tail is drawn
      // where nothing before it changed.
      const paint = nextPaint(drawn, next);
      if (!paint) return;
      drawn = next.slice();
      if (paint.kind === "update" && fitted && push) {
        for (let i = next.length - paint.bars.length; i < next.length; i++) push(toKline(next[i], closeOnly ? next[i - 1]?.close : undefined));
        return;
      }
      bars = closeOnly ? next.map((b, i) => toKline(b, next[i - 1]?.close)) : next.map((b) => toKline(b));
      chart.resetData();
      if (!fitted && bars.length > 0) {
        // Fit the whole series, within the library's spacing limits: never
        // wider than the current spacing, never under one pixel a bar.
        const width = chart.getSize()?.width ?? el.clientWidth;
        chart.setBarSpace(Math.max(1, Math.min(chart.getBarSpace().bar, Math.floor(width / bars.length))));
        chart.scrollToRealTime();
        fitted = true;
      }
    },
    updateBar(b) {
      push?.(toKline(b));
      const last = drawn.at(-1);
      if (last?.time === b.time) drawn[drawn.length - 1] = b;
      else if (!last || b.time > last.time) drawn.push(b);
    },
    latestPlottedBar() {
      const b = chart.getDataList().at(-1);
      return b && { time: b.timestamp / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 };
    },
    applyTheme(t, p) {
      const next = p ?? defaultPalette(t);
      paint(next);
      chart.setStyles(themed(next, colors, closeOnly));
    },
    dispose() {
      el.removeEventListener("wheel", keepWheel, { capture: true });
      disposeChart(host);
      host.remove();
    },
  };
}
