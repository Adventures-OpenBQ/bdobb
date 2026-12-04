// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {Map as LibreMap,SourceSpecification,LayerSpecification} from 'maplibre-gl';
import type {RecordValue} from './model';
import {sourceDefinition} from './sources';
const object=(v:unknown):v is RecordValue=>typeof v==='object' && v!==null && !Array.isArray(v);
function color(raw:unknown,fallback:string):unknown {
 if(raw===undefined)return fallback;if(typeof raw==='string' && raw.length<=64)return raw;
 if(!object(raw) || typeof raw.property!=='string' || raw.property.length>128 || !Array.isArray(raw.domain) || raw.domain.length!==2 || !raw.domain.every(v=>typeof v==='number' && Number.isFinite(v)) || raw.domain[0]>=raw.domain[1])throw Error('Unsupported declared map color');
 return ['case',['==',['typeof',['get',raw.property]],'number'],['interpolate',['linear'],['get',raw.property],raw.domain[0],'#163763',raw.domain[1],'#38bdf8'],'#64748b'];
}
function bounded(raw:unknown,fallback:number,max:number) {if(raw===undefined)return fallback;if(typeof raw!=='number' || !Number.isFinite(raw) || raw<0 || raw>max)throw Error('Invalid declared map style');return raw;}
function layers(def:RecordValue,id:string):LayerSpecification[] {
 if(def.kind==='raster-dem')return [];
 if(def.kind!=='geojson')return [{id:id+'-image',type:'raster',source:id,paint:{'raster-opacity':bounded(def.opacity,0.75,1)}}];
 const styles=def.layers??[{type:'fill',color:'#38bdf8',opacity:0.45},{type:'line',color:'#334155',width:1.5}];
 if(!Array.isArray(styles) || styles.length>16)throw Error('Declared map layer count is invalid');
 return styles.map((style,i)=>{
  if(!object(style))throw Error('Invalid declared map layer');const common={id:id+'-style-'+i,source:id,type:style.type};
  if(style.type==='fill')return {...common,paint:{'fill-color':color(style.color,'#38bdf8'),'fill-opacity':bounded(style.opacity,0.45,1)}} as LayerSpecification;
  if(style.type==='line')return {...common,paint:{'line-color':color(style.color,'#334155'),'line-width':bounded(style.width,1.5,20),'line-opacity':bounded(style.opacity,1,1)}} as LayerSpecification;
  throw Error('Unsupported declared map layer type');
 });
}
/** Lazy activation means a source declared but switched off does not fetch. */
export function installSourceControls(map:LibreMap,definitions:RecordValue[],selected:Set<string>,visibility:Record<string,boolean>,controls:HTMLElement,save:(key:string,value:boolean)=>void,error:(message:string)=>void) {
 if(definitions.length>32 || new Set(definitions.map(d=>d.id)).size!==definitions.length)throw Error('Declared map sources are duplicated or exceed the limit');
 const entries:{definition:RecordValue;checkbox:HTMLInputElement;apply:()=>void}[]=[];
 let terrain:string|undefined;
 for(const definition of definitions) {
  const source=sourceDefinition(definition),id='declared-'+definition.id,key='source:'+definition.id,styles=layers(definition,id);
  let installed=false;
  const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=visibility[key]??selected.has(String(definition.id));checkbox.dataset.resourceId=String(definition.id);
  const label=document.createElement('label');label.append(checkbox,document.createTextNode(typeof definition.name==='string' ? definition.name : String(definition.id)));controls.append(label);
  const credit=document.createElement('div');credit.className='bdobb-maps-source-credit';credit.textContent=typeof definition.attribution==='string'?definition.attribution:'';controls.append(credit);
  const apply=()=>{
   credit.hidden=!checkbox.checked;
   if(checkbox.checked && !installed) {
    if(definition.kind==='raster-dem')for(const entry of entries)if(entry.definition.kind==='raster-dem' && entry.checkbox!==checkbox && entry.checkbox.checked){entry.checkbox.checked=false;entry.apply();save('source:'+entry.definition.id,false);}
    map.addSource(id,source as SourceSpecification);installed=true;
    for(const style of styles)map.addLayer(style);
    if(definition.kind==='raster-dem'){map.setTerrain({source:id,exaggeration:1.5});map.setPitch(55);terrain=id;}
   } else if(!checkbox.checked && installed) {
    if(terrain===id){map.setTerrain(null);terrain=undefined;}
    for(const style of [...styles].reverse())map.removeLayer(style.id);map.removeSource(id);installed=false;
   }
  };
  entries.push({definition,checkbox,apply});
  checkbox.addEventListener('change',()=>{try{apply();save(key,checkbox.checked);}catch(e){error(e instanceof Error ? e.message : 'Map source unavailable');}});
 }
 for(const entry of entries)entry.apply();
}
