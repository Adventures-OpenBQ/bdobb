// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, it, vi } from "vitest";

// KLineChart draws to canvas, which jsdom lacks. What carries logic here is what
// this adapter hands the library, so a small fake stands in for it: a data list
// fed through the real DataLoader protocol (getBars on reset, subscribeBar after).
type Bar = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };
type Loader = {
  getBars(p: { type: string; callback(data: Bar[], more?: boolean): void }): void;
  subscribeBar?(p: { callback(bar: Bar): void }): void;
};
const fake = vi.hoisted(() => ({ list: [] as Bar[], loader: null as Loader | null, inner: null as HTMLElement | null }));
const chart = {
  setStyles: vi.fn(),
  setSymbol: vi.fn(),
  setPeriod: vi.fn(),
  setTimezone: vi.fn(),
  setBarSpace: vi.fn(),
  scrollToRealTime: vi.fn(),
  createIndicator: vi.fn(),
  setPaneOptions: vi.fn(),
  getSize: vi.fn(() => ({ width: 400, height: 300 })),
  getBarSpace: vi.fn(() => ({ bar: 10 })),
  getDataList: () => fake.list,
  setDataLoader: vi.fn((loader: Loader) => { fake.loader = loader; chart.resetData(); }),
  resetData: vi.fn(() => {
    fake.loader?.getBars({ type: "init", callback: (data) => {
      fake.list = data.slice();
      fake.loader?.subscribeBar?.({ callback: (bar) => {
        const last = fake.list.at(-1);
        if (last && last.timestamp === bar.timestamp) fake.list[fake.list.length - 1] = bar;
        else if (!last || bar.timestamp > last.timestamp) fake.list.push(bar);
      } });
    } });
  }),
};
const init = vi.fn((el: HTMLElement) => {
  fake.inner = el;
  // As the library does: its own container, which keeps scrolling from chaining out.
  const container = document.createElement("div");
  container.style.cssText = "overflow:hidden;overscroll-behavior:none";
  el.append(container);
  return chart;
});
const dispose = vi.fn();
const registerIndicator = vi.fn();
vi.mock("klinecharts", () => ({
  init: (el: HTMLElement) => init(el),
  dispose: (target: unknown) => dispose(target),
  registerIndicator: (template: unknown) => registerIndicator(template),
}));

import { CARD_BG, GRID, TEXT } from "./chartShapes";
import { mountKlineCandleChart, VOLUME_INDICATOR, volumeIndicator } from "./klineChart";

const bars = [
  { time: 60, open: 1, high: 3, low: 0.5, close: 2, volume: 100 },
  { time: 120, open: 3, high: 4, low: 1.5, close: 2, volume: 200 },
];
const ms = (b: (typeof bars)[number]) => ({ timestamp: b.time * 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume });

beforeEach(() => {
  vi.clearAllMocks();
  fake.list = [];
  fake.loader = null;
});

