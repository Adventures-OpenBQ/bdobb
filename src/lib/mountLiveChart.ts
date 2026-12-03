// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";
import { mountCandleChart, type CandleChartHandle } from "./lwChart";
import { nextPaint } from "./liveChartPaint";
import type { UdfBar } from "./udf";
import { FRAME_SANDBOX, pluginFrameSrc } from "./plugins/frame";
import { startPluginHost } from "./plugins/host";
import { CommandError } from "./plugins/protocol";

let cached: Promise<{entry: string; css: string}> | undefined;

export async function mountLiveChart(el: HTMLElement, options: Parameters<typeof mountCandleChart>[1],
  symbol: string, signal: AbortSignal, onRuntimeError: () => void): Promise<CandleChartHandle> {
  if (!isTauri()) return mountCandleChart(el, options);
  cached ??= import("virtual:bdobb-live-charts").then(m => m.load()).catch(error => {
    cached = undefined;
    throw error;
  });
  const bundle = await cached;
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
    let pending: UdfBar[] = [];
    let animation: number | undefined;
    const cancelPaint = () => {
      if (animation !== undefined) cancelAnimationFrame(animation);
      animation = undefined;
      pending = [];
    };
    function queueBar(bar: UdfBar) {
      remember(bar);
      if (pending.at(-1)?.time === bar.time) pending[pending.length-1] = bar;
      else pending.push(bar);
      animation ??= requestAnimationFrame(() => {
        animation = undefined;
        host.pushTraits({paint:{kind:"update", bars:pending}});
        pending = [];
      });
    }
    const dispose = () => {
      cancelPaint();
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      host?.dispose();
      frame.remove();
    };
    const abort = () => { dispose(); reject(new DOMException("Chart closed", "AbortError")); };
    const deadline = setTimeout(() => { dispose(); reject(new Error("Live Chart package did not start")); }, 35000);
    signal.addEventListener("abort", abort, {once:true});
    const host = startPluginHost(frame.contentWindow!, {
      module: new TextEncoder().encode(bundle.entry).buffer, styles:[bundle.css],
      initialTraits: {symbol,options,theme:options.theme}, writable:[], permissions:[],
      async onInvoke() { throw new CommandError("not_granted", "Live Charts has no command permissions"); },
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
              host.pushTraits({paint});
            } else for (const bar of paint.bars) queueBar(bar);
          },
          updateBar: queueBar,
          applyTheme(theme) { host.setScheme(theme); host.pushTraits({theme}); },
          dispose,
        });
      },
    });
    host.setScheme(options.theme);
    frame.src = pluginFrameSrc();
  });
}
