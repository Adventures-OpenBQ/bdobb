// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {MapDescription} from './model';
export function filterTime(input:MapDescription,requested:unknown):{map:MapDescription;time?:number|string} {
 const map=structuredClone(input),timeline=map.timeline;
 if(!timeline || !timeline.values.length)return {map};
 const time=timeline.values.includes(requested as number|string) ? requested as number|string : timeline.values.at(-1)!;
 for(const layer of map.layers) {
  const values=[...layer.features.map(f=>f.display.value),...(layer.regions?.items.map(r=>r.value)??[])].filter((v):v is number=>typeof v==='number' && Number.isFinite(v));
  if(values.length)layer.valueDomain=values.reduce(([min,max],v)=>[Math.min(min,v),Math.max(max,v)],[Infinity,-Infinity]) as [number,number];
  layer.features=layer.features.filter(f=>f.time===undefined || f.time===time);
  if(layer.regions)layer.regions.items=layer.regions.items.filter(r=>r[timeline.field]===undefined || r[timeline.field]===time);
 }
 return {map,time};
}
