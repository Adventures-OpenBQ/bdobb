// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it,vi} from "vitest";
import {mountLiveChart} from "./mountLiveChart";
import {startPluginHost, type PluginHostOptions} from "./plugins/host";
import {readManifest} from "./plugins/manifest";
import manifest from "../../plugins/live-charts/plugin.json";
import {loadBundle} from "./plugins/packages";
import type {ResolvedPluginWidget} from "./plugins/manifest";

vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>true}));
vi.mock("virtual:bdobb-live-charts",()=>({load:async()=>({entry:"export default {}",css:""})}));
vi.mock("./plugins/host",()=>({startPluginHost:vi.fn()}));
vi.mock("./plugins/packages",()=>({loadBundle:vi.fn()}));

const options = {theme:"dark",colors:{},showVolume:true,barSeconds:60} as const;
const bar = {time:60,open:10,high:12,low:8,close:11,volume:100};
function setup(addIn?: ResolvedPluginWidget) {
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const host = {pushTraits:vi.fn(),dispose:vi.fn(),setScheme:vi.fn(),callExport:vi.fn()};
  let lifecycle: PluginHostOptions;
  vi.mocked(startPluginHost).mockImplementation((_window,config)=>{ lifecycle=config; return host; });
  const mounting = mountLiveChart(container, options, "MSFT", controller.signal, vi.fn(), addIn);
  return {container,controller,host,mounting,config:()=>lifecycle};
}

it("isolates the native package, pushes tail updates and releases the frame",async()=>{
  expect(readManifest(manifest).ok).toBe(true);
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  expect(m.config().initialTraits).toEqual({symbol:"MSFT",options,theme:"dark"});
  expect(m.container.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]); chart.updateBar({...bar,volume:104}); chart.updateBar({...bar,volume:110});
  chart.setBars([{...bar,volume:110}]);
  const next={...bar,time:120};
  chart.setBars([{...bar,volume:110},next]);
  await vi.waitFor(()=>expect(m.host.pushTraits).toHaveBeenCalledTimes(2));
  expect(m.host.pushTraits.mock.calls).toEqual([
    [{paint:{kind:"replace",bars:[bar]}}],
    [{paint:{kind:"update",bars:[{...bar,volume:110},next]}}],
  ]);
  chart.dispose();
  expect(m.container.childElementCount).toBe(0);
  expect(m.host.dispose).toHaveBeenCalledTimes(1);
  m.container.remove();
});

it("aborts a replaced frame before the guest becomes ready",async()=>{
  const m=setup();
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  m.controller.abort();
  await expect(m.mounting).rejects.toMatchObject({name:"AbortError"});
  expect(m.container.childElementCount).toBe(0);
  expect(m.host.dispose).toHaveBeenCalledTimes(1);
  m.container.remove();
});

it("draws with an installed add-in's verified bundle, through the same traits and paint batching",async()=>{
  const entry=new TextEncoder().encode("export default {render(){}}").buffer;
  vi.mocked(loadBundle).mockResolvedValue({entry,styles:[".kline{}"]});
  const addIn={plugin:{id:"bdobb-kline-charts",version:"0.1.0"},widget:{id:"live_chart_kline"}} as unknown as ResolvedPluginWidget;
  const m=setup(addIn);
  await vi.waitFor(()=>expect(m.config()).toBeDefined());
  expect(loadBundle).toHaveBeenCalledWith(addIn.plugin);
  expect(new TextDecoder().decode(m.config().module)).toBe("export default {render(){}}");
  // A copy: the host transfers the module, which must not detach the cached bundle.
  expect(m.config().module).not.toBe(entry);
  expect(m.config().styles).toEqual([".kline{}"]);
  expect(m.config().initialTraits).toEqual({symbol:"MSFT",options,theme:"dark"});
  expect(m.config().permissions).toEqual([]);
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.setBars([bar]);
  expect(m.host.pushTraits).toHaveBeenCalledWith({paint:{kind:"replace",bars:[bar]}});
  chart.dispose();
  expect(m.container.childElementCount).toBe(0);
  m.container.remove();
});

it("rejects when an installed add-in fails its integrity check, leaving no frame",async()=>{
  vi.mocked(loadBundle).mockRejectedValue(new Error("entry.js was altered"));
  const addIn={plugin:{id:"bdobb-kline-charts",version:"0.1.0"},widget:{id:"live_chart_kline"}} as unknown as ResolvedPluginWidget;
  const m=setup(addIn);
  await expect(m.mounting).rejects.toThrow("entry.js was altered");
  expect(m.container.childElementCount).toBe(0);
  m.container.remove();
});
