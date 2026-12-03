// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {Buffer} from "node:buffer";
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {feature} from 'topojson-client';
function cleanGeometry(g){
 if(!g)return null;
 const round=v=>Array.isArray(v) ? v.map(round) : typeof v==='number' ? Math.round(v*1e6)/1e6 : v;
 if(g.type==='Polygon') {
  if(!g.coordinates[0]?.length)return null;
  return {type:g.type,coordinates:round(g.coordinates.filter(r=>r.length>=4))};
 }
 if(g.type==='MultiPolygon') {
  const polygons=g.coordinates.filter(p=>p[0]?.length).map(p=>p.filter(r=>r.length>=4));
  return polygons.length ? {type:g.type,coordinates:round(polygons)} : null;
 }
 throw Error('Unexpected boundary geometry');
}
export async function buildGeography(root,out){
 const json=async file=>JSON.parse(await readFile(file,'utf8'));
 const input=async(name,file)=>{
  const pkg=await json(join(root,'node_modules',name,'package.json'));
  const bytes=await readFile(join(root,'node_modules',name,file));
  return {data:JSON.parse(bytes),provenance:{package:name,version:pkg.version,file,sha256:createHash('sha256').update(bytes).digest('hex')}};
 };
 const world=await input('sane-topojson','dist/world_110m.json'),us=await input('sane-topojson','dist/usa_110m.json'),ca=await input('sane-topojson','dist/world_50m.json'),county=await input('us-atlas','counties-10m.json');
 if(world.provenance.version!=='4.0.0' || county.provenance.version!=='3.0.1')throw Error('Unreviewed geography dependency');
 const convert=(top,key,filter=()=>true)=>({type:'FeatureCollection',features:feature(top,top.objects[key]).features.filter(filter).flatMap((f,i)=>{
  const geometry=cleanGeometry(f.geometry);return geometry ? [{...f,id:String(f.id??`outline-${i}`),geometry}] : [];
 })});
 const placesBytes=await readFile(join(root,'data/places.json')),placesProvenance=await json(join(root,'data/places-provenance.json'));
 if(createHash('sha256').update(placesBytes).digest('hex')!==placesProvenance.derived_sha256)throw Error('Offline place index changed without provenance review');
 const regions={
  'us-states':convert(us.data,'subunits'),
  'countries':convert(world.data,'countries'),
  'admin1':convert(ca.data,'subunits',f=>f.properties.gu==='CAN'),
  'us-counties':convert(county.data,'counties'),
 };
 // The topology joins polygons at ±180°. MapLibre needs the cut boundaries
 // for these three countries so a seam cannot become a line across the map.
 const dateline=await json(join(root,'data/dateline-countries.json'));
 for(const f of regions.countries.features){
  const cut=dateline.geometries[f.id];
  if(cut)f.geometry=cleanGeometry(cut);
 }
 for(const f of regions.admin1.features)f.id='CA-'+f.id;
 const asset={version:1,attribution:'Natural Earth; U.S. Census Bureau (2017 boundaries) via us-atlas',regions,places:JSON.parse(placesBytes),regionNames:await json(join(root,'data/region-names.json')),countryNames:await json(join(root,'data/country-names.json')),provenance:[world.provenance,us.provenance,ca.provenance,county.provenance,placesProvenance,dateline.provenance],precision_decimal_places:6};
 const bytes=JSON.stringify(asset);if(Buffer.byteLength(bytes)>8*1024*1024)throw Error('Geography asset exceeds host byte limit');
 await writeFile(join(out,'assets/geography.json'),bytes+'\n');
 return Buffer.byteLength(bytes);
}
