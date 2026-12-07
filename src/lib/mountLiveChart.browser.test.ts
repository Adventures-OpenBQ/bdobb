// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it,vi} from "vitest";

// Browser mode: no plugin host, so the Live Chart draws with the bundled KLineChart (user ruling 2026-12-07).
vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>false}));
vi.mock("./plugins/host",()=>({startPluginHost:vi.fn()}));
vi.mock("./plugins/packages",()=>({loadBundle:vi.fn()}));
const handle = {setBars:vi.fn(),updateBar:vi.fn(),applyTheme:vi.fn(),dispose:vi.fn()};
const mountKlineCandleChart = vi.fn(async (_el: HTMLElement, _options: unknown) => handle);
vi.mock("./klineChart",()=>({mountKlineCandleChart:(el: HTMLElement, options: unknown)=>mountKlineCandleChart(el,options)}));
const mountCandleChart = vi.fn();
vi.mock("./lwChart",()=>({mountCandleChart:(...args: unknown[])=>mountCandleChart(...args)}));

import {mountLiveChart} from "./mountLiveChart";
import {startPluginHost} from "./plugins/host";
import {loadBundle} from "./plugins/packages";
import type {ResolvedPluginWidget} from "./plugins/manifest";

it("draws with the bundled KLineChart in browser mode, titled with the symbol, and never with Lightweight Charts or an add-in", async () => {
  const el = document.createElement("div");
  const addIn = {plugin:{id:"bdobb-kline-charts",version:"0.3.1"},widget:{id:"live_chart_kline"}} as unknown as ResolvedPluginWidget;
  const chart = await mountLiveChart(el, {theme:"light",colors:{upColor:"#0f0"},showVolume:true,barSeconds:60,wickWidth:2},
    "BTC-USD", new AbortController().signal, vi.fn(), addIn, {showVolume:false});
  expect(chart).toBe(handle);
  expect(mountKlineCandleChart).toHaveBeenCalledTimes(1);
  expect(mountKlineCandleChart.mock.calls[0][0]).toBe(el);
  expect(mountKlineCandleChart.mock.calls[0][1]).toEqual({theme:"light",colors:{upColor:"#0f0"},showVolume:true,barSeconds:60,symbol:"BTC-USD"});
  expect(mountCandleChart).not.toHaveBeenCalled();
  expect(loadBundle).not.toHaveBeenCalled();
  expect(startPluginHost).not.toHaveBeenCalled();
  expect(el.querySelector("iframe")).toBeNull();
});
