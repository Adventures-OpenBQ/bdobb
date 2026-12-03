// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from "vitest";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {Geography} from "../src/geography";
import {normalizeMap} from "../src/normalize";
import fixtures from "./fixtures/reference.json";
const data=async()=>JSON.parse(await readFile(resolve('plugins/maps/dist/assets/geography.json'),'utf8'));
test("pinned offline geography contains attributed real boundaries and all reference locations",async()=>{
 const g=new Geography(await data());
 for(const [set,code] of [['us-states','TX'],['us-counties','19001'],['countries','USA'],['admin1','CA-AB']])expect(g.region(set,code)?.type).toMatch(/Polygon/);
 expect(g.locate({city:'New York',country:'US'})?.[0]).toBeLessThan(-73);
 expect(g.locate({city:'Sao Paulo',country:'BR'})?.[1]).toBeLessThan(-20);
 expect(g.locate({city:'Hong Kong',country:'HK'})?.[0]).toBeGreaterThan(110);
 expect(g.locate({city:'Missing made-up place',country:'US'})).toBeUndefined();
 expect(g.view('Texas')?.bounds).toHaveLength(4);
 expect(g.attribution).toMatch(/Natural Earth.*Census/);
});
test("every named reference region, city and flow endpoint resolves without changing input",async()=>{
 const g=new Geography(await data());
 for(const c of fixtures.filter(c=>['maps_points','maps_regions','maps_flows','maps_layers','maps_density'].includes(c.id))) {
  const normalized=normalizeMap(c.payload,c.mapping,c.params),before=JSON.stringify(normalized);
  const {map,warnings}=g.apply(normalized);
  expect(warnings,JSON.stringify(c.params)).toEqual([]);
  expect(JSON.stringify(normalized)).toBe(before);
  expect(map.layers.every(l=>!l.regions && !l.flows && l.features.every(f=>f.geometry!==null))).toBe(true);
 }
});
test("unavailable and ambiguous locations stay missing, never become zero coordinates",async()=>{
 const raw=await data();raw.places.push({names:['New York'],country:'US',coordinates:[-1,1],id:'synthetic-duplicate'});
 const g=new Geography(raw);expect(g.locate({city:'New York',country:'US'})).toBeUndefined();
 const d=normalizeMap({points:[{city:'Unknown',country:'ZZ',value:5}]});const result=g.apply(d);
 expect(result.map.layers[0].features).toHaveLength(0);expect(result.warnings.join(' ')).toMatch(/unavailable/i);
});

test("country outlines do not draw across the world at the antimeridian",async()=>{
 const g=new Geography(await data());
 for(const {id,geometry} of g.outlines().features) {
  const polygons=(geometry.type==="Polygon" ? [geometry.coordinates] : geometry.coordinates) as number[][][][];
  for(const polygon of polygons) for(const ring of polygon) {
   for(let i=1;i<ring.length;i++) {
    const [a,b]=[ring[i-1],ring[i]];
    if(a[1]===-90 && b[1]===-90)continue;
    if(Math.abs(a[0]-b[0])>180)throw Error(id+" has a world-spanning polygon edge");
   }
  }
 }
});

test("national state shading opens on the contiguous states and retains all 51 features",async()=>{
 const g=new Geography(await data());
 const c=fixtures.find(f=>f.id==='maps_regions' && f.params.level==='states')!;
 const input=normalizeMap(c.payload,c.mapping,c.params);
 const resolved=g.apply(input).map;
 expect(resolved.view.bounds).toEqual([-131,22,-66,50]);
 expect(resolved.layers[0].features).toHaveLength(51);
 expect(resolved.stateInsets).toBe(true);
 for(const code of ['AK','HI']) {
   const feature=resolved.layers[0].features.find(f=>f.properties.code===code)!;
   const numbers=(feature.geometry!.coordinates as unknown[]).flat(Infinity) as number[];
   for(let i=0;i<numbers.length;i+=2) {
     expect(numbers[i]).toBeGreaterThanOrEqual(code==="AK" ? -130 : -118);
     expect(numbers[i]).toBeLessThan(code==="AK" ? -119 : -109);
     expect(numbers[i+1]).toBeGreaterThanOrEqual(25.5 - 1e-9);
     expect(numbers[i+1]).toBeLessThan(code==="AK" ? 32.5 : 30);
   }
 }
 input.view={center:[-150,64],zoom:4};
 expect(g.apply(input).map.view).toEqual(input.view);
});
