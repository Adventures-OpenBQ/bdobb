// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only
import type {UdfBar} from './udf';
/** Display history is separate from accepted state and its cursor. */
export function mergeLiveHistory(history:UdfBar[],accepted:UdfBar[],liveFrom:number|null,viewFloor=-Infinity):UdfBar[]{
 // Both lists normally arrive in time order: one pass then, since this runs on every stream update.
 if(ascending(history)&&ascending(accepted)){
  const out:UdfBar[]=[];
  const keep=(b:UdfBar)=>{if(b.time>=viewFloor)out.push(b);};
  let h=0;
  for(const b of accepted){
   while(h<history.length&&history[h].time<b.time)keep(history[h++]);
   keep(h<history.length&&history[h].time===b.time&&liveFrom!==null&&b.time<liveFrom?history[h]:b);
   if(h<history.length&&history[h].time===b.time)h++;
  }
  while(h<history.length)keep(history[h++]);
  return out;
 }
 const byTime=new Map(history.map(b=>[b.time,b]));
 for(const b of accepted)if(liveFrom===null||b.time>=liveFrom||!byTime.has(b.time))byTime.set(b.time,b);
 return [...byTime.values()].filter(b=>b.time>=viewFloor).sort((a,b)=>a.time-b.time);
}
const ascending=(bars:UdfBar[])=>bars.every((b,i)=>i===0||bars[i-1].time<b.time);
