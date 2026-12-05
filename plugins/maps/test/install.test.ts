// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { expect,test,vi } from "vitest";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve,join } from "node:path";
import { webcrypto } from "node:crypto";
const state=vi.hoisted(()=>({dir:""}));
vi.mock("@tauri-apps/api/path",async()=>{
  const path=await import("node:path");return {appDataDir:async()=>state.dir,join:async(...parts:string[])=>path.join(...parts),basename:async(p:string)=>path.basename(p)};
});
vi.mock("@tauri-apps/plugin-fs",async()=>{
  const fs=await import("node:fs/promises");
  return {exists:async(p:string)=>fs.access(p).then(()=>true,()=>false),mkdir:fs.mkdir,writeFile:fs.writeFile,readFile:async(p:string)=>new Uint8Array(await fs.readFile(p)),remove:async(p:string)=>fs.rm(p,{recursive:true,force:true}),readDir:async(p:string)=>(await fs.readdir(p,{withFileTypes:true})).map(d=>({name:d.name,isFile:d.isFile(),isDirectory:d.isDirectory(),isSymlink:d.isSymbolicLink()}))};
});
vi.mock("../../../src/lib/logger",()=>({logError:vi.fn()}));
test("actual built package installs, verifies entry/worker, and refuses a tampered worker",async()=>{
  state.dir=await mkdtemp(join(tmpdir(),"bdobb-map-package-test-"));
  vi.stubGlobal("crypto",webcrypto);
  try {
    const {installPackageFromFolder,loadBundle,loadAsset,listInstalledPlugins,BundleIntegrityError}=await import("../../../src/lib/plugins/packages");
    const installed=await installPackageFromFolder(resolve("plugins/maps/dist"));
    expect(installed.widgets[0].permissions).toEqual(expect.arrayContaining(["core:params:write", "core:state:write"]));
    expect(installed.id).toBe("bdobb-maps");expect(await listInstalledPlugins()).toHaveLength(1);
    expect((await loadBundle(installed)).entry.byteLength).toBeGreaterThan(100000);
    expect((await loadAsset(installed,"assets/worker.cjs")).byteLength).toBeGreaterThan(100000);
    await writeFile(join(state.dir,`plugins/bdobb-maps/${installed.version}/assets/worker.cjs`),"altered fixture worker");
    await expect(loadAsset(installed,"assets/worker.cjs")).rejects.toBeInstanceOf(BundleIntegrityError);
  } finally {await rm(state.dir,{recursive:true,force:true});vi.unstubAllGlobals();}
});
