// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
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
const boot=`const unbase=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const state=${JSON.stringify({data:fixture.payload,widgetData:fixture.mapping,params:fixture.params,theme:{mode:"dark"}})};
const listeners={};window.testModel={get:k=>state[k],set:(k,v)=>state[k]=v,save_changes:()=>{},on:(k,fn)=>(listeners[k]??=[]).push(fn),off:(k,fn)=>listeners[k]=(listeners[k]??[]).filter(x=>x!==fn)};
window.changeInput=(k,v)=>{state[k]=v;for(const fn of listeners['change:'+k]??[])fn();};
window.replaceInput=(data,widgetData,params)=>{Object.assign(state,{data,widgetData,params});for(const fn of listeners['change:data']??[])fn();};
const style=document.createElement('style');style.textContent=${JSON.stringify(css)};document.head.append(style);
try{const module=await import(URL.createObjectURL(new Blob([unbase(${JSON.stringify(entry)})],{type:'text/javascript'})));
window.disposeMap=await module.render({model:window.testModel,el:document.querySelector('main'),experimental:{invoke:async(name,args)=>{if(name!=='core:asset:read'||args.path!=='assets/worker.cjs')throw Error('unexpected host command');const bytes=unbase(${JSON.stringify(mode==="bad-worker" ? Buffer.from("throw new Error(\"synthetic worker failure\")").toString("base64") : worker)});return [{size:bytes.length},[new DataView(bytes.buffer)]];}}});}catch(e){document.querySelector('main').textContent='BOOT ERROR: '+e.message;}`;
const hash=createHash("sha256").update(boot).digest("base64");
const csp=`default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src 'sha256-${hash}' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-src 'none'`;
const inner=`<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body,main{height:100%;margin:0}</style><main></main><script type="module">${boot}</script>`;
const html=`<!doctype html><style>html,body{margin:0}iframe{width:900px;height:600px;border:0}</style><iframe sandbox="allow-scripts" srcdoc="${inner.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')}"></iframe>`;
const server=createServer((_req,res)=>{res.writeHead(200,{"content-type":"text/html"});res.end(html);});await new Promise(r=>server.listen(0,"127.0.0.1",r));const address=server.address();
const browser=await chromium.launch({headless:true,args:mode==="no-webgl" ? ["--disable-webgl"] : ["--enable-webgl","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1000,height:700}});const errors=[],requests=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
let result={status:"FAIL",errors,requests};
try{
 await page.goto(`http://127.0.0.1:${address.port}`);const frame=page.frames().find(f=>f.parentFrame());assert(frame);
 await frame.waitForSelector('.bdobb-maps-status');
 if(mode!=="normal") {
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
 const scenarios=[];
 for(const [id,param] of [["maps_marks","ranks"],["maps_marks","categories"],["maps_flows","lines"],["maps_flows","arrows"],["maps_footprints","off"],["maps_footprints","on"],["maps_density","heat"],["maps_density","clusters"],["maps_layers","tilted"]]) {
  const c=fixtures.find(f=>f.id===id && Object.values(f.params).includes(param));assert(c);
  await frame.evaluate(c=>window.replaceInput(c.payload,c.mapping,c.params),c);
  await frame.waitForFunction(()=>/features/.test(document.querySelector('.bdobb-maps-status')?.textContent??''),undefined,{timeout:10000});
  await frame.waitForTimeout(350);const text=await frame.locator('.bdobb-maps-status').textContent();assert(!/failed/i.test(text));
  scenarios.push({id,param,status:text});await page.screenshot({path:join(output,`${id}-${param}.png`)});
 }
 await frame.evaluate(()=>window.changeInput('data',{points:[{lat:null,lon:0}]}));assert.match(await frame.locator('.bdobb-maps-status').textContent(),/coordinates/);
 await frame.evaluate(()=>window.disposeMap());assert.equal(await frame.locator('.bdobb-maps').count(),0);
 assert.equal(requests.filter(u=>/^https?:/.test(u)).length,1);assert.equal(errors.length,0);
 result={...result,status:'PASS',opaque_sandbox:true,connect_src_none:true,features:fixture.payload.length,resize:true,layer_toggle:true,invalid_input_message:true,disposal:true,scenarios};
 }
}catch(e){result.error=e.message;await page.screenshot({path:join(output,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(join(output,'RESULT.json'),JSON.stringify(result,null,2)+'\n');await browser.close();await new Promise(r=>server.close(r));}
console.log(JSON.stringify(result));
