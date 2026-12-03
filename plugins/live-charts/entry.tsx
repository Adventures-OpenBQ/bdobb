// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { mountCandleChart } from "../../src/lib/lwChart";
import type { CandlePaint } from "../../src/lib/liveChartPaint";

type Traits = {
  symbol: string;
  options: Parameters<typeof mountCandleChart>[1];
  theme: "dark" | "light";
  paint?: CandlePaint;
};
type Model = {
  get<K extends keyof Traits>(name: K): Traits[K];
  on(event: string, fn: () => void): void;
  off(event: string, fn: () => void): void;
};

export default {
  async render({model, el, signal}: {model: Model; el: HTMLElement; signal: AbortSignal}) {
    const plot = document.createElement("div");
    const symbol = model.get("symbol");
    plot.className = "live-candle-plot";
    plot.setAttribute("role", "img");
    plot.setAttribute("aria-label", symbol + " candle chart");
    el.append(plot);
    const chart = await mountCandleChart(plot, model.get("options"));
    if (signal.aborted) { chart.dispose(); return; }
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
  },
};
