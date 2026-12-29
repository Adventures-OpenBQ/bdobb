// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {beforeEach,expect,it,vi} from "vitest";
import {mountLiveChart, PAINT_WAIT_MS} from "./mountLiveChart";
import {startPluginHost, type PluginHostOptions} from "./plugins/host";
import {loadBundle} from "./plugins/packages";
import {STREAM_REFRESH_TAIL_MS} from "./plugins/dataStream";
import type {ResolvedPluginWidget} from "./plugins/manifest";

vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>true}));
vi.mock("./plugins/host",()=>({startPluginHost:vi.fn()}));
vi.mock("./plugins/packages",()=>({loadBundle:vi.fn()}));

const options = {theme:"dark",colors:{upColor:"#0f0"},showVolume:true,barSeconds:60} as const;
const bar = {time:60,open:10,high:12,low:8,close:11,volume:100};
const entry = () => new TextEncoder().encode("export default {render(){}}").buffer;
const kline = {plugin:{id:"bdobb-kline-charts",version:"0.2.0"},widget:{id:"live_chart_kline"}} as unknown as ResolvedPluginWidget;
const stream = (bars: unknown[]) => ({kind:"workspace-event",name:"stream",messages:[{op:"update",bars}]});

beforeEach(() => {
  vi.mocked(loadBundle).mockReset();
  vi.mocked(startPluginHost).mockReset();
});

function setup(addIn: ResolvedPluginWidget = kline) {
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  // The refresh events are counted apart, so sendEvent holds the bars alone; `order` keeps both.
  const order: string[] = [];
  const events = vi.fn();
  const host = {pushTraits:vi.fn(),dispose:vi.fn(),setScheme:vi.fn(),callExport:vi.fn(),sendEvent:(event: unknown)=>{ const {name}=event as {name: string}; order.push(name); if (name!=="refresh") events(event); }};
  let lifecycle: PluginHostOptions;
  vi.mocked(startPluginHost).mockImplementation((_window,config)=>{ lifecycle=config; return host; });
  const mounting = mountLiveChart(container, options, "MSFT", controller.signal, vi.fn(), addIn);
  return {container,controller,host:{...host,sendEvent:events},order,mounting,config:()=>lifecycle};
}

it("draws with the installed add-in's verified bundle, on FINOS traits, in an isolated frame",async()=>{
  const module=entry();
  vi.mocked(loadBundle).mockResolvedValue({entry:module,styles:[".kline{}"]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  expect(loadBundle).toHaveBeenCalledWith(kline.plugin);
  expect(new TextDecoder().decode(m.config().module)).toBe("export default {render(){}}");
  // A copy: the host transfers the module, which must not detach the cached bundle.
  expect(m.config().module).not.toBe(module);
  expect(m.config().styles).toEqual([".kline{}"]);
  expect(m.config().initialTraits).toMatchObject({data:{bars:[]},theme:{mode:"dark",tokens:{card:"#1e242e",foreground:"#dfe4ec"}},config:{showVolume:true,upColor:"#0f0"},symbol:"MSFT",interval:"60s"});
  expect(m.config().permissions).toEqual([]);
  expect(m.container.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  m.container.remove();
});

it("sends a replaced series as the data trait; the first tail bars since a refresh at once, the rest as one batch at the refresh",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]);
  expect(m.host.pushTraits.mock.calls).toEqual([[{data:{bars:[bar]}}]]);
  // Nothing sent since the last refresh: this goes now, not at the refresh.
  chart.updateBar({...bar,volume:104});
  expect(m.host.sendEvent.mock.calls).toEqual([[stream([{...bar,volume:104}])]]);
  // What follows before the refresh waits for it, the latest word on each bar only, and a bar added goes with the bar it closed.
  chart.updateBar({...bar,volume:107}); chart.updateBar({...bar,volume:110});
  chart.setBars([{...bar,volume:110}]);
  const next={...bar,time:120};
  chart.setBars([{...bar,volume:110},next]);
  expect(m.host.sendEvent).toHaveBeenCalledTimes(1);
  await vi.waitFor(()=>expect(m.host.sendEvent).toHaveBeenCalledTimes(2));
  expect(m.host.sendEvent.mock.calls[1]).toEqual([stream([{...bar,volume:110},next])]);
  // After the refresh the next goes at once again; several bars in one update go together.
  const after={...bar,time:180};
  chart.setBars([{...bar,volume:110},{...next,volume:9},after]);
  expect(m.host.sendEvent.mock.calls[2]).toEqual([stream([{...next,volume:9},after])]);
  expect(m.host.pushTraits).toHaveBeenCalledTimes(1);
  chart.applyTheme("light");
  expect(m.host.setScheme).toHaveBeenLastCalledWith("light");
  expect(m.host.pushTraits).toHaveBeenLastCalledWith({theme:{mode:"light",tokens:expect.objectContaining({card:"#ffffff",foreground:"#1a1f28"})}});
  chart.dispose();
  expect(m.container.childElementCount).toBe(0);
  expect(m.host.dispose).toHaveBeenCalledTimes(1);
  m.container.remove();
});