describe("mountKlineCandleChart", () => {
  it("mounts in the app's card colours, with volume in its own pane", async () => {
    const el = document.createElement("div");
    await mountKlineCandleChart(el, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    expect(init).toHaveBeenCalledTimes(1);
    expect(el.contains(fake.inner)).toBe(true);
    expect(el.style.backgroundColor).not.toBe("");
    const styles = chart.setStyles.mock.calls.at(-1)![0];
    expect(styles.grid.horizontal.color).toBe(GRID.dark);
    expect(styles.xAxis.tickText.color).toBe(TEXT.dark);
    expect(styles.yAxis.axisLine.color).toBe(GRID.dark);
    // The candle colours for a widget that names none.
    expect(styles.candle.bar).toMatchObject({ upColor: "#26a69a", downColor: "#ef5350", compareRule: "current_open" });
    expect(chart.setPeriod).toHaveBeenCalledWith({ type: "minute", span: 1 });
    expect(chart.createIndicator).toHaveBeenCalledWith({ name: VOLUME_INDICATOR, paneId: "volume", extendData: { up: "#26a69a", down: "#ef5350" } });
    expect(registerIndicator).toHaveBeenCalledWith(expect.objectContaining({ name: VOLUME_INDICATOR }));
    expect(CARD_BG.dark).toBeTruthy();
  });

  it("titles the legend with the card's symbol and colours volume as the widget asks", async () => {
    await mountKlineCandleChart(document.createElement("div"), {
      theme: "dark", colors: { volumeUpColor: "#00ff00", volumeDownColor: "#ff00ff", upColor: "#111111" }, showVolume: true, barSeconds: 60, symbol: "AAPL",
    });
    expect(chart.setSymbol).toHaveBeenCalledWith(expect.objectContaining({ ticker: "AAPL" }));
    expect(chart.setStyles.mock.calls.at(-1)![0].candle.tooltip.title.template).toBe("{ticker}");
    expect(chart.createIndicator).toHaveBeenCalledWith(expect.objectContaining({ extendData: { up: "#00ff00", down: "#ff00ff" } }));
  });

  it("draws no volume pane when the widget has none, and reads daily bars in UTC", async () => {
    await mountKlineCandleChart(document.createElement("div"), { theme: "light", colors: {}, showVolume: false, barSeconds: 86400 });
    expect(chart.createIndicator).not.toHaveBeenCalled();
    expect(chart.setPeriod).toHaveBeenCalledWith({ type: "day", span: 1 });
    expect(chart.setTimezone).toHaveBeenCalledWith("UTC");
  });

  it("keeps intraday labels in the reader's own clock", async () => {
    await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 5 });
    expect(chart.setPeriod).toHaveBeenCalledWith({ type: "second", span: 5 });
    expect(chart.setTimezone).not.toHaveBeenCalled();
  });

  it("replaces the series in milliseconds and fits the view on the first non-empty call only", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars([]);
    expect(chart.setBarSpace).not.toHaveBeenCalled();
    h.setBars(bars);
    expect(fake.list).toEqual(bars.map(ms));
    // 400px over two bars is wider than the library's current spacing: keep it.
    expect(chart.setBarSpace).toHaveBeenCalledWith(10);
    expect(chart.scrollToRealTime).toHaveBeenCalledTimes(1);
    h.setBars(bars);
    expect(chart.setBarSpace).toHaveBeenCalledTimes(1);
  });

  it("fits a long history to the plot width, never below one pixel a bar", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars(Array.from({ length: 200 }, (_, i) => ({ ...bars[0], time: 60 * (i + 1) })));
    expect(chart.setBarSpace).toHaveBeenLastCalledWith(2);
    const g = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    g.setBars(Array.from({ length: 2000 }, (_, i) => ({ ...bars[0], time: 60 * (i + 1) })));
    expect(chart.setBarSpace).toHaveBeenLastCalledWith(1);
  });

  it("draws a bar without OHLC as a flat candle at its close so its volume stays", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars([{ time: 60, close: 5, volume: 7 }]);
    expect(fake.list).toEqual([{ timestamp: 60000, open: 5, high: 5, low: 5, close: 5, volume: 7 }]);
  });

  it("draws candles, with the library's own legend, unless asked for closes only", async () => {
    await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true });
    const styles = chart.setStyles.mock.calls.at(-1)![0];
    expect(styles.candle.type).toBeUndefined();
    expect(styles.candle.tooltip.legend.template).toBeUndefined();
  });

  it("draws a close-only series as a line of closes, with volume coloured by the move from the close before", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, closeOnly: true });
    const styles = chart.setStyles.mock.calls.at(-1)![0];
    expect(styles.candle.type).toBe("area");
    expect(styles.candle.area).toMatchObject({ value: "close", backgroundColor: "transparent", point: { show: false } });
    // The legend names what the feed sent: no open, high or low.
    expect(styles.candle.tooltip.legend.template.map((l: { title: string }) => l.title)).toEqual(["time", "close", "volume"]);
    h.setBars([{ time: 86400, close: 5, volume: 7 }, { time: 172800, close: 4, volume: 9 }, { time: 259200, close: 6, volume: 1 }]);
    expect(fake.list.map((b) => [b.open, b.high, b.low, b.close])).toEqual([[5, 5, 5, 5], [5, 4, 4, 4], [4, 6, 6, 6]]);
    expect((volumeIndicator.calc(fake.list as never, {} as never) as { up: boolean }[]).map((r) => r.up)).toEqual([true, false, true]);
    // A re-theme keeps the line.
    h.applyTheme("light");
    expect(chart.setStyles.mock.calls.at(-1)![0].candle.type).toBe("area");
  });

  it("updates the newest bar in place and appends a later one", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars(bars);
    h.updateBar({ ...bars[1], close: 3.5, high: 4, volume: 250 });
    h.updateBar({ time: 180, open: 3.5, high: 3.6, low: 3.4, close: 3.5, volume: 5 });
    expect(fake.list.map((b) => [b.timestamp, b.close, b.volume])).toEqual([[60000, 2, 100], [120000, 3.5, 250], [180000, 3.5, 5]]);
    expect(h.latestPlottedBar?.()).toEqual({ time: 180, open: 3.5, high: 3.6, low: 3.4, close: 3.5, volume: 5 });
  });

  it("draws only the changed tail when a new series keeps the earlier bars", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars(bars);
    chart.resetData.mockClear();
    const ticked = { ...bars[1], close: 3.5, volume: 250 };
    const added = { time: 180, open: 3.5, high: 3.6, low: 3.4, close: 3.5, volume: 5 };
    h.setBars([bars[0], ticked]);
    h.setBars([bars[0], ticked, added]);
    h.setBars([bars[0], ticked, added]);
    expect(chart.resetData).not.toHaveBeenCalled();
    expect(fake.list).toEqual([bars[0], ticked, added].map(ms));
  });

  it("reloads a series that corrects an earlier bar, drops one, or lost a bar drawn by updateBar", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    h.setBars(bars);
    for (const next of [[{ ...bars[0], close: 1.5 }, bars[1]], [bars[1]]]) {
      chart.resetData.mockClear();
      h.setBars(next);
      expect(chart.resetData).toHaveBeenCalledTimes(1);
      expect(fake.list).toEqual(next.map(ms));
    }
    h.updateBar({ ...bars[1], time: 180 });
    h.setBars([bars[1]]);
    expect(fake.list).toEqual([ms(bars[1])]);
    // A tick on the newest bar that the next series does not have: the series wins.
    h.updateBar({ ...bars[1], close: 9 });
    h.setBars([bars[1]]);
    expect(fake.list).toEqual([ms(bars[1])]);
  });

  it("opens an added close-only bar at the close before it", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, closeOnly: true });
    const closes = [{ time: 86400, close: 5, volume: 7 }, { time: 172800, close: 4, volume: 9 }, { time: 259200, close: 6, volume: 1 }];
    h.setBars(closes.slice(0, 2));
    chart.resetData.mockClear();
    h.setBars(closes);
    expect(chart.resetData).not.toHaveBeenCalled();
    expect(fake.list.map((b) => b.open)).toEqual([5, 5, 4]);
  });

  it("draws an update that arrives before the first series", async () => {
    const h = await mountKlineCandleChart(document.createElement("div"), { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    expect(h.latestPlottedBar?.()).toBeUndefined();
    h.updateBar(bars[0]);
    expect(h.latestPlottedBar?.()).toEqual(bars[0]);
    // The first series is still fitted, though it begins with the bar already drawn.
    h.setBars(bars);
    expect(chart.scrollToRealTime).toHaveBeenCalledTimes(1);
    expect(fake.list).toEqual(bars.map(ms));
  });

  it("re-themes in place", async () => {
    const el = document.createElement("div");
    const h = await mountKlineCandleChart(el, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    const before = el.style.backgroundColor;
    h.applyTheme("light");
    expect(chart.setStyles.mock.calls.at(-1)![0].grid.horizontal.color).toBe(GRID.light);
    expect(el.style.backgroundColor).not.toBe(before);
  });

  it("draws in the host's palette when one is given, at mount and on a re-theme", async () => {
    const el = document.createElement("div");
    const palette = { background: "#101820", text: "#eeeeee", grid: "#334455" };
    const h = await mountKlineCandleChart(el, { theme: "dark", palette, colors: {}, showVolume: true, barSeconds: 60 });
    expect(el.style.backgroundColor).toBe("rgb(16, 24, 32)");
    expect(chart.setStyles.mock.calls.at(-1)![0]).toMatchObject({ grid: { horizontal: { color: "#334455" } }, xAxis: { tickText: { color: "#eeeeee" } } });
    h.applyTheme("light", { background: "#fafafa", text: "#111111", grid: "#cccccc" });
    expect(el.style.backgroundColor).toBe("rgb(250, 250, 250)");
    expect(chart.setStyles.mock.calls.at(-1)![0].separator.color).toBe("#cccccc");
  });

  it("leaves the wheel to the card: the library never sees it and the page may still scroll", async () => {
    const el = document.createElement("div");
    document.body.append(el);
    await mountKlineCandleChart(el, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    const seen = vi.fn();
    fake.inner!.addEventListener("wheel", seen);
    const wheel = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
    fake.inner!.dispatchEvent(wheel);
    expect(seen).not.toHaveBeenCalled();
    expect(wheel.defaultPrevented).toBe(false);
    // And the library's container lets the scroll chain out to the dashboard.
    expect((fake.inner!.firstElementChild as HTMLElement).style.overscrollBehavior).toBe("auto");
    el.remove();
  });

  it("disposes the library chart and its element", async () => {
    const el = document.createElement("div");
    const h = await mountKlineCandleChart(el, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 });
    const inner = fake.inner;
    h.dispose();
    expect(dispose).toHaveBeenCalledWith(inner);
    expect(el.childElementCount).toBe(0);
  });
});

describe("volumeIndicator", () => {
  const calc = (list: Bar[]) => volumeIndicator.calc(list as never, {} as never) as { volume: number }[];
  const candle = (t: number, open: number, close: number, volume: number): Bar => ({ timestamp: t, open, high: Math.max(open, close), low: Math.min(open, close), close, volume });

  it("reads each bar's volume, absent as zero", () => {
    expect(calc([candle(1, 1, 2, 10), { timestamp: 2, open: 1, high: 1, low: 0, close: 0 }]).map((r) => r.volume)).toEqual([10, 0]);
  });

  it("recomputes only the tail when the same list grows or its newest bar changes", () => {
    const list = Array.from({ length: 5 }, (_, i) => candle(i, 1, 2, i));
    const first = calc(list);
    const spy = vi.spyOn(first, "splice");
    list[4] = candle(4, 1, 2, 40);
    list.push(candle(5, 1, 2, 50));
    const next = calc(list);
    expect(next).toBe(first);
    expect(next.map((r) => r.volume)).toEqual([0, 1, 2, 3, 40, 50]);
    expect(spy).toHaveBeenCalledWith(4);
    // A new list (a re-seed) starts again.
    expect(calc([candle(9, 1, 2, 9)]).map((r) => r.volume)).toEqual([9]);
  });

  it("colours a bar up when it closes at or above its open, down otherwise", () => {
    const styles = volumeIndicator.figures![0].styles!;
    const [up, flat, down] = calc([candle(1, 1, 2, 1), candle(2, 2, 2, 1), candle(3, 2, 1, 1)]);
    const style = (current: unknown, extendData?: unknown) => styles({ data: { prev: null, current, next: null }, indicator: { extendData } } as never) as { color: string };
    expect(style(up).color).toBe("#26a69a");
    expect(style(flat).color).toBe("#26a69a");
    expect(style(down).color).toBe("#ef5350");
    // A chart's own volume colours, carried on its indicator.
    expect(style(up, { up: "#0f0", down: "#f0f" }).color).toBe("#0f0");
    expect(style(down, { up: "#0f0", down: "#f0f" }).color).toBe("#f0f");
  });
});
