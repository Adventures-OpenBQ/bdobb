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
