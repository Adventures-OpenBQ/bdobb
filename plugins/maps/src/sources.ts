// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {RecordValue} from './model';
import {normalizeMap} from './normalize';
const obj=(v:unknown):v is RecordValue=>typeof v==='object' && v!==null && !Array.isArray(v);
function fail():never{throw Error('Invalid or undeclared map source resource');}
function position(v:unknown):v is [number,number]{return Array.isArray(v) && v.length===2 && v.every(n=>typeof n==='number' && Number.isFinite(n)) && Math.abs(v[0])<=180 && Math.abs(v[1])<=90;}
export const resourceUrl=(id:string,tiled=false)=>`bdobb-map://resource/${encodeURIComponent(id)}${tiled ? '/{z}/{x}/{y}' : ''}`;
export function resourceProtocol(read:(request:RecordValue,signal?:AbortSignal)=>Promise<ArrayBuffer>,sources:()=>RecordValue[],images:()=>Record<string,Uint8Array>,generation:()=>number) {
 return async(params:{url:string},controller:AbortController):Promise<{data:ArrayBuffer|RecordValue}>=>{
  const start=generation();if(controller.signal.aborted)throw Error('Map source request canceled');
  let url:URL;try{url=new URL(params.url);}catch{return fail();}
  if(url.protocol!=='bdobb-map:' || url.search || url.hash || url.username || url.password)fail();
  const path=url.pathname.slice(1).split('/');let id:string;try{id=decodeURIComponent(path[0]);}catch{return fail();}
  if(url.hostname==='embedded') {
   const files=images();if(path.length!==1 || !Object.hasOwn(files,id))fail();const b=files[id];return {data:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) as ArrayBuffer};
  }
  if(url.hostname!=='resource')fail();const declared=sources();if(declared.length>32)fail();
  const source=declared.find(s=>s.id===id);if(!source)fail();
  const request:RecordValue={id},tiled=source.kind==='raster-tiles' || source.kind==='raster-dem';
  if(tiled) {
   if(path.length!==4 || path.slice(1).some(v=>!/^\d{1,10}$/.test(v)))fail();
   const [z,x,y]=path.slice(1).map(Number),min=source.minzoom??0,max=source.maxzoom??22;
   if(typeof min!=='number' || typeof max!=='number' || z<0 || z>22 || z<min || z>max || x>=2**z || y>=2**z)fail();Object.assign(request,{z,x,y});
  } else if(path.length!==1 || !['geojson','image'].includes(String(source.kind)))fail();
  const bytes=await read(request,controller.signal);
  if(controller.signal.aborted || generation()!==start)throw Error('Map source request canceled');
  if(source.kind==='geojson') {
   const json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));normalizeMap(json);
   if(!obj(json))return fail();return {data:json};
  }
  return {data:bytes};
 };
}
function attribution(value:unknown):string|undefined {
 if(value===undefined)return;if(typeof value!=="string" || value.length>2048)throw Error("Invalid map source attribution");
 return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
export function sourceDefinition(source:RecordValue):RecordValue {
 if(typeof source.id!=='string' || !source.id)fail();
 const id=source.id,kind=source.kind,credit=attribution(source.attribution);
 if(kind==='geojson')return {type:'geojson',data:resourceUrl(id),attribution:credit};
 if(kind==='image') {
  if(!Array.isArray(source.coordinates) || source.coordinates.length!==4 || !source.coordinates.every(position))fail();
  return {type:'image',url:resourceUrl(id),coordinates:structuredClone(source.coordinates)};
 }
 if(kind!=='raster-tiles' && kind!=='raster-dem')return fail();
 const size=source.tileSize??256,min=source.minzoom??0,max=source.maxzoom??22;
 if(![128,256,512,1024].includes(size as number) || typeof min!=='number' || typeof max!=='number' || !Number.isFinite(min) || !Number.isFinite(max) || min<0 || max>22 || min>max)fail();
 if(source.bounds!==undefined) {const b=source.bounds;if(!Array.isArray(b) || b.length!==4 || !position(b.slice(0,2)) || !position(b.slice(2)) || b[0]>=b[2] || b[1]>=b[3])fail();}
 const definition:RecordValue={type:kind==='raster-dem' ? 'raster-dem' : 'raster',tiles:[resourceUrl(id,true)],tileSize:size,minzoom:min,maxzoom:max,attribution:credit,...(source.bounds!==undefined && {bounds:source.bounds})};
 if(kind==='raster-dem'){const encoding=source.encoding??'mapbox';if(!['mapbox','terrarium'].includes(String(encoding)))fail();definition.encoding=encoding;}
 return definition;
}
export function embeddedOverlay(feature:{geometry?:unknown;properties?:unknown},images:Record<string,Uint8Array>):{url:string;coordinates:number[][]}|undefined {
 const props=feature.properties,g=feature.geometry;
 if(!obj(props) || props['@geometry-type']!=='groundoverlay' || typeof props.icon!=='string' || !Object.hasOwn(images,props.icon) || !obj(g) || g.type!=='Polygon' || !Array.isArray(g.coordinates))return;
 const ring=g.coordinates[0];if(!Array.isArray(ring) || ring.length!==5 || !ring.every(position))return;
 const p=ring.slice(0,4) as [number,number][];let start=0;for(let i=1;i<4;i++)if(p[i][0]-p[i][1]<p[start][0]-p[start][1])start=i;
 const area=p.reduce((sum,a,i)=>{const b=p[(i+1)%4];return sum+a[0]*b[1]-b[0]*a[1];},0),step=area>0 ? -1 : 1;
 return {url:`bdobb-map://embedded/${encodeURIComponent(props.icon)}`,coordinates:Array.from({length:4},(_,i)=>p[(start+step*i+8)%4])};
}
