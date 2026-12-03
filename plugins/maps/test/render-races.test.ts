// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {afterEach,expect,test,vi} from "vitest";
const calls=vi.hoisted(()=>({created:0,read:vi.fn()}));
vi.mock("maplibre-gl",()=>({Map:class {constructor(){calls.created++;}addControl(){}on(){}remove(){}},NavigationControl:class{},Popup:class{},Marker:class{},setWorkerUrl:vi.fn(),setWorkerCount:vi.fn(),addProtocol:vi.fn(),removeProtocol:vi.fn()}));
vi.mock("../src/formats",()=>({readMapFile:calls.read}));
import {render,type Model} from "../src/render";
afterEach(()=>{vi.unstubAllGlobals();calls.created=0;calls.read.mockReset();});
function setup(){
 vi.stubGlobal("ResizeObserver",class{observe(){}disconnect(){}});vi.stubGlobal("URL",{createObjectURL:()=>"blob:synthetic",revokeObjectURL:()=>{}});
 const state:Record<string,unknown>={data:{kml:"first"},params:{},widgetData:{}};
 const listeners=new Map<string,()=>void>();
 const model:Model={get:k=>state[k],set:(k,v)=>{state[k]=v;},save_changes:()=>{},on:(k,fn)=>{listeners.set(k,fn);},off:k=>{listeners.delete(k);}};
 const invoke=vi.fn().mockImplementation((_name,args)=>{
  const bytes=args.path==='assets/geography.json' ? new TextEncoder().encode(JSON.stringify({version:1,attribution:'Synthetic',regions:{countries:{features:[]}},places:[],regionNames:{},countryNames:{}})) : new Uint8Array([1]);
  return Promise.resolve([{size:bytes.length},[new DataView(bytes.buffer)]]);
 });
 return {state,listeners,model,invoke};
}
const converted={geojson:{type:"FeatureCollection",features:[]},images:{},warnings:[]};
test("a late converted file cannot replace the newer map",async()=>{
 const s=setup();let first!:(v:unknown)=>void,second!:(v:unknown)=>void;
 calls.read.mockImplementationOnce(()=>new Promise(resolve=>{first=resolve;})).mockImplementationOnce(()=>new Promise(resolve=>{second=resolve;}));
 const dispose=await render({model:s.model,el:document.createElement('div'),experimental:{invoke:s.invoke}});
 s.state.data={kml:'second'};s.listeners.get('change:data')!();
 first(converted);await Promise.resolve();expect(calls.created).toBe(0);
 second(converted);await Promise.resolve();expect(calls.created).toBe(1);dispose();
});
test("disposal while a file is converting cannot create a map",async()=>{
 const s=setup();let finish!:(v:unknown)=>void;calls.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const dispose=await render({model:s.model,el:document.createElement('div'),experimental:{invoke:s.invoke}});dispose();
 finish(converted);await Promise.resolve();expect(calls.created).toBe(0);
});
