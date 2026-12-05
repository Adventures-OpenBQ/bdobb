// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it,vi} from "vitest";
import {mountLiveChart} from "./mountLiveChart";
import {startPluginHost, type PluginHostOptions} from "./plugins/host";
import {readManifest} from "./plugins/manifest";
import manifest from "../../plugins/live-charts/plugin.json";

vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>true}));
vi.mock("virtual:bdobb-live-charts",()=>({load:async()=>({entry:"export default {}",css:""})}));
vi.mock("./plugins/host",()=>({startPluginHost:vi.fn()}));

const options = {theme:"dark",colors:{},showVolume:true,barSeconds:60} as const;
const bar = {time:60,open:10,high:12,low:8,close:11,volume:100};
function setup() {
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const host = {pushTraits:vi.fn(),dispose:vi.fn(),setScheme:vi.fn(),callExport:vi.fn(),sendEvent:vi.fn()};
  let lifecycle: PluginHostOptions;
  vi.mocked(startPluginHost).mockImplementation((_window,config)=>{ lifecycle=config; return host; });
  const mounting = mountLiveChart(container, options, "MSFT", controller.signal, vi.fn());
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
