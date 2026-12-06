// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type { CandlePaint } from "./contract";
import { mountKlineCandleChart, type KlineCandleOptions } from "./chart";

/**
 * The anywidget entry. The host's mountLiveChart drives it exactly as it drives
 * the bundled Live Charts package: the same four traits, the same paint
 * changes (a replace, or tail updates batched to one per frame).
 */
type Traits = {
  symbol: string;
  options: KlineCandleOptions;
  theme: "dark" | "light";
  paint?: CandlePaint;
};
type Model = {
  get<K extends keyof Traits>(name: K): Traits[K];
  on(event: string, fn: () => void): void;
  off(event: string, fn: () => void): void;
};

export async function render({ model, el, signal }: { model: Model; el: HTMLElement; signal?: AbortSignal }) {
  const plot = document.createElement("div");
  const symbol = model.get("symbol");
  plot.className = "live-candle-plot";
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", symbol + " candle chart");
  el.append(plot);
  const chart = await mountKlineCandleChart(plot, { ...model.get("options"), symbol });
  if (signal?.aborted) {
    chart.dispose();
    plot.remove();
    return;
  }
  function paint() {
    const change = model.get("paint");
    if (!change) return;
    if (change.kind === "replace") chart.setBars(change.bars);
    else for (const bar of change.bars) chart.updateBar(bar);
    const b = chart.latestPlottedBar?.();
    plot.setAttribute("aria-label", b
      ? `${symbol} candle open ${b.open}, high ${b.high}, low ${b.low}, close ${b.close}, volume ${b.volume}`
      : symbol + " candle chart");
  }
  const theme = () => chart.applyTheme(model.get("theme"));
  model.on("change:paint", paint);
  model.on("change:theme", theme);
  paint();
  return () => {
    model.off("change:paint", paint);
    model.off("change:theme", theme);
    chart.dispose();
    plot.remove();
  };
}

export default { render };
