// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
/* global AbortController */
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
/** Test-only bridge to an explicitly owned reference container. Never receives provider credentials. */
export async function referenceBridge(definitions,context,container,owner) {
 if(!context || !/^[a-f0-9]{64}$/.test(container??'') || !owner)throw Error('Explicit owned reference parameters required');
 const inspected=await exec('docker',['--context',context,'inspect','--format','{{json .Config.Labels}}',container],{timeout:10000});
 if(JSON.parse(inspected.stdout)['com.openbq.qualification']!==owner)throw Error('Reference ownership mismatch');
 const jobs=new Map(),cache=new Map(),calls=[];let cached=0;
 return {calls,async invoke(name,args){
  if(name==='core:map:cancel'){jobs.get(args.requestId)?.abort();return {canceled:true};}
  if(name!=='core:map:resource' || !/^[A-Za-z0-9_-]{1,64}$/.test(args.requestId??'') || jobs.has(args.requestId) || jobs.size>=8)throw Error('Invalid reference request');
  const def=definitions.find(d=>d.id===args.id);if(!def)throw Error('Undeclared reference resource');
  let path=def.endpoint;
  if(def.kind==='raster-tiles' || def.kind==='raster-dem') {
   if(![args.z,args.x,args.y].every(Number.isInteger) || args.z<0 || args.z>22 || args.x<0 || args.y<0 || args.x>=2**args.z || args.y>=2**args.z)throw Error('Invalid tile');
   for(const k of ['z','x','y'])path=path.replaceAll('{'+k+'}',String(args[k]));
  }
  if(!/^maps\/[A-Za-z0-9_./-]+$/.test(path) || path.includes('..'))throw Error('Invalid reference path');
  calls.push({id:args.id,path});if(cache.has(path))return cache.get(path);
  const controller=new AbortController();jobs.set(args.requestId,controller);
  try{
   const script="import urllib.request,sys,base64,json\nr=urllib.request.urlopen('http://127.0.0.1:17783/'+sys.argv[1],timeout=8)\nb=r.read(8388609)\nassert len(b)<=8388608\nprint(json.dumps({'base64':base64.b64encode(b).decode(),'size':len(b),'contentType':r.headers.get('content-type')}))";
   const response=await exec('docker',['--context',context,'exec',container,'python','-c',script,path],{timeout:10000,maxBuffer:12*1024*1024,signal:controller.signal});
   const value=JSON.parse(response.stdout);if(cached+value.size<=32*1024*1024){cache.set(path,value);cached+=value.size;}return value;
  }catch{throw Error('Reference resource unavailable');}finally{jobs.delete(args.requestId);}
 },dispose(){for(const controller of jobs.values())controller.abort();}};
}
