// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from 'vitest';
import fixtures from './fixtures/reference.json';
import {normalizeMap} from '../src/normalize';
import {filterTime} from '../src/timeline';
test('the actual ten-year state series shows 51 rows for the selected year',()=>{
 const c=fixtures.find(c=>c.id==='maps_time')!,map=normalizeMap(c.payload,c.mapping,c.params),before=JSON.stringify(map);
 for(const year of [2016,2020,2025]) {
  const result=filterTime(map,year);expect(result.time).toBe(year);expect(result.map.layers[0].regions?.items).toHaveLength(51);
  expect(result.map.layers[0].regions?.items.every(r=>r.year===year)).toBe(true);
 }
 expect(filterTime(map,9999).time).toBe(2025);expect(filterTime(map,undefined).time).toBe(2025);expect(JSON.stringify(map)).toBe(before);
});
