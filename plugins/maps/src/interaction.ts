// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {RecordValue} from './model';
const obj=(v:unknown):v is RecordValue=>typeof v==='object' && v!==null && !Array.isArray(v);
export type MapState={version:1;visibility:Record<string,boolean>;viewportSelection?:string;viewport?:{center:[number,number];zoom:number;pitch:number;bearing:number;stateInsets?:true};time?:number|string};
export function readState(raw:unknown):MapState {
 const state:MapState={version:1,visibility:{}};if(!obj(raw))return state;
 if(obj(raw.visibility))for(const [key,value] of Object.entries(raw.visibility).slice(0,64))if(key.length<=128 && typeof value==='boolean')Object.defineProperty(state.visibility,key,{value,enumerable:true,writable:true,configurable:true});
 const v=raw.viewport;
 if(obj(v) && Array.isArray(v.center) && v.center.length===2 && v.center.every(n=>typeof n==='number' && Number.isFinite(n)) && Math.abs(v.center[0])<=180 && Math.abs(v.center[1])<=90 && typeof v.zoom==='number' && Number.isFinite(v.zoom) && v.zoom>=0 && v.zoom<=22 && typeof v.pitch==='number' && Number.isFinite(v.pitch) && v.pitch>=0 && v.pitch<=85 && typeof v.bearing==='number' && Number.isFinite(v.bearing) && Math.abs(v.bearing)<=360)state.viewport={center:[v.center[0],v.center[1]],zoom:v.zoom,pitch:v.pitch,bearing:v.bearing};
 if(state.viewport && obj(v) && v.stateInsets===true)state.viewport.stateInsets=true;
 if(state.viewport && typeof raw.viewportSelection==='string' && raw.viewportSelection.length<=1024)state.viewportSelection=raw.viewportSelection;
 if((typeof raw.time==='number' && Number.isFinite(raw.time)) || (typeof raw.time==='string' && raw.time.length<=128))state.time=raw.time;
 return state;
}
/** The linked State picker sends a comma-separated set, in option order. */
export function stateSelection(params:unknown):string|undefined {
 if (!obj(params) || typeof params.state !== 'string') return undefined;
 const codes = params.state.split(',').map(code => code.trim().toUpperCase()).filter(Boolean);
 return [...new Set(codes)].sort().join(',');
}

export function stateForSelection(raw:unknown, selection:string|undefined, layout?:{stateInsets?:boolean}):MapState {
 const state = readState(raw);
 if (state.viewportSelection !== selection || (layout!==undefined && state.viewport?.stateInsets!==layout.stateInsets)) {
   delete state.viewport;
   delete state.viewportSelection;
 }
 return state;
}
export function selectionParams(params:RecordValue,properties:RecordValue):Record<string,string> {
 let nested=properties.props;
 if(typeof nested==='string' && nested.length<65536)try{nested=JSON.parse(nested);}catch{nested=undefined;}
 const source={...(obj(nested) ? nested : {}),...properties},edits:Record<string,string>={};
 for(const name of Object.keys(params)) {
  const value=source[name] ?? (name==='state' && typeof source.code==='string' && /^[A-Z]{2}$/.test(source.code) ? source.code : undefined);
  if((typeof value==='string' && value.length<=256) || (typeof value==='number' && Number.isFinite(value)))if(String(value)!==String(params[name]))Object.defineProperty(edits,name,{value:String(value),enumerable:true});
 }
 return edits;
}
