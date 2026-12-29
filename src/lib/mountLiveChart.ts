// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { pluginTheme } from "./plugins/theme";
import { isPluginHostPlatform } from "./plugins/platform";
import { KLINE_MISSING_MESSAGE } from "./liveChartEngine";
import { mountKlineCandleChart } from "./klineChart";
import type { CandleChartHandle, CandleChartOptions } from "./candleChart";
import { nextPaint } from "./liveChartPaint";
import type { UdfBar } from "./udf";
import { FRAME_SANDBOX, pluginFrameSrc } from "./plugins/frame";
import { startPluginHost } from "./plugins/host";
import { refreshTeller } from "./plugins/dataStream";
import type { ResolvedPluginWidget } from "./plugins/manifest";
import { loadBundle } from "./plugins/packages";
import { CommandError } from "./plugins/protocol";

/**
 * The installed add-in that draws the Live Chart (bdobb-kline-charts, from
 * charting-plugins), from its integrity-checked files. loadBundle keeps one
 * verified bundle per version, and the host transfers the module, so the
 * frame gets a copy.
 */
async function addInPackage(addIn: ResolvedPluginWidget): Promise<{module: ArrayBuffer; styles: string[]}> {
  const bundle = await loadBundle(addIn.plugin);
  return {module: bundle.entry.slice(0), styles: bundle.styles};
}

/** The longest a tail bar waits to be sent where the window is given no display refresh. */
export const PAINT_WAIT_MS = 100;

/**
 * The add-in's `config` trait: the card's drawing options under its settings'
 * keys (volume pane, candle colours), then the card's own settings for the
 * add-in, which win.
 */
function configOf(options: CandleChartOptions, config?: Record<string, unknown>): Record<string, unknown> {
  return {showVolume: options.showVolume !== false, ...options.colors, ...config};
}

/**
 * The Live Chart in the native app draws in a sandboxed frame with the
 * installed kline add-in (charting-plugins, 2026-12-06), on FINOS Workspace
 * traits and events only, so FINOS Workspace and bdobb drive it the same way:
 * a replaced series is the `data` trait, and tail bars are `stream` workspace
 * events (the first since a display refresh at once, the rest at the refresh). bdobb keeps its own feed (the socket and the
 * fold), so the add-in never asks the host for data. Browser mode has no
 * plugin host: it draws with KLineChart directly (klineChart.ts, the add-in's
 * chart; user ruling 2026-12-07), so both editions draw the same chart.
 */
export async function mountLiveChart(el: HTMLElement, options: CandleChartOptions,
  symbol: string, signal: AbortSignal, onRuntimeError: () => void, addIn?: ResolvedPluginWidget,
  config?: Record<string, unknown>): Promise<CandleChartHandle> {
  if (!isPluginHostPlatform()) return mountKlineCandleChart(el, {theme:options.theme, colors:options.colors, showVolume:options.showVolume, barSeconds:options.barSeconds, symbol});
  if (!addIn) throw new Error(KLINE_MISSING_MESSAGE);
  const bundle = await addInPackage(addIn);
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.title = symbol + " Live Chart";
  frame.className = "widget-frame";
  frame.setAttribute("sandbox", FRAME_SANDBOX);
  frame.referrerPolicy = "no-referrer";
  el.append(frame);
  return new Promise((resolve,reject) => {
    let bars: UdfBar[] = [];
    function remember(bar: UdfBar) {
      if (bars.at(-1)?.time === bar.time) bars[bars.length-1] = bar;
      else bars.push(bar);
    }
    let ready = false;
    let sentConfig = JSON.stringify(configOf(options, config));
    // Tail bars not yet sent. The first since the last display refresh are sent at once, and those that follow wait
    // for the refresh as one batch: the add-in is in a frame of its own and draws at its next refresh, so a bar held
    // here for this window's refresh first is drawn a refresh later than it need be. PAINT_WAIT_MS is the longest a
    // bar waits where no refresh comes (a hidden window).
    let pending: UdfBar[] = [];
    let animation: number | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const unschedule = () => {
      if (animation !== undefined) cancelAnimationFrame(animation);
      clearTimeout(fallback);
      animation = undefined;
      fallback = undefined;
    };
    const cancelPaint = () => {
      unschedule();
      pending = [];
    };
    function send() {
      if (pending.length === 0) return;
      host.sendEvent({kind:"workspace-event", name:"stream", messages:[{op:"update", bars:pending}]});
      pending = [];
    }
    const refresh = () => { unschedule(); send(); };
    // WebKit gives the add-in's cross-origin frame well under half of a fast display's animation frames, so while bars
    // come this window says when its display refreshed (after that refresh's bars) and the add-in draws on it.
    const refreshes = refreshTeller(() => {
      if (fallback !== undefined) refresh();
      host.sendEvent({kind:"workspace-event", name:"refresh"});
    });
    function queueBars(next: UdfBar[]) {
      for (const bar of next) {
        remember(bar);
        if (pending.at(-1)?.time === bar.time) pending[pending.length-1] = bar;
        else pending.push(bar);
      }
      refreshes.keep();
      if (fallback !== undefined) return;
      send();
      animation = requestAnimationFrame(refresh);
      fallback = setTimeout(refresh, PAINT_WAIT_MS);
    }
    const dispose = () => {
      cancelPaint();
      refreshes.stop();
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      host?.dispose();
      frame.remove();
    };
    const abort = () => { dispose(); reject(new DOMException("Chart closed", "AbortError")); };
    const deadline = setTimeout(() => { dispose(); reject(new Error("Live Chart package did not start")); }, 35000);
    signal.addEventListener("abort", abort, {once:true});
    const host = startPluginHost(frame.contentWindow!, {
      module: bundle.module, styles: bundle.styles,
      initialTraits: {data:{bars:[]}, theme:pluginTheme(options.theme), config:configOf(options, config), symbol,
        interval:options.barSeconds ? `${options.barSeconds}s` : ""},
      writable:[], permissions:[],
      async onInvoke() { throw new CommandError("not_granted", "the Live Chart gets its bars from the card, not by command"); },
      onWrite() { return {}; }, onLog() {}, onCsp() {},
      onError(_phase,message) { dispose(); if (ready) onRuntimeError(); else reject(new Error(message)); },
      onLoaded() {
        ready = true;
        clearTimeout(deadline);
        resolve({
          setBars(next) {
            const paint = nextPaint(bars,next);
            if (!paint) return;
            if (paint.kind === "replace") {
              cancelPaint();
              bars = next.slice();
              host.pushTraits({data:{bars:paint.bars}});
            } else queueBars(paint.bars);
          },
          updateBar(bar) { queueBars([bar]); },
          applyTheme(theme) { host.setScheme(theme); host.pushTraits({theme:pluginTheme(theme)}); },
          applyConfig(next) {
            const traits = configOf(options, next), text = JSON.stringify(traits);
            if (text === sentConfig) return;
            sentConfig = text;
            host.pushTraits({config:traits});
          },
          dispose,
        });
      },
    });
    host.setScheme(options.theme);
    frame.src = pluginFrameSrc();
  });
}
