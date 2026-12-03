// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
export type Invoke = (name: string,args: Record<string,unknown>,options?:{signal?:AbortSignal;timeout?:number})=>Promise<[unknown,DataView[]]>;
const canceled=()=>new Error("Map resource request canceled");
/** The frame has no network access. All reads are named host capabilities. */
export class PackageResources {
  private readonly controller=new AbortController();
  private readonly urls=new Set<string>();
  constructor(private readonly invoke:Invoke) {}
  private async read(name:string,args:Record<string,unknown>,signal?:AbortSignal) {
    if(this.controller.signal.aborted || signal?.aborted)throw canceled();
    const combined=signal ? AbortSignal.any([signal,this.controller.signal]) : this.controller.signal;
    const [meta,buffers]=await this.invoke(name,args,{signal:combined,timeout:9000});
    if(combined.aborted)throw canceled();
    if(!meta || typeof meta!=="object" || !Array.isArray(buffers) || buffers.length!==1 || !(buffers[0] instanceof DataView))throw Error("Invalid map resource buffer");
    const v=buffers[0];if(v.byteLength>8*1024*1024 || (meta as {size?:unknown}).size!==v.byteLength)throw Error("Invalid map resource buffer size");
    return v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength) as ArrayBuffer;
  }
  asset(path:string) {return this.read("core:asset:read",{path});}
  map(request:Record<string,unknown>,signal?:AbortSignal) {return this.read("core:map:resource",request,signal);}
  blob(bytes:ArrayBuffer,type:string) {
    if(this.controller.signal.aborted)throw canceled();
    const url=URL.createObjectURL(new Blob([bytes],{type}));this.urls.add(url);return url;
  }
  dispose() {this.controller.abort();for(const url of this.urls)URL.revokeObjectURL(url);this.urls.clear();}
}
