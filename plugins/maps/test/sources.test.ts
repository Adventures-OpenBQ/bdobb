// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test,vi} from 'vitest';
import {resourceUrl,resourceProtocol,sourceDefinition,embeddedOverlay} from '../src/sources';
const sources=[{id:'tiles',kind:'raster-tiles',minzoom:0,maxzoom:8,tileSize:256,attribution:'Synthetic'},{id:'regions',kind:'geojson'},{id:'terrain',kind:'raster-dem',encoding:'terrarium'},{id:'image',kind:'image',coordinates:[[-98,45],[-86,45],[-86,38],[-98,38]]}];
test('custom protocol requests named declarations, passes cancellation, and parses GeoJSON',async()=>{
 const read=vi.fn().mockResolvedValue(new TextEncoder().encode('{"type":"FeatureCollection","features":[]}').buffer);
 const protocol=resourceProtocol(read,()=>sources,()=>({}),()=>1);
 const controller=new AbortController();
 const tile=await protocol({url:resourceUrl('tiles',true).replace('{z}','1').replace('{x}','0').replace('{y}','1')},controller);
 expect(new TextDecoder().decode(tile.data as ArrayBuffer)).toBe('{"type":"FeatureCollection","features":[]}');expect(read).toHaveBeenCalledWith({id:'tiles',z:1,x:0,y:1},controller.signal);
 const geo=await protocol({url:resourceUrl('regions')},controller);expect(geo.data).toEqual({type:'FeatureCollection',features:[]});
});
test('rejects foreign URLs, unknown ids, malformed/out-of-range tiles, and stale responses',async()=>{
 const read=vi.fn().mockResolvedValue(new ArrayBuffer(1));let generation=1;
 const p=resourceProtocol(read,()=>sources,()=>({}),()=>generation);
 for(const url of ['https://example.invalid','bdobb-map://resource/unknown','bdobb-map://resource/tiles/30/0/0','bdobb-map://resource/tiles/1/5/0','bdobb-map://resource/tiles/1/0/0?url=evil'])await expect(p({url},new AbortController())).rejects.toThrow();
 expect(read).not.toHaveBeenCalled();
 const pending=p({url:resourceUrl('tiles',true).replace('{z}','0').replace('{x}','0').replace('{y}','0')},new AbortController());generation++;
 await expect(pending).rejects.toThrow(/cancel/i);
});
test('declared source definitions retain terrain encoding and image corners',()=>{
 expect(sourceDefinition(sources[0])).toMatchObject({type:'raster',tileSize:256,tiles:[resourceUrl('tiles',true)]});
 expect(sourceDefinition(sources[2])).toMatchObject({type:'raster-dem',encoding:'terrarium'});
 expect(sourceDefinition(sources[3])).toMatchObject({type:'image',coordinates:sources[3].coordinates});
});
test('KMZ image overlay uses only an existing archive image and correct corner order',async()=>{
 const image=new Uint8Array([1,2,3]);const feature={geometry:{type:'Polygon',coordinates:[[[-2,0],[2,0],[2,3],[-2,3],[-2,0]]]},properties:{'@geometry-type':'groundoverlay',icon:'files/picture.png'}};
 const overlay=embeddedOverlay(feature,{"files/picture.png":image});expect(overlay?.coordinates).toEqual([[-2,3],[2,3],[2,0],[-2,0]]);
 expect(embeddedOverlay({...feature,properties:{...feature.properties,icon:'https://foreign.invalid/image.png'}},{"files/picture.png":image})).toBeUndefined();
 const p=resourceProtocol(vi.fn(),()=>[],()=>({"files/picture.png":image}),()=>1);
 expect(new Uint8Array((await p({url:overlay!.url},new AbortController())).data as ArrayBuffer)).toEqual(image);
});
test('source attribution is bounded plain text rather than executable HTML',()=>{
 expect(sourceDefinition({id:'tile',kind:'raster-tiles',attribution:'<img src=x onerror=alert(1)> & data'}).attribution).toBe('&lt;img src=x onerror=alert(1)&gt; &amp; data');
 expect(()=>sourceDefinition({id:'tile',kind:'raster-tiles',attribution:{html:'x'}})).toThrow(/attribution/i);
});
