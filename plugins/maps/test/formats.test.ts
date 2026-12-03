// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { expect,test } from "vitest";
import { zipSync,strToU8,unzipSync } from "fflate";
import fixtures from "./fixtures/reference.json";
import { readMapFile,unzipMapArchive } from "../src/formats";
const fixture=(format:string)=>fixtures.find(c=>c.id==="maps_file" && c.params.format===format)!;
const bytes=(format:string)=>{
  const p=fixture(format).payload as Record<string,unknown>;
  if(format==="geojson")return new TextEncoder().encode(JSON.stringify(p));
  const text=p[format] as string;
  return ["kmz","shapefile"].includes(format) ? Uint8Array.from(atob(text),c=>c.charCodeAt(0)) : new TextEncoder().encode(text);
};
test.each(["geojson","kml","gpx","kmz","shapefile"])("converts actual reference %s with original properties",async format=>{
  const result=await readMapFile(bytes(format),format);
  expect(result.geojson.type).toBe("FeatureCollection");expect(result.geojson.features.length).toBeGreaterThan(0);
  expect(result.attribution).toContain("synthetic");
  if(format==="geojson")expect(result.geojson.features).toEqual((fixture(format).payload as {features:unknown[]}).features);
  if(format==="gpx") {expect(result.geojson.features).toHaveLength(3);expect(result.geojson.features.some(f=>f.properties?.name==="Truck 12 (synthetic)")).toBe(true);}
  if(format==="kml" || format==="kmz") {
    expect(result.geojson.features.some(f=>Array.isArray(f.properties?.folderPath))).toBe(true);
    expect(result.geojson.features.some(f=>f.properties?.name)).toBe(true);
  }
  if(format==="kmz")expect(Object.keys(result.images).length).toBeGreaterThan(0);
  if(format==="shapefile") {
    const zip=unzipSync(bytes(format)),dbf=Object.entries(zip).find(([key])=>key.endsWith('.dbf'))![1];
    expect(result.geojson.features.length).toBe(new DataView(dbf.buffer,dbf.byteOffset,dbf.byteLength).getUint32(4,true));
    expect(Object.keys(result.geojson.features[0].properties??{}).length).toBeGreaterThan(0);
  }
});
test.each(["../doc.kml","a/../../doc.kml","/doc.kml","C:/doc.kml","a\\doc.kml","%2e%2e/doc.kml"])("refuses archive path %s before extraction",name=>{
 expect(()=>unzipMapArchive(zipSync({[name]:strToU8('x')}))).toThrow(/path/i);
});
test("refuses duplicate names, symlinks, excessive entries and expanded archive bombs",()=>{
 expect(()=>unzipMapArchive(zipSync({'Doc.kml':strToU8('x'),'doc.kml':strToU8('y')}))).toThrow(/duplicate/i);
 expect(()=>unzipMapArchive(zipSync({'doc.kml':[strToU8('x'),{os:3,attrs:0xA1FF0000}]}))).toThrow(/link/i);
 expect(()=>unzipMapArchive(zipSync(Object.fromEntries(Array.from({length:65},(_,i)=>[i+'.kml',strToU8('x')]))))).toThrow(/count/i);
 const bomb=zipSync({'doc.kml':new Uint8Array(9*1024*1024)});
 expect(()=>unzipMapArchive(bomb)).toThrow(/size|limit/i);
 // Lie in BOTH size headers; actual streaming output still has a hard cap.
 const lying=bomb.slice(),v=new DataView(lying.buffer);v.setUint32(22,1,true);
 for(let i=0;i<lying.length-46;i++)if(v.getUint32(i,true)===0x02014b50){v.setUint32(i+24,1,true);break;}
 expect(()=>unzipMapArchive(lying)).toThrow(/size|limit/i);
});
test("rejects invalid XML/DTD and reports network links without fetching them",async()=>{
 for(const xml of ['<kml><oops>','<!DOCTYPE kml [<!ENTITY x SYSTEM "https://example.invalid/private">]><kml>&x;</kml>'])await expect(readMapFile(strToU8(xml),'kml')).rejects.toThrow(/XML|DTD/i);
 const result=await readMapFile(strToU8('<kml xmlns="http://www.opengis.net/kml/2.2"><Document><NetworkLink><Link><href>https://example.invalid</href></Link></NetworkLink></Document></kml>'),'kml');
 expect(result.warnings.join(' ')).toMatch(/network/i);
});
test("refuses invalid archive/format and preserves zero-padded GeoJSON property strings",async()=>{
 await expect(readMapFile(new Uint8Array([1,2,3]),'kmz')).rejects.toThrow();
 await expect(readMapFile(strToU8('{}'),'other')).rejects.toThrow(/format/i);
 const r=await readMapFile(strToU8('{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"code":"00123","value":null},"geometry":{"type":"Point","coordinates":[0,0]}}]}'),'geojson');
 expect(r.geojson.features[0].properties).toEqual({code:'00123',value:null});
});
test("Shapefile character codes retain leading zeros and invalid projections are refused",async()=>{
 const files=unzipSync(bytes('shapefile')),dbfName=Object.keys(files).find(n=>n.endsWith('.dbf'))!,prjName=Object.keys(files).find(n=>n.endsWith('.prj'))!;
 const original=files[dbfName],count=new DataView(original.buffer,original.byteOffset,original.byteLength).getUint32(4,true);
 const dbf=new Uint8Array(65+6*count+1),view=new DataView(dbf.buffer);dbf[0]=3;view.setUint32(4,count,true);view.setUint16(8,65,true);view.setUint16(10,6,true);
 dbf.set(strToU8('code'),32);dbf[43]=67;dbf[48]=5;dbf[64]=13;
 for(let i=0;i<count;i++)dbf.set(strToU8(' 00123'),65+6*i);dbf[dbf.length-1]=26;
 files[dbfName]=dbf;
 const result=await readMapFile(zipSync(files),'shapefile');expect(result.geojson.features[0].properties?.code).toBe('00123');
 files[prjName]=strToU8('not a valid coordinate projection');
 await expect(readMapFile(zipSync(files),'shapefile')).rejects.toThrow(/projection/i);
});