it("tells the add-in each display refresh while bars come, after that refresh's bars, and stops when they do",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]);
  await new Promise(resolve=>setTimeout(resolve,40));
  expect(m.order).toEqual([]); // no bars streamed: nothing told
  chart.updateBar({...bar,volume:104}); chart.updateBar({...bar,volume:107});
  await vi.waitFor(()=>expect(m.order.length).toBeGreaterThan(3));
  expect(m.order.slice(0,4)).toEqual(["stream","stream","refresh","refresh"]);
  await new Promise(resolve=>setTimeout(resolve,STREAM_REFRESH_TAIL_MS+50));
  const told=m.order.length;
  await new Promise(resolve=>setTimeout(resolve,50));
  expect(m.order).toHaveLength(told);
  chart.updateBar({...bar,volume:110});
  chart.dispose();
  await new Promise(resolve=>setTimeout(resolve,50));
  expect(m.order).toHaveLength(told+1); // the bar, and no refresh after the chart is gone
  m.container.remove();
});

it("drops a waiting tail batch when the series is replaced",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]);
  chart.updateBar({...bar,volume:104});
  chart.updateBar({...bar,volume:108});
  const other={...bar,time:600};
  chart.setBars([other]);
  await new Promise(resolve=>requestAnimationFrame(()=>resolve(undefined)));
  // The first went at once, before the replacement; the one waiting for the refresh is dropped.
  expect(m.host.sendEvent.mock.calls).toEqual([[stream([{...bar,volume:104}])]]);
  expect(m.host.pushTraits.mock.calls).toEqual([[{data:{bars:[bar]}}],[{data:{bars:[other]}}]]);
  chart.dispose();
  m.container.remove();
});

it("where no refresh comes (a hidden window) a waiting tail bar is sent after 100 ms",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]);
  const frames=vi.spyOn(globalThis,"requestAnimationFrame").mockImplementation(()=>0); // never called back
  chart.updateBar({...bar,volume:104});
  chart.updateBar({...bar,volume:108});
  expect(m.host.sendEvent).toHaveBeenCalledTimes(1);
  await new Promise(resolve=>setTimeout(resolve,PAINT_WAIT_MS+20));
  expect(m.host.sendEvent.mock.calls[1]).toEqual([stream([{...bar,volume:108}])]);
  frames.mockRestore();
  chart.dispose();
  m.container.remove();
});

it("aborts a replaced frame before the guest becomes ready",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.controller.abort();
  await expect(m.mounting).rejects.toMatchObject({name:"AbortError"});
  expect(m.container.childElementCount).toBe(0);
  expect(m.host.dispose).toHaveBeenCalledTimes(1);
  m.container.remove();
});

it("refuses to draw in the native app without the add-in",async()=>{
  const container=document.createElement("div");
  await expect(mountLiveChart(container, options, "MSFT", new AbortController().signal, vi.fn())).rejects.toThrow(/Install the KLineChart add-in/);
  expect(loadBundle).not.toHaveBeenCalled();
  expect(startPluginHost).not.toHaveBeenCalled();
  expect(container.childElementCount).toBe(0);
});

it("rejects when an installed add-in fails its integrity check, leaving no frame",async()=>{
  vi.mocked(loadBundle).mockRejectedValue(new Error("entry.js was altered"));
  const m=setup();
  await expect(m.mounting).rejects.toThrow("entry.js was altered");
  expect(m.container.childElementCount).toBe(0);
  m.container.remove();
});

it("puts the card's settings for the add-in into its config trait, over the drawing options",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const container=document.createElement("div");
  let lifecycle: PluginHostOptions | undefined;
  vi.mocked(startPluginHost).mockImplementation((_window,config)=>{ lifecycle=config; return {pushTraits:vi.fn(),sendEvent:vi.fn(),dispose:vi.fn(),setScheme:vi.fn(),callExport:vi.fn()}; });
  const controller=new AbortController();
  void mountLiveChart(container, options, "MSFT", controller.signal, vi.fn(), kline, {showVolume:false,downColor:"#f00"}).catch(()=>{});
  await vi.waitFor(()=>expect(lifecycle).toBeDefined());
  expect(lifecycle!.initialTraits.config).toEqual({showVolume:false,upColor:"#0f0",downColor:"#f00"});
  controller.abort();
});

it("applies new add-in settings to the running chart as the config trait, skipping settings it already has",async()=>{
  vi.mocked(loadBundle).mockResolvedValue({entry:entry(),styles:[]});
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.applyConfig?.(undefined);
  expect(m.host.pushTraits).not.toHaveBeenCalled();
  chart.applyConfig?.({showVolume:false,upColor:"#00c853"});
  expect(m.host.pushTraits).toHaveBeenLastCalledWith({config:{showVolume:false,upColor:"#00c853"}});
  chart.applyConfig?.({showVolume:false,upColor:"#00c853"});
  expect(m.host.pushTraits).toHaveBeenCalledTimes(1);
  chart.dispose();
  m.container.remove();
});
