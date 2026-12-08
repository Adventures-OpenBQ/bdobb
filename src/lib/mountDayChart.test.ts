// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {beforeEach,expect,it,vi} from "vitest";
import {mountDayChart, type DayChartBase} from "./mountDayChart";
import {startPluginHost, type PluginHostOptions} from "./plugins/host";
import {loadBundle} from "./plugins/packages";
import type {ResolvedPluginWidget} from "./plugins/manifest";

vi.mock("./plugins/host",()=>({startPluginHost:vi.fn()}));
vi.mock("./plugins/packages",()=>({loadBundle:vi.fn()}));

// The day_chart_kline widget as charting-plugins 0.3.0 declares it.
const traits = {
  meta:{bind:"meta",access:"read"}, data:{bind:"data",access:"read"}, theme:{bind:"theme",access:"read"},
  config:{bind:"config",access:"read"}, capabilities:{bind:"capabilities",access:"read"},
  symbol:{bind:"param:symbol",access:"readwrite"}, selected:{bind:"param:selected_symbol",access:"readwrite"},
  rows:{bind:"param:rows",access:"read"}, columns:{bind:"param:columns",access:"read"}, scale:{bind:"param:scale",access:"read"},
  view:{bind:"state",access:"readwrite"},
} as const;
const permissions = ["core:data:read","core:data:stream","core:params:write","core:state:write"];
const kline = {plugin:{id:"bdobb-kline-charts",version:"0.3.0"},widget:{id:"day_chart_kline",permissions,model:{traits}}} as unknown as ResolvedPluginWidget;
const data = {schema_version:1,tiles:[{symbol:"AAPL"}],logos:{}};
const base = (over: Partial<DayChartBase> = {}): DayChartBase => ({
  data, params:{symbol:"AAPL,MSFT",selected_symbol:"AAPL",rows:"",columns:"",scale:"percent",days:"2"},
  theme:{mode:"light",tokens:{card:"#fff"}}, config:{select:true,reorder:false}, state:{visible:["AAPL"]}, ...over,
});

beforeEach(() => {
  vi.mocked(loadBundle).mockReset().mockResolvedValue({entry:new TextEncoder().encode("export default {}").buffer,styles:[".day{}"]});
  vi.mocked(startPluginHost).mockReset();
});

async function setup(writes: {param: (name: string, value: unknown) => boolean; state: (value: unknown) => boolean} = {param:vi.fn(()=>true),state:vi.fn(()=>true)}) {
  const container = document.createElement("div");
  document.body.append(container);
  const host = {pushTraits:vi.fn(),sendEvent:vi.fn(),dispose:vi.fn(),setScheme:vi.fn(),callExport:vi.fn()};
  let lifecycle!: PluginHostOptions;
  vi.mocked(startPluginHost).mockImplementation((_window,config)=>{ lifecycle=config; return host; });
  const onRuntimeError = vi.fn();
  const mounting = mountDayChart(container, kline, base(), writes, new AbortController().signal, onRuntimeError);
  await vi.waitFor(()=>expect(startPluginHost).toHaveBeenCalled());
  return {container,host,mounting,writes,onRuntimeError,config:()=>lifecycle};
}

it("starts the add-in's day_chart widget on its own trait bindings, in an isolated frame",async()=>{
  const m=await setup();
  expect(loadBundle).toHaveBeenCalledWith(kline.plugin);
  expect(m.config().styles).toEqual([".day{}"]);
  expect(m.config().initialTraits).toEqual({
    meta:{pluginId:"bdobb-kline-charts",version:"0.3.0",widgetId:"day_chart_kline",instanceId:"day_chart_kline"},
    data, theme:{mode:"light",tokens:{card:"#fff"}}, config:{select:true,reorder:false},
    capabilities:["core:data:read","core:data:stream","core:default","core:params:write","core:state:write"],
    symbol:"AAPL,MSFT", selected:"AAPL", rows:"", columns:"", scale:"percent", view:{visible:["AAPL"]},
  });
  expect(m.config().writable).toEqual(["symbol","selected","view"]);
  expect(m.config().permissions).toEqual(permissions);
  expect(m.host.setScheme).toHaveBeenCalledWith("light");
  expect(m.container.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  m.container.remove();
});

it("takes the add-in's writes by binding, and echoes back only what the card took",async()=>{
  const writes={param:vi.fn((name:string):boolean=>name==="selected_symbol"),state:vi.fn(()=>true)};
  const m=await setup(writes);
  expect(m.config().onWrite({selected:"MSFT",symbol:"MSFT,AAPL",view:{visible:["MSFT"]}})).toEqual({selected:"MSFT",view:{visible:["MSFT"]}});
  expect(writes.param.mock.calls).toEqual([["selected_symbol","MSFT"],["symbol","MSFT,AAPL"]]);
  expect(writes.state).toHaveBeenCalledWith({visible:["MSFT"]});
  m.container.remove();
});

it("pushes only changed traits, data by identity, and batches quotes into one stream event per frame",async()=>{
  const m=await setup();
  m.config().onLoaded([]);
  const chart=await m.mounting;
  chart.update(base());
  expect(m.host.pushTraits).not.toHaveBeenCalled();
  chart.update(base({data:{...data}}));
  expect(m.host.pushTraits).toHaveBeenLastCalledWith({data:{...data}});
  chart.update(base({data:m.host.pushTraits.mock.lastCall![0].data, params:{symbol:"MSFT,AAPL",selected_symbol:"AAPL",rows:"",columns:"",scale:"price"}}));
  expect(m.host.pushTraits).toHaveBeenLastCalledWith({symbol:"MSFT,AAPL",scale:"price"});
  const row=(price:number)=>({symbol:"AAPL",price,change:1,change_percent:0.01,updated_ts:"2026-12-04T15:00:00.000Z"});
  chart.quotes([row(1)]); chart.quotes([row(2)]); chart.quotes([]);
  await vi.waitFor(()=>expect(m.host.sendEvent).toHaveBeenCalledTimes(1));
  expect(m.host.sendEvent).toHaveBeenCalledWith({kind:"workspace-event",name:"stream",messages:[row(1),row(2)]});
  chart.status("reconnecting");
  expect(m.host.sendEvent).toHaveBeenLastCalledWith({kind:"workspace-event",name:"stream-status",state:"reconnecting"});
  chart.scheme("dark");
  expect(m.host.setScheme).toHaveBeenLastCalledWith("dark");
  chart.dispose();
  expect(m.host.dispose).toHaveBeenCalledTimes(1);
  expect(m.container.childElementCount).toBe(0);
  m.container.remove();
});

it("reports a start failure, and a later runtime error through the callback",async()=>{
  const failing=await setup();
  failing.config().onError("load","the module threw");
  await expect(failing.mounting).rejects.toThrow("the module threw");
  const m=await setup();
  m.config().onLoaded([]);
  await m.mounting;
  m.config().onError("runtime","render failed");
  expect(m.onRuntimeError).toHaveBeenCalledWith("render failed");
  expect(m.container.childElementCount).toBe(0);
  m.container.remove(); failing.container.remove();
});
