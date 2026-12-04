// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, vi } from "vitest";
import { PackageResources } from "../src/resources";
test("local assets and declared resources use only the host bridge", async () => {
  const bytes=new Uint8Array([1,2,3]);
  const invoke=vi.fn().mockResolvedValue([{contentType:"image/png",size:3},[new DataView(bytes.buffer)]]);
  const r=new PackageResources(invoke);
  expect(new Uint8Array(await r.asset("assets/worker.cjs"))).toEqual(bytes);
  expect(invoke).toHaveBeenLastCalledWith("core:asset:read",{path:"assets/worker.cjs"},expect.anything());
  expect(new Uint8Array(await r.map({id:"tiles",z:1,x:0,y:1}))).toEqual(bytes);
  expect(invoke).toHaveBeenLastCalledWith("core:map:resource",expect.objectContaining({id:"tiles",z:1,x:0,y:1,requestId:expect.any(String)}),expect.anything());
  r.dispose();await expect(r.map({id:"tiles"})).rejects.toThrow(/cancel/i);
});
test("rejects malformed host buffers and never returns a late disposed result", async () => {
  let finish!: (v:unknown)=>void;
  const invoke=vi.fn().mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const r=new PackageResources(invoke);const pending=r.map({id:"x"});r.dispose();
  finish([{size:1},[new DataView(new Uint8Array([1]).buffer)]]);
  await expect(pending).rejects.toThrow(/cancel/i);
  const invalid=new PackageResources(vi.fn().mockResolvedValue([{size:1},[]]));
  await expect(invalid.asset("assets/worker.cjs")).rejects.toThrow(/buffer/i);
});
test("tile bursts queue behind four host reads and disposal cancels queued work",async()=>{
 const invoke=vi.fn().mockImplementation((_name,_args,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('canceled')))));
 const r=new PackageResources(invoke),pending=Array.from({length:9},()=>r.map({id:'tiles'}).catch(e=>e));
 await Promise.resolve();try{expect(invoke).toHaveBeenCalledTimes(4);}finally{r.dispose();await Promise.all(pending);}
});

test("abort cancels the matching host job",async()=>{
 const invoke=vi.fn().mockImplementation((name,_args,options)=>name==='core:map:cancel'?Promise.resolve([{canceled:true},[]]):new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('canceled')))));
 const r=new PackageResources(invoke),controller=new AbortController();
 const pending=r.map({id:'tiles',z:1,x:0,y:0},controller.signal).catch(e=>e);
 const job=invoke.mock.calls[0][1].requestId;
 try{expect(job).toMatch(/^[A-Za-z0-9_-]{1,64}$/);controller.abort();await pending;await Promise.resolve();
 expect(invoke).toHaveBeenCalledWith('core:map:cancel',{requestId:job},expect.anything());
 }finally{r.dispose();}
});
