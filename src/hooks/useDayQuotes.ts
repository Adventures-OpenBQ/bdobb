// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {useCallback,useEffect,useMemo,useState} from 'react';
import {buildWidgetWsUrl,ticketedWsUrl,wantsSocketTicket} from '../lib/dataClient';
import {isRecord} from '../lib/isRecord';
import type {BackendConfig,WidgetDef} from '../lib/types';
import {useFrameBatch} from './useFrameBatch';
import {useReconnectingSocket} from './useReconnectingSocket';
export type DayQuote={price:number;change:number|null;change_percent:number|null;at:number};
const definition={id:'day_chart',type:'day_chart',wsEndpoint:'live_grid_ws'} as WidgetDef;
export function useDayQuotes(backend:BackendConfig,symbols:string[]) {
 const symbol=[...new Set(symbols)].join(',');
 const backendKey=JSON.stringify(backend);
 const connection=useMemo(()=>JSON.parse(backendKey) as BackendConfig,[backendKey]);
 const identity=backendKey;
 const [state,setState]=useState<{identity:string;quotes:Record<string,DayQuote>}>({identity,quotes:{}});
 useEffect(()=>{setState(old=>({identity,quotes:old.identity===identity?Object.fromEntries(Object.entries(old.quotes).filter(([s])=>symbol.split(',').includes(s))):{}}));},[identity,symbol]);
 const url=useMemo(()=>symbol?buildWidgetWsUrl(connection,definition):null,[connection,symbol]);
 const subscribe=useMemo(()=>({params:{symbol}}),[symbol]);
 const wanted=useMemo(()=>new Set(symbol.split(',')),[symbol]);
 // Rows wait for the next frame: the grid feed sends a burst as one message per symbol. Each carries the
 // backend it came from, so a row still waiting when the backend changes is dropped, not shown under the new one.
 const add=useFrameBatch<{identity:string;rows:Record<string,unknown>[]}>(batches=>{
  const rows=batches.flatMap(b=>b.identity===identity?b.rows:[]);
  setState(old=>{
   const previous=old.identity===identity?old.quotes:{};
   let quotes=previous;
   for(const row of rows){
    if(typeof row.symbol!=='string'||!wanted.has(row.symbol)||typeof row.price!=='number'||!Number.isFinite(row.price))continue;
    const at=typeof row.updated_ts==='string'?Date.parse(row.updated_ts):NaN;
    if(!Number.isFinite(at)||(quotes[row.symbol]?.at??0)>at)continue;
    const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
    const percent=number(row.change_percent);
    const next={price:row.price,change:number(row.change),change_percent:percent===null?null:percent*100,at};
    const prior=quotes[row.symbol];
    if(prior && prior.at===at && prior.price===next.price && prior.change===next.change && prior.change_percent===next.change_percent)continue;
    if(quotes===previous)quotes={...previous};
    quotes[row.symbol]=next;
   }
   return quotes===previous && old.identity===identity ? old : {identity,quotes};
  });
 });
 const onMessage=useCallback((message:unknown)=>add({identity,rows:(Array.isArray(message)?message:[message]).filter(isRecord)}),[add,identity]);
 const status=useReconnectingSocket(url,subscribe,onMessage,{resolveUrl:wantsSocketTicket(connection)?plain=>ticketedWsUrl(connection,plain):undefined,reconnectKey:backendKey,reconnectOnForeground:true});
 const quotes=useMemo(()=>state.identity===identity?Object.fromEntries(Object.entries(state.quotes).filter(([s])=>wanted.has(s))):{},[state,identity,wanted]);
 return {quotes,status};
}
