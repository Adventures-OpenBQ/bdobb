// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { kmlWithFolders,gpx } from "@tmcw/togeojson";
import { parseShp,parseDbf } from "shpjs";
import proj4 from "proj4";
import { unzipMapArchive } from "./archive";
import { normalizeMap } from "./normalize";
import type { RecordValue } from "./model";
export { unzipMapArchive } from "./archive";
type Feature={type:"Feature";properties:RecordValue|null;geometry:unknown;id?:string|number};
type Collection={type:"FeatureCollection";features:Feature[]};
export type MapFile={geojson:Collection;attribution:string;images:Record<string,Uint8Array>;warnings:string[]};
const MAX=8*1024*1024;
function invalid(message:string):never {throw Error(`Map file ${message}`);}
const decode=(b:Uint8Array)=>new TextDecoder('utf-8',{fatal:true}).decode(b);
function xml(bytes:Uint8Array,format:string) {
  const text=decode(bytes);if(/<!DOCTYPE|<!ENTITY/i.test(text))invalid('XML DTD is not allowed');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length || doc.documentElement.localName!==format)invalid('XML is malformed or has the wrong root');
  return doc;
}
/** Guard counts and record lengths before passing binary data to a reader. */
function checkedShp(bytes:Uint8Array) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<100 || v.getUint32(0)!==9994 || v.getUint32(24)*2!==bytes.length || v.getUint32(28,true)!==1000)invalid('Shapefile header');
  let offset=100,records=0,positions=0;
  while(offset<bytes.length) {
    if(++records>100000 || offset+12>bytes.length)invalid('Shapefile record limit');
    const end=offset+8+v.getUint32(offset+4)*2,type=v.getUint32(offset+8,true),start=offset+8;
    if(end>bytes.length || end<=start || ![0,1,3,5,8,11,13,15,18,21,23,25,28].includes(type))invalid('Shapefile record bounds/type');
    if([1,11,21].includes(type) && end-start<20)invalid('Shapefile point bounds');
    if([3,5,8,13,15,18,23,25,28].includes(type)) {
      const multi=[8,18,28].includes(type),header=multi ? 40 : 44;if(end-start<header)invalid('Shapefile geometry header');
      const parts=multi ? 0 : v.getUint32(start+36,true),points=v.getUint32(start+(multi ? 36 : 40),true);
      positions+=points;if(points>100000 || positions>500000 || parts>points || header+4*parts+16*points>end-start)invalid('Shapefile geometry size limit');
      let previous=-1;for(let i=0;i<parts;i++){const part=v.getUint32(start+44+4*i,true);if(part<=previous || part>=points)invalid('Shapefile part index');previous=part;}
    }
    offset=end;
  }
}
function checkedDbf(bytes:Uint8Array) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<33)invalid('DBF header');
  const count=v.getUint32(4,true),header=v.getUint16(8,true),record=v.getUint16(10,true);
  if(count>100000 || header<33 || !record || header+count*record>bytes.length)invalid('DBF record size limit');
}
/** Inline formats only. No URL/network resolver is passed to any parser. */
export async function readMapFile(bytes:Uint8Array,format:string):Promise<MapFile> {
  if(bytes.length>MAX)invalid('input size limit');
  const result:MapFile={geojson:{type:'FeatureCollection',features:[]},attribution:'Backend map file (reference fixtures are synthetic)',images:Object.create(null),warnings:[]};
  let xmlBytes=bytes;
  if(format==='kmz' || format==='shapefile') {
    const files=unzipMapArchive(bytes);
    if(format==='shapefile') {
      const shapes=Object.keys(files).filter(n=>/\.shp$/i.test(n));if(!shapes.length)invalid('Shapefile archive has no geometry');
      const match=(stem:string,ext:string)=>Object.keys(files).find(n=>n.toLowerCase()===(stem+ext).toLowerCase());
      for(const name of shapes) {
        const stem=name.slice(0,-4),dbf=match(stem,'.dbf'),prj=match(stem,'.prj'),cpg=match(stem,'.cpg');
        const projection=prj ? decode(files[prj]) : undefined;
        if(projection) {try{proj4(projection);}catch{return invalid('unsupported Shapefile projection');}}
        else result.warnings.push('Shapefile has no projection; coordinates are required to be longitude/latitude.');
        checkedShp(files[name]);if(dbf)checkedDbf(files[dbf]);
        const geometries=parseShp(files[name],projection),properties=dbf ? parseDbf(files[dbf],cpg ? decode(files[cpg]).trim() : undefined) : [];
        if(dbf && properties.length!==geometries.length)invalid('Shapefile geometry/attribute count mismatch');
        geometries.forEach((geometry,i)=>result.geojson.features.push({type:'Feature',geometry,properties:properties[i]??{}}));
      }
    } else {
      const kmls=Object.keys(files).filter(n=>/\.kml$/i.test(n));
      const main=kmls.find(n=>n.toLowerCase()==='doc.kml') ?? (kmls.length===1 ? kmls[0] : undefined);
      if(!main)invalid('KMZ has no unambiguous main KML');xmlBytes=files[main];
      for(const [name,data] of Object.entries(files))if(/\.(png|jpe?g|webp)$/i.test(name))result.images[name]=data;
    }
  }
  if(format==='kml' || format==='kmz') {
    const doc=xml(xmlBytes,'kml');
    const tree=kmlWithFolders(doc);
    const walk=(nodes:typeof tree.children,path:string[])=>{
      for(const node of nodes) {
        if(node.type==='folder')walk(node.children,[...path,...(typeof node.meta.name==='string' ? [node.meta.name] : [])]);
        else result.geojson.features.push({...node,properties:{...node.properties,folderPath:[...path]}} as Feature);
      }
    };walk(tree.children,[]);
    if(doc.getElementsByTagName('NetworkLink').length)result.warnings.push('External network links are not loaded.');
  } else if(format==='gpx')result.geojson=gpx(xml(bytes,'gpx')) as Collection;
  else if(format==='geojson') {
    const raw=JSON.parse(decode(bytes));
    if(raw.type==='FeatureCollection')result.geojson=raw;
    else if(raw.type==='Feature')result.geojson.features=[raw];
    else result.geojson.features=[{type:'Feature',properties:{},geometry:raw}];
  } else if(format!=='shapefile')invalid('unsupported format');
  normalizeMap(result.geojson); // validate final geometry without altering original properties
  return result;
}
