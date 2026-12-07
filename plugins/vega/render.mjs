// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
/* global document, ResizeObserver */
import {parse, View} from "vega";
import {compile} from "vega-lite";
import {expressionInterpreter} from "vega-interpreter";

// The card supplies inline data. Neither spec URLs nor navigation targets have host permissions.
const rejectUrl = async () => { throw new Error("Vega requires inline resources."); };
const loader = {load: rejectUrl, sanitize: rejectUrl};

export function render({model, el, signal}) {
  const chart = document.createElement("div");
  chart.style.cssText = "width:100%;height:100%;overflow:auto";
  el.replaceChildren(chart);
  let view;
  function update() {
    view?.finalize();
    view = undefined;
    chart.replaceChildren();
    chart.style.backgroundColor = model.get("theme")?.mode === "dark" ? "#1e242e" : "#fff";
    try {
      const input = model.get("data");
      const spec = Array.isArray(input?.marks) ? input : compile(input).spec;
      const runtime = parse(spec, null, {ast:true});
      view = new View(runtime, {renderer:"svg", expr:expressionInterpreter, loader}).initialize(chart);
      const current = view;
      current.runAsync().catch(error => {
        if (current === view) chart.textContent = String(error);
      });
    } catch (error) {
      chart.textContent = String(error);
    }
  }
  const observer = new ResizeObserver(() => { view?.resize().runAsync().catch(() => {}); });
  observer.observe(el);
  model.on("change:data", update);
  model.on("change:theme", update);
  update();
  function dispose() {
    observer.disconnect();
    model.off("change:data", update);
    model.off("change:theme", update);
    view?.finalize();
    view = undefined;
    signal?.removeEventListener("abort", dispose);
  }
  signal?.addEventListener("abort", dispose, {once:true});
  return dispose;
}

export default {render};
