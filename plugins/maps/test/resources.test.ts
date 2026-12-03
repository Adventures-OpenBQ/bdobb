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
  expect(invoke).toHaveBeenLastCalledWith("core:map:resource",{id:"tiles",z:1,x:0,y:1},expect.anything());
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
