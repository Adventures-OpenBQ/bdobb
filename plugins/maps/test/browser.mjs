// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
/* global window, document, Image, structuredClone */
import console from "node:console";
import process from "node:process";
import {Buffer} from "node:buffer";
import {referenceBridge} from "./reference-bridge.mjs";
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile,mkdir,writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname,join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root=dirname(fileURLToPath(import.meta.url)),output=process.argv[2],mode=process.argv[3]??"normal";
if(!output)throw Error("Provide an evidence output directory");await mkdir(output,{recursive:true});
const fixtures=JSON.parse(await readFile(join(root,"fixtures/reference.json"),"utf8"));
const fixture=fixtures.find(f=>f.id==="maps_points" && f.params.place_by==="coordinates");
const entry=(await readFile(join(root,"../dist/entry.js"))).toString("base64"),worker=(await readFile(join(root,"../dist/assets/worker.cjs"))).toString("base64"),css=await readFile(join(root,"../dist/entry.css"),"utf8");
const geography=(await readFile(join(root,"../dist/assets/geography.json"))).toString("base64");
let bridge;
if(process.env.OBQ_MAP_REFERENCE_CONTAINER)bridge=await referenceBridge(fixtures.find(f=>f.id==='maps_sources').mapping.map.sources,process.env.OBQ_MAP_REFERENCE_CONTEXT,process.env.OBQ_MAP_REFERENCE_CONTAINER,process.env.OBQ_MAP_REFERENCE_OWNER);
const boot=`const unbase=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const state=${JSON.stringify({data:fixture.payload,widgetData:fixture.mapping,params:fixture.params,theme:{mode:"dark"}})};
const listeners={};window.testModel={get:k=>state[k],set:(k,v)=>state[k]=v,save_changes:()=>{},on:(k,fn)=>(listeners[k]??=[]).push(fn),off:(k,fn)=>listeners[k]=(listeners[k]??[]).filter(x=>x!==fn)};
window.changeInput=(k,v)=>{state[k]=v;for(const fn of listeners['change:'+k]??[])fn();};
window.replaceInput=(data,widgetData,params)=>{Object.assign(state,{data,widgetData,params,state:{}});for(const fn of listeners['change:data']??[])fn();};
const style=document.createElement('style');style.textContent=${JSON.stringify(css)};document.head.append(style);
try{const module=await import(URL.createObjectURL(new Blob([unbase(${JSON.stringify(entry)})],{type:'text/javascript'})));
window.disposeMap=await module.render({model:window.testModel,el:document.querySelector('main'),experimental:{invoke:async(name,args)=>{if(name==='core:map:cancel')return [await window.hostMapResource(name,args),[]];if(name==='core:map:resource'){const result=await window.hostMapResource(name,args);const bytes=unbase(result.base64);return [{size:bytes.length},[new DataView(bytes.buffer)]];}if(name!=='core:asset:read'||!['assets/worker.cjs','assets/geography.json'].includes(args.path))throw Error('unexpected host command');const bytes=unbase(args.path==='assets/geography.json' ? ${JSON.stringify(geography)} : ${JSON.stringify(mode==="bad-worker" ? Buffer.from("throw new Error(\"synthetic worker failure\")").toString("base64") : worker)});return [{size:bytes.length},[new DataView(bytes.buffer)]];}}});}catch(e){document.querySelector('main').textContent='BOOT ERROR: '+e.message;}`;
const hash=createHash("sha256").update(boot).digest("base64");
const csp=`default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src 'sha256-${hash}' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-src 'none'`;
const inner=`<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body,main{height:100%;margin:0}</style><main></main><script type="module">${boot}</script>`;
const html=`<!doctype html><style>html,body{margin:0}iframe{width:900px;height:600px;border:0}</style><iframe sandbox="allow-scripts" srcdoc="${inner.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')}"></iframe>`;
const server=createServer((_req,res)=>{res.writeHead(200,{"content-type":"text/html"});res.end(html);});await new Promise(r=>server.listen(0,"127.0.0.1",r));const address=server.address();
const browser=await chromium.launch({headless:true,args:mode==="no-webgl" ? ["--disable-webgl"] : ["--enable-webgl","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1000,height:700},hasTouch:mode==="globe"});const errors=[],requests=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
if(bridge)await page.exposeBinding('hostMapResource',(_source,name,args)=>bridge.invoke(name,args));
let result={status:"FAIL",errors,requests};
try{
 await page.goto(`http://127.0.0.1:${address.port}`);const frame=page.frames().find(f=>f.parentFrame());assert(frame);
 await frame.waitForSelector('.bdobb-maps-status');
 if(mode==="globe"){
  const data={view:{projection:"globe",center:[30,10]},table:{title:"Shipping",headers:["Rank","Port","Traffic"],rows:[[1,"East",9],[2,"West",7]]},
    points:[{lon:30,lat:10,radius:7,markerColor:"#ff0022",details:"East <b>9</b>"},{lon:-80,lat:24,details:"West 7"}]};
  await frame.evaluate(payload=>window.replaceInput(payload,{},{}),data);
  await frame.waitForFunction(()=>document.querySelector(".bdobb-maps[data-projection=globe]")?.getAttribute("aria-busy")==="false");
  const canvas=frame.locator(".maplibregl-canvas"),box=await canvas.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  assert.equal(await frame.locator("tbody tr").count(),2);
  await page.screenshot({path:join(output,"initial.png")});
  await page.touchscreen.tap(x+11,y);
  await frame.locator(".maplibregl-popup-content").filter({hasText:"East <b>9</b>"}).waitFor();
  assert.equal(await frame.locator(".maplibregl-popup-content b").count(),0);
  await page.screenshot({path:join(output,"touch-details.png")});
  await frame.locator(".maplibregl-popup-close-button").click();
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+88,y+20,{steps:10});await page.mouse.up();
  await frame.waitForFunction(()=>Math.abs((window.testModel.get("state")?.viewport?.center?.[0]??30)-30)>2);
  const camera=await frame.evaluate(()=>window.testModel.get("state").viewport);
  await page.screenshot({path:join(output,"rotated.png")});
  await page.locator("iframe").evaluate(el=>el.style.width="700px");
  await frame.waitForFunction(()=>document.querySelector(".maplibregl-canvas")?.clientWidth===420);
  assert.deepEqual(await frame.evaluate(()=>window.testModel.get("state").viewport),camera);
  await frame.evaluate(()=>window.disposeMap());
  assert.equal(requests.filter(u=>/^https?:/.test(u)).length,1);assert.deepEqual(errors,[]);
  result={...result,status:"PASS",initial:data.view,afterDrag:camera,nearbyTouchOpenedDetails:true,tableRows:2};
 } else if(mode!=="normal") {
  await frame.waitForFunction(()=>/worker failed|WebGL/i.test(document.querySelector('.bdobb-maps-status')?.textContent??''),undefined,{timeout:15000});
  assert(!errors.some(e=>e.includes("dispatchEvent")));
  result={...result,status:'PASS',failure_mode:mode,message:await frame.locator('.bdobb-maps-status').textContent()};
  await page.screenshot({path:join(output,'expected-failure.png')});
 } else {
 await frame.waitForFunction(()=>/features/.test(document.querySelector('.bdobb-maps-status')?.textContent??''),undefined,{timeout:15000});
 const status=await frame.locator('.bdobb-maps-status').textContent();assert(status.startsWith(fixture.payload.length+' features'));
 await frame.waitForTimeout(1200);const canvas=frame.locator('.maplibregl-canvas');assert(await canvas.isVisible());await page.screenshot({path:join(output,'points.png')});
 const before=await canvas.boundingBox();await page.locator('iframe').evaluate(el=>el.style.width='650px');await frame.waitForTimeout(200);const after=await canvas.boundingBox();assert(before.width>after.width);
 await frame.getByRole('checkbox').first().uncheck();await frame.waitForTimeout(100);await page.screenshot({path:join(output,'hidden.png')});
 const flat=fixtures.find(f=>f.id==="maps_footprints" && f.params.extrude==="off");
 await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),flat);
 await frame.waitForFunction(()=>document.querySelector(".bdobb-maps")?.getAttribute("aria-busy")==="false");
 for(const [width,height] of [[550,310],[320,230],[550,310]]) {
   await page.locator("iframe").evaluate((el,[w,h])=>{el.style.width=w+"px";el.style.height=h+"px";},[width,height]);
   await frame.waitForFunction(w=>document.querySelector(".maplibregl-canvas").clientWidth===w,width);
   const credit=frame.locator(".maplibregl-ctrl-attrib");
   if(!await credit.locator(".maplibregl-ctrl-attrib-inner").isVisible())await credit.locator("summary").click();
   await frame.waitForTimeout(250);
   const rect=await credit.evaluate(el=>el.getBoundingClientRect().toJSON());
   // Reveal the pixels behind the credit without changing its layout.
   await credit.evaluate(el=>el.style.opacity="0");
   const image=await page.locator("iframe").screenshot();
   await credit.evaluate(el=>el.style.opacity="");
   const hidden=await page.evaluate(async ({bytes,rect})=>{
     const img=new Image();img.src="data:image/png;base64,"+bytes;await img.decode();
     const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
     const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
     const {data}=ctx.getImageData(Math.ceil(rect.x),Math.ceil(rect.y),Math.floor(rect.width),Math.floor(rect.height));
     let count=0;
     for(let i=0;i<data.length;i+=4)if(data[i]>180 && data[i+1]>110 && data[i+2]<90)count++;
     return count;
   },{bytes:image.toString("base64"),rect});
   assert.equal(hidden,0,"Building outline pixels under expanded attribution at "+width+"x"+height);
 }
 await page.locator("iframe").evaluate(el=>{el.style.width="650px";el.style.height="600px";});
 const ca=fixtures.find(f=>f.id==="maps_group_map" && f.params.state==="CA");
 const tx=fixtures.find(f=>f.id==="maps_group_map" && f.params.state==="TX");
 const ia=fixtures.find(f=>f.id==="maps_group_map" && f.params.state==="IA");
 await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),ia);
 await frame.getByText("Des Moines",{exact:true}).waitFor();
 await frame.evaluate(c=>{
   window.changeInput("params",c.params);
   window.changeInput("data",c.payload);
 },ca);
 await frame.getByText("San Francisco",{exact:true}).waitFor();
 // Expanded attribution must leave all linked California tags readable as the card resizes.
 for(const [width,height] of [[320,230],[900,600],[320,230]]) {
   await page.locator("iframe").evaluate((el,[w,h])=>{el.style.width=w+"px";el.style.height=h+"px";},[width,height]);
   await frame.waitForFunction(w=>document.querySelector(".maplibregl-canvas").clientWidth===w,width);
   const credit=frame.locator(".maplibregl-ctrl-attrib");
   if(!await credit.locator(".maplibregl-ctrl-attrib-inner").isVisible())await credit.locator("summary").click();
   await frame.waitForTimeout(250);
   const labels=await frame.locator(".maplibregl-marker").evaluateAll(nodes=>{
     const credit=document.querySelector(".maplibregl-ctrl-attrib").getBoundingClientRect();
     const canvas=document.querySelector(".maplibregl-canvas").getBoundingClientRect();
     return nodes.filter(node=>{
       const r=node.getBoundingClientRect();
       return r.left>=canvas.left && r.right<=canvas.right && r.top>=canvas.top && r.bottom<=canvas.bottom &&
         (r.bottom<=credit.top || r.top>=credit.bottom || r.right<=credit.left || r.left>=credit.right);
     }).map(node=>node.textContent).sort();
   });
   assert.deepEqual(labels,["Los Angeles","San Diego","San Francisco"],"Readable California tags at "+width+"x"+height);
 }
 await page.locator("iframe").screenshot({path:join(output,"linked-california-restored.png")});
 await page.locator("iframe").evaluate(el=>{el.style.width="650px";el.style.height="600px";});
 await frame.getByRole("button",{name:"Zoom in",exact:true}).click();
 await frame.waitForFunction(()=>window.testModel.get("state")?.viewport?.zoom>0);
 await frame.evaluate(c=>{
   window.changeInput("params",c.params);
   window.changeInput("data",c.payload);
 },tx);
 await frame.getByText("Houston",{exact:true}).waitFor({state:"attached"});
 await frame.waitForFunction(()=>document.querySelector(".bdobb-maps")?.getAttribute("aria-busy")==="false");
 const visibleStores=await frame.locator(".maplibregl-marker").evaluateAll(nodes=>{
   const canvas=document.querySelector(".maplibregl-canvas").getBoundingClientRect();
   return nodes.filter(marker=>{
     const point=marker.getBoundingClientRect();
     return point.left>=canvas.left && point.right<=canvas.right && point.top>=canvas.top && point.bottom<=canvas.bottom;
   }).map(marker=>marker.textContent).sort();
 });
 assert.deepEqual(visibleStores,["Austin","Dallas","Houston","San Antonio"]);
 await page.screenshot({path:join(output,"linked-texas.png")});
 const scenarios=[],checked=new Set([JSON.stringify({id:fixture.id,params:fixture.params})]);
 for(const [id,param] of [["maps_marks","signs"],["maps_marks","ranks"],["maps_marks","categories"],["maps_flows","lines"],["maps_flows","arrows"],["maps_footprints","off"],["maps_footprints","on"],["maps_density","heat"],["maps_density","clusters"],["maps_layers","tilted"],["maps_file","geojson"],["maps_file","kml"],["maps_file","gpx"],["maps_file","kmz"],["maps_file","shapefile"],["maps_points","city"],["maps_regions","states"],["maps_regions","counties"],["maps_regions","countries"],["maps_regions","provinces"],["maps_flows","flows"],["maps_density","columns"]]) {
  const c=fixtures.find(f=>f.id===id && Object.values(f.params).includes(param));assert(c);
  await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),c);
  await frame.waitForFunction(()=>/features/.test(document.querySelector('.bdobb-maps-status')?.textContent??''),undefined,{timeout:10000});
  await frame.waitForTimeout(350);const text=await frame.locator('.bdobb-maps-status').textContent();assert(!/failed/i.test(text));
  const payload=c.payload;
  const expected=Array.isArray(payload) ? payload.length : payload.features?.length ?? payload.points?.length ?? payload.regions?.items.length ?? (payload.layers ? payload.layers.reduce((n,l)=>n+(l.points?.length??l.shapes?.length??l.flows?.length??l.regions?.items.length??0),0) : ({geojson:17,kml:28,gpx:3,kmz:29,shapefile:12})[param]);
  assert(text.startsWith(expected+' features'),`${id}/${param}: expected ${expected}, got ${text}`);
  if(id==='maps_marks' && param==='signs'){
   const labels=await frame.locator('.maplibregl-marker').allTextContents();
   assert.deepEqual(labels,payload.filter(row=>row.tag!=null || row.marker!=null).map(row=>String(row.tag??(row.marker==='star'?'★':row.marker))));
  }
  checked.add(JSON.stringify({id:c.id,params:c.params}));scenarios.push({id,param,status:text});await page.screenshot({path:join(output,`${id}-${param}.png`)});
 }
 // Capture the unmodified example before substituting controlled values for the pixel checks.
 const example=fixtures.find(f=>f.id==="maps_regions" && f.params.level==="states");
 // Compare actual WebGL pixels with the legend using known interior locations.
 const states=structuredClone(example);
 const rates={CA:0,TX:5,ND:10,WY:null};
 for(const item of states.payload.regions.items)item.value=Object.hasOwn(rates,item.code)?rates[item.code]:5;
 for(const [theme,width] of [["dark",650],["light",320]]) {
   await page.locator("iframe").evaluate((el,w)=>el.style.width=w+"px",width);
   await frame.evaluate(({example,theme})=>{
     window.changeInput("theme",{mode:theme});
     window.replaceInput(example.payload,example.mapping,example.params);
   },{example,theme});
   await frame.waitForFunction(()=>document.querySelector(".bdobb-maps")?.getAttribute("aria-busy")==="false");
   await page.locator("iframe").screenshot({path:join(output,"unemployment-"+theme+".png")});
   await frame.evaluate(({states,theme})=>{
     window.changeInput("theme",{mode:theme});
     window.replaceInput(states.payload,states.mapping,states.params);
   },{states,theme});
   await frame.waitForFunction(()=>document.querySelector(".bdobb-maps")?.getAttribute("aria-busy")==="false");
   assert.deepEqual(await frame.locator(".bdobb-maps-ticks span").allTextContents(),["0","5","10"]);
   assert(await frame.getByText("No value",{exact:true}).isVisible());
   if(width===320) {
     await page.evaluate(()=>{
       document.body.style.paddingTop="160px";
       document.body.style.paddingBottom="160px";
       window.scrollTo(0,128);
     });
     assert(await page.evaluate(()=>window.scrollY>0));
   }
   const attribution=frame.locator(".maplibregl-ctrl-attrib");
   const toggle=attribution.locator("summary");
   for(const expanded of [false,true]) {
     await toggle.click();
     assert.equal(await attribution.locator(".maplibregl-ctrl-attrib-inner").isVisible(),expanded);
     const layout=await attribution.evaluate((el,expanded)=>{
       const rect=node=>node.getBoundingClientRect();
       const status=rect(document.querySelector(".bdobb-maps-status"));
       const canvas=rect(document.querySelector(".maplibregl-canvas"));
       const box=rect(el);
       const button=rect(el.querySelector("summary"));
       const content=el.querySelector(".maplibregl-ctrl-attrib-inner");
       const range=document.createRange();range.selectNodeContents(content);
       const lines=expanded ? [...range.getClientRects()].filter(r=>r.width && r.height) : [];
       return {text:content.textContent,visibleLines:lines.length,
         inside:box.left>=canvas.left && box.right<=canvas.right && box.bottom<=status.top,
         readable:lines.every(r=>r.left>=box.left && r.right<=box.right+1 &&
           r.top>=box.top && r.bottom<=box.bottom+1 &&
           (r.right<=button.left || r.left>=button.right || r.bottom<=button.top || r.top>=button.bottom))};
     },expanded);
     assert(layout.inside && layout.readable,JSON.stringify({width,expanded,layout}));
     if(expanded)assert(layout.visibleLines && /Natural Earth.*Census.*us-atlas/.test(layout.text));
     scenarios.push({id:"attribution",theme,width,expanded,...layout});
   }
   const positions=await frame.evaluate(()=>{
     if(document.querySelector(".bdobb-maps-inset-label"))throw Error("Unexpected inset label");
     const map=document.querySelector(".maplibregl-canvas").getBoundingClientRect();
     const controls=document.querySelector(".bdobb-maps-layers").getBoundingClientRect();
     const status=document.querySelector(".bdobb-maps-status").getBoundingClientRect();
     if(controls.bottom>map.top+1 || status.top<map.bottom-1)throw Error("Panel overlaps map");
     const y=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))*180/Math.PI;
     // Project the fixture's known bounds with the renderer's 25px fit padding.
     const scale=Math.min((map.width-50)/65,(map.height-50)/(y(50)-y(22)));
     const centerY=(y(50)+y(22))/2;
     return [[-120,37],[-99,31],[-100,47],[-107.5,43]].map(([lon,lat])=>[
       Math.round(map.left+map.width/2+(lon+98.5)*scale),
       Math.round(map.top+map.height/2-(y(lat)-centerY)*scale)]);
   });
   const png=await page.locator("iframe").screenshot({path:join(output,"state-scale-"+theme+".png")});
   const pixels=await page.evaluate(async({positions,encoded})=>{
     const img=new Image();img.src="data:image/png;base64,"+encoded;await img.decode();
     const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
     const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
     return positions.map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
   },{positions,encoded:png.toString("base64")});
   const expected=[[255,241,184],[217,138,119],[178,34,54],[100,116,139]];
   assert(pixels.every((rgb,i)=>rgb.every((v,j)=>Math.abs(v-expected[i][j])<=3)),JSON.stringify({theme,positions,pixels}));
   scenarios.push({id:"state-scale",theme,width,pixels});
 }
 await page.evaluate(()=>{document.body.style.padding="";window.scrollTo(0,0);});
 await page.locator("iframe").evaluate(el=>el.style.width="650px");
 // Maximize an automatically fitted US map, then resize again with a user camera.
 await page.locator("iframe").evaluate(el=>el.style.width="320px");
 await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),example);
 await frame.waitForFunction(()=>document.querySelector(".bdobb-maps")?.getAttribute("aria-busy")==="false");
 async function statePixelWidth() {
   const png=await frame.locator(".maplibregl-canvas").screenshot();
   return page.evaluate(async encoded=>{
     const img=new Image();img.src="data:image/png;base64,"+encoded;await img.decode();
     const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
     const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
     const data=ctx.getImageData(0,0,c.width,c.height).data;
     let left=c.width,right=-1;
     for(let i=0;i<data.length;i+=4){
       if(data[i]>165 && data[i]-data[i+2]>50){
         const x=i/4%c.width;left=Math.min(left,x);right=Math.max(right,x);
       }
     }
     return right-left+1;
   },png.toString("base64"));
 }
 const small=await statePixelWidth();
 await page.locator("iframe").evaluate(el=>el.style.width="900px");
 await frame.waitForFunction(()=>document.querySelector(".maplibregl-canvas").clientWidth===900);
 await frame.waitForTimeout(300);
 const large=await statePixelWidth();
 assert(small>200 && large>2*small,`Auto-fit drawn widths: ${small} → ${large}`);
 assert.equal(await frame.evaluate(()=>window.testModel.get("state")?.viewport),undefined);
 await page.locator("iframe").screenshot({path:join(output,"states-maximized.png")});
 await frame.getByRole("button",{name:"Zoom in",exact:true}).click();
 await frame.waitForFunction(()=>window.testModel.get("state")?.viewport?.zoom>0);
 const userCamera=await frame.evaluate(()=>window.testModel.get("state").viewport);
 await page.locator("iframe").evaluate(el=>el.style.width="650px");
 await frame.waitForFunction(()=>document.querySelector(".maplibregl-canvas").clientWidth===650);
 assert.deepEqual(await frame.evaluate(()=>window.testModel.get("state").viewport),userCamera);
 scenarios.push({id:"us-map-auto-fit",small,large,manual_camera_preserved:true});
 const timeline=fixtures.find(f=>f.id==='maps_time');checked.add(JSON.stringify({id:timeline.id,params:timeline.params}));
 await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),timeline);
 await frame.getByLabel('Map time').waitFor({timeout:10000});
 assert.equal(await frame.getByLabel('Map time').inputValue(),'2025');
 await frame.getByLabel('Map time').selectOption('2020');
 await frame.waitForFunction(()=>document.querySelector('.bdobb-maps-status')?.textContent.startsWith('51 features'),undefined,{timeout:10000});
 assert.equal(await frame.evaluate(()=>window.testModel.get('state').time),2020);
 scenarios.push({id:'maps_time',param:'2020',status:await frame.locator('.bdobb-maps-status').textContent()});
 await page.screenshot({path:join(output,'maps_time-2020.png')});
 const ticks=await frame.locator('.bdobb-maps-ticks span').allTextContents();assert.equal(new Set(ticks).size,3);
 await frame.getByRole('checkbox').first().uncheck();
 await frame.getByRole('button',{name:'Zoom in',exact:true}).click();
 await frame.waitForFunction(()=>window.testModel.get('state').viewport?.zoom>0,undefined,{timeout:10000});
 const savedZoom=await frame.evaluate(()=>window.testModel.get('state').viewport.zoom);
 await frame.evaluate(()=>window.changeInput('theme',{mode:'light'}));
 await frame.waitForFunction(()=>document.querySelector('.bdobb-maps')?.getAttribute('aria-busy')==='false',undefined,{timeout:15000});
 assert.equal(await frame.getByLabel('Map time').inputValue(),'2020');assert.equal(await frame.getByRole('checkbox').first().isChecked(),false);
 await frame.getByRole('button',{name:'Zoom in',exact:true}).click();
 await frame.waitForFunction(z=>window.testModel.get('state').viewport?.zoom>z+0.7,savedZoom,{timeout:10000});
 scenarios.push({id:'maps_time',param:'rerender-state',visibility_restored:true,year_restored:true,viewport_restored:true,distinct_legend_ticks:ticks.length});
 await page.screenshot({path:join(output,'maps_time-restored-state.png')});
 if(bridge){
  for(const param of ['none','demo-temperature','demo-terrain','demo-districts','demo-radar','demo-grid']){
   const c=fixtures.find(f=>f.id==='maps_sources' && f.params.turn_on===param);const before=bridge.calls.length;
   await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),c);
   await frame.waitForFunction(()=>/features/.test(document.querySelector('.bdobb-maps-status')?.textContent??''),undefined,{timeout:15000});
   await frame.waitForFunction(()=>document.querySelector('.bdobb-maps')?.getAttribute('aria-busy')==='false',undefined,{timeout:30000});
   const calls=bridge.calls.slice(before);if(param==='none')assert.equal(calls.length,0);else assert(calls.some(call=>call.id===param));
   checked.add(JSON.stringify({id:c.id,params:c.params}));scenarios.push({id:'maps_sources',param,status:await frame.locator('.bdobb-maps-status').textContent(),resources:calls.length});await page.screenshot({path:join(output,'maps_sources-'+param+'.png')});
  }
 }
 for(const c of fixtures){
  const key=JSON.stringify({id:c.id,params:c.params});if(checked.has(key) || (c.id==='maps_sources' && !bridge))continue;
  await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),c);
  await frame.waitForFunction(()=>document.querySelector('.bdobb-maps')?.getAttribute('aria-busy')==='false',undefined,{timeout:15000});
  const text=await frame.locator('.bdobb-maps-status').textContent(),payload=c.payload;
  const expected=Array.isArray(payload)?payload.length:payload.layers.reduce((n,l)=>n+(l.points?.length??l.shapes?.length??l.flows?.length??l.regions?.items.length??0),0);
  assert(text.startsWith(expected+' features'),key+': '+text);assert(!/unavailable|failed|pending/i.test(text));checked.add(key);scenarios.push({id:c.id,params:c.params,status:text});
 }
 await frame.evaluate(()=>window.replaceInput({points:[{lat:37,lon:-122,props:{state:'CA'}}]},{},{state:'NY'}));
 await frame.waitForFunction(()=>document.querySelector('.bdobb-maps')?.getAttribute('aria-busy')==='false',undefined,{timeout:15000});
 await canvas.click();await frame.waitForFunction(()=>window.testModel.get('params').state==='CA',undefined,{timeout:5000});
 scenarios.push({id:'selection',declared_state_parameter:'CA'});
 await frame.evaluate(()=>window.changeInput('data',{points:[{lat:null,lon:0}]}));assert.match(await frame.locator('.bdobb-maps-status').textContent(),/coordinates/);
 await frame.evaluate(()=>window.disposeMap());assert.equal(await frame.locator('.bdobb-maps').count(),0);
 assert.equal(requests.filter(u=>/^https?:/.test(u)).length,1);assert.equal(errors.length,0);
 result={...result,status:'PASS',opaque_sandbox:true,connect_src_none:true,features:fixture.payload.length,resize:true,layer_toggle:true,invalid_input_message:true,disposal:true,reference_variants:checked.size,scenarios};
 }
}catch(e){result.error=e.message;await page.screenshot({path:join(output,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{bridge?.dispose();await writeFile(join(output,'RESULT.json'),JSON.stringify(result,null,2)+'\n');await browser.close();await new Promise(r=>server.close(r));}
console.log(JSON.stringify(result));
