// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {afterEach,expect,test,vi} from 'vitest';
const calls=vi.hoisted(()=>({addSource:vi.fn(),addLayer:vi.fn(),visibility:vi.fn(),protocol:vi.fn(),removeProtocol:vi.fn(),read:vi.fn()}));
vi.mock('maplibre-gl',()=>({Map:class {addControl(){}on(name:string,fn:()=>void){if(name==='load')queueMicrotask(fn);}addSource=calls.addSource;addLayer=calls.addLayer;setLayoutProperty=calls.visibility;remove(){}},NavigationControl:class{},Popup:class{},Marker:class{},setWorkerUrl:vi.fn(),setWorkerCount:vi.fn(),addProtocol:calls.protocol,removeProtocol:calls.removeProtocol}));
vi.mock('../src/formats',()=>({readMapFile:calls.read}));
import {render,type Model} from '../src/render';
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();document.body.replaceChildren();});
async function run(data:unknown,widgetData:unknown){
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('URL',{createObjectURL:()=> 'blob:synthetic',revokeObjectURL:()=>{}});
 const state:Record<string,unknown>={data,widgetData,params:{}};
 const model:Model={get:k=>state[k],set:(k,v)=>{state[k]=v;},save_changes:()=>{},on:()=>{},off:()=>{}};
 const invoke=vi.fn().mockImplementation((_name,args)=>{const bytes=args.path==='assets/geography.json'?new TextEncoder().encode(JSON.stringify({version:1,attribution:'Synthetic',regions:{countries:{features:[]}},places:[],regionNames:{},countryNames:{}})):new Uint8Array([1]);return Promise.resolve([{size:bytes.length},[new DataView(bytes.buffer)]]);});
 const el=document.createElement('div');document.body.append(el);const dispose=await render({model,el,experimental:{invoke}});await Promise.resolve();return {el,dispose,invoke};
}
test('renderer installs the declared source protocol and selected source, with lazy disabled controls',async()=>{
 const r=await run({layers:[{kind:'source',source:'tiles'}]},{map:{sources:[{id:'tiles',kind:'raster-tiles'},{id:'off',kind:'geojson'}]}});
 try{expect(calls.protocol).toHaveBeenCalledWith('bdobb-map',expect.any(Function));
 expect(calls.addSource).toHaveBeenCalledWith('declared-tiles',expect.objectContaining({type:'raster'}));
 expect(calls.addSource).not.toHaveBeenCalledWith('declared-off',expect.anything());
 expect(r.el.querySelectorAll('input[data-resource-id]')).toHaveLength(2);
 expect(r.el.textContent).not.toMatch(/pending.*adapter/);
 }finally{r.dispose();}expect(calls.removeProtocol).toHaveBeenCalledWith('bdobb-map');
});
test('renderer draws embedded KMZ pictures with the archive-scoped protocol',async()=>{
 calls.read.mockResolvedValue({geojson:{type:'FeatureCollection',features:[{type:'Feature',properties:{'@geometry-type':'groundoverlay',icon:'photo.png'},geometry:{type:'Polygon',coordinates:[[[-2,0],[2,0],[2,3],[-2,3],[-2,0]]]}}]},images:{'photo.png':new Uint8Array([1,2])},warnings:[]});
 const r=await run({kmz:'AA=='},{});
 try{expect(calls.addSource).toHaveBeenCalledWith('embedded-0',expect.objectContaining({type:'image',url:'bdobb-map://embedded/photo.png'}));expect(r.el.textContent).not.toMatch(/pending.*adapter/);const toggle=r.el.querySelector<HTMLInputElement>('input[type=checkbox]')!;expect(toggle).toBeTruthy();toggle.click();expect(calls.visibility).toHaveBeenCalledWith('embedded-0-image','visibility','none');}finally{r.dispose();}
});
