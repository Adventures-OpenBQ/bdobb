// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
export type Invoke = (name: string,args: Record<string,unknown>,options?:{signal?:AbortSignal;timeout?:number})=>Promise<[unknown,DataView[]]>;
const canceled=()=>new Error("Map resource request canceled");
/** The frame has no network access. All reads are named host capabilities. */
export class PackageResources {
  private readonly controller=new AbortController();
  private readonly urls=new Set<string>();
  private active=0;
  private sequence=0;
  private readonly prefix=Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,"0")).join("");
  private readonly waiting:{start:()=>void;cancel:()=>void}[]=[];
  constructor(private readonly invoke:Invoke) {}
  private async read(name:string,args:Record<string,unknown>,signal?:AbortSignal) {
    if(this.controller.signal.aborted || signal?.aborted)throw canceled();
    const combined=signal ? AbortSignal.any([signal,this.controller.signal]) : this.controller.signal;
    const requestId=name==="core:map:resource"?`${this.prefix}_${++this.sequence}`:undefined;
    const cancel=()=>{if(requestId)void Promise.resolve().then(()=>this.invoke("core:map:cancel",{requestId},{timeout:1000})).catch(()=>{});};
    combined.addEventListener("abort",cancel,{once:true});
    let result:[unknown,DataView[]];
    try{result=await this.invoke(name,requestId?{...args,requestId}:args,{signal:combined,timeout:9000});}
    finally{combined.removeEventListener("abort",cancel);}
    const [meta,buffers]=result;
    if(combined.aborted)throw canceled();
    if(!meta || typeof meta!=="object" || !Array.isArray(buffers) || buffers.length!==1 || !(buffers[0] instanceof DataView))throw Error("Invalid map resource buffer");
    const v=buffers[0];if(v.byteLength>8*1024*1024 || (meta as {size?:unknown}).size!==v.byteLength)throw Error("Invalid map resource buffer size");
    return v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength) as ArrayBuffer;
  }
  asset(path:string) {return this.read("core:asset:read",{path});}
  map(request:Record<string,unknown>,signal?:AbortSignal):Promise<ArrayBuffer> {
    if(this.controller.signal.aborted || signal?.aborted)return Promise.reject(canceled());
    if(this.waiting.length>=64)return Promise.reject(Error("Map resource queue is full"));
    return new Promise((resolve,reject)=>{
      let timer:ReturnType<typeof setTimeout>|undefined;
      const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener("abort",entry.cancel);};
      const entry={
        start:()=>{
          cleanup();this.active++;
          this.read("core:map:resource",request,signal).then(resolve,reject).finally(()=>{this.active--;this.waiting.shift()?.start();});
        },
        cancel:()=>{cleanup();const i=this.waiting.indexOf(entry);if(i>=0)this.waiting.splice(i,1);reject(canceled());},
      };
      if(this.active<4)entry.start();else{this.waiting.push(entry);signal?.addEventListener("abort",entry.cancel,{once:true});timer=setTimeout(entry.cancel,8000);}
    });
  }
  blob(bytes:ArrayBuffer,type:string) {
    if(this.controller.signal.aborted)throw canceled();
    const url=URL.createObjectURL(new Blob([bytes],{type}));this.urls.add(url);return url;
  }
  dispose() {this.controller.abort();for(const entry of [...this.waiting])entry.cancel();for(const url of this.urls)URL.revokeObjectURL(url);this.urls.clear();}
}
