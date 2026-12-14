// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isRecord } from './isRecord';
import { themedLayout, type PlotlyFigure } from './chartShapes';
import type { ColumnSpec, ColumnFormatterFn } from './types';

export type RowChartFormat = { field: string; formatterFn?: ColumnFormatterFn | null; suffix?: string | null; headerName?: string };

/** An explicit Libre quick-chart selection. Unmarked legacy charts keep their own behavior. */
export type RowChartSpec = {
  schemaVersion: 1;
  kind: 'libre-quick-chart';
  x: string;
  ys: string[];
  type: 'line' | 'bar' | 'area' | 'scatter' | 'step';
  split?: string;
  formats?: RowChartFormat[];
};
const styles = new Set(['line', 'bar', 'area', 'scatter', 'step']);
const fields = new Set(['schemaVersion', 'kind', 'x', 'ys', 'type', 'split', 'formats']);
const field = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 4096;
export function parseRowChart(value: unknown): RowChartSpec | undefined {
  if (!isRecord(value) || Object.keys(value).some(key => !fields.has(key))) return;
  if (!['schemaVersion', 'kind', 'x', 'ys', 'type'].every(key => Object.hasOwn(value, key))) return;
  if (value.schemaVersion !== 1 || value.kind !== 'libre-quick-chart' || !field(value.x) || typeof value.type !== 'string' || !styles.has(value.type)) return;
  if (!Array.isArray(value.ys) || !value.ys.length || value.ys.length > 8) return;
  const ys = Array.from(value.ys);
  if (!ys.every(field) || new Set(ys).size !== ys.length) return;
  if (Object.hasOwn(value, 'split') && (typeof value.split !== 'string' || value.split.length > 4096)) return;
  let formats: RowChartFormat[] | undefined;
  if (Object.hasOwn(value, 'formats')) {
    if (!Array.isArray(value.formats) || value.formats.length > 10) return;
    const selected = new Set([value.x, ...ys, ...(value.split ? [value.split] : [])]);
    const seen = new Set<string>();
    const formatterNames = new Set(['int', 'none', 'percent', 'normalized', 'normalizedPercent', 'dateToYear', 'currency']);
    formats = [];
    for (const entry of value.formats) {
      if (!isRecord(entry) || !Object.hasOwn(entry, 'field') || !field(entry.field) || !selected.has(entry.field) || seen.has(entry.field)) return;
      if (Object.keys(entry).some(key => !['field', 'formatterFn', 'suffix', 'headerName'].includes(key))) return;
      if (Object.hasOwn(entry, 'formatterFn') && entry.formatterFn !== null && (typeof entry.formatterFn !== 'string' || !formatterNames.has(entry.formatterFn))) return;
      if (Object.hasOwn(entry, 'suffix') && entry.suffix !== null && (typeof entry.suffix !== 'string' || entry.suffix.length > 256)) return;
      if (Object.hasOwn(entry, 'headerName') && !field(entry.headerName)) return;
      seen.add(entry.field);
      formats.push({ ...entry } as RowChartFormat);
    }
  }
  return { schemaVersion: 1, kind: 'libre-quick-chart', x: value.x, ys, type: value.type as RowChartSpec['type'],
    ...(Object.hasOwn(value, 'split') ? { split: value.split as string } : {}), ...(formats ? { formats } : {}) };
}

type Row = Record<string, unknown>;
const montreal = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const zonedTime = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i;
/** Libre treats midnight UTC as a date; other explicitly zoned times keep their instant. */
export function rowChartTime(value: unknown): unknown {
  if(typeof value!=='string')return value;
  const match=zonedTime.exec(value.trim());if(!match)return value;
  if(match[2]==='00'&&match[3]==='00'&&(match[4]??'00')==='00'&&/^(Z|[+-]00:?00)$/i.test(match[5]))return match[1];
  const date=new Date(value.trim().replace(' ','T').replace(/([+-]\d{2})(\d{2})$/,'$1:$2'));if(!Number.isFinite(date.getTime()))return value;
  const parts=Object.fromEntries(montreal.formatToParts(date).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour==='24'?'00':parts.hour}:${parts.minute}:${parts.second}`;
}
const monthNames=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function monthOrder(value: string): number | undefined {
 const first=/^\s*(\d{4})\s+([A-Za-z]{3})[a-z]*\.?\s*$/.exec(value);
 const last=/^\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{4})\s*$/.exec(value);
 const year=first?.[1]??last?.[2],name=first?.[2]??last?.[1];
 if(!year||!name)return;const month=monthNames.indexOf(name.toLowerCase());return month<0?undefined:Number(year)*100+month+1;
}
function compareAxis(a: unknown,b: unknown): number {
 if(a==null||a==='')return b==null||b===''?0:1;if(b==null||b==='')return -1;
 if(typeof a==='number'&&typeof b==='number')return a-b;
 if(typeof a==='string'&&typeof b==='string'){const x=monthOrder(a),y=monthOrder(b);if(x!==undefined&&y!==undefined)return x-y;}
 return String(a).localeCompare(String(b),undefined,{numeric:true});
}
function unit(column:ColumnSpec|undefined,row:Row|undefined,key:string):{key:string;factor:number}{
 const formats=row&&Object.hasOwn(row,'_fmt')&&isRecord(row._fmt)?row._fmt:undefined;
 const override=formats&&Object.hasOwn(formats,key)&&isRecord(formats[key])?formats[key]:undefined;
 const formatter=override&&Object.hasOwn(override,'formatterFn')?override.formatterFn:column?.formatterFn;
 const suffix=override&&Object.hasOwn(override,'suffix')?override.suffix:column?.suffix;
 if(formatter==='normalizedPercent')return{key:'%',factor:100};
 if(formatter==='percent')return{key:'%',factor:1};
 return{key:typeof suffix==='string'?suffix.trim():'',factor:1};
}
function columnUnit(rows:Row[],column:ColumnSpec|undefined,key:string):string{
 const own=unit(column,undefined,key).key;let other:string|undefined;
 for(const row of rows){if(typeof row[key]!=='number'||!Number.isFinite(row[key]))continue;const next=unit(column,row,key).key;if(next===own)return own;if(other===undefined)other=next;else if(other!==next)return own;}
 return other??own;
}
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const label=(key:string,column:ColumnSpec|undefined)=>column?.headerName??key.replace(/([a-z])([A-Z])/g,'$1_$2').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const escapeText=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/** Display-only counterpart of the pinned Libre quick-chart contract. Acquired rows are never edited. */
export function rowRecipeFigure(input:Row[],columns:ColumnSpec[]|undefined,selection:unknown,theme:'dark'|'light'='dark'):(Omit<PlotlyFigure, 'data'> & { data: Record<string, unknown>[] })|null{
 const recipe=parseRowChart(selection);if(!recipe||!input.length)return null;
 const has=(key:string)=>input.some(row=>Object.hasOwn(row,key));
 if(!has(recipe.x)||recipe.ys.some(key=>!has(key))||(recipe.split&&!has(recipe.split)))return null;
 const rows=input.slice().sort((a,b)=>compareAxis(a[recipe.x],b[recipe.x]));
 const getColumn=(key:string):ColumnSpec|undefined=>{
  const base=columns?.find(column=>column.field===key),override=recipe.formats?.find(format=>format.field===key);
  if(!override)return base;
  const column:ColumnSpec={...base,field:key};
  if(Object.hasOwn(override,'formatterFn')){if(override.formatterFn===null)delete column.formatterFn;else column.formatterFn=override.formatterFn;}
  if(Object.hasOwn(override,'suffix')){if(override.suffix===null)delete column.suffix;else column.suffix=override.suffix;}
  if(override.headerName!==undefined)column.headerName=override.headerName;
  return column;
 };
 const notes:string[]=[],units:string[]=[],data:Record<string,unknown>[]=[],dropped=new Map<string,{count:number;units:Set<string>}>();
 const trace=(name:string,subset:Row[],key:string,tag:boolean)=>{
  const column=getColumn(key),selectedUnit=columnUnit(rows,column,key);let axis=units.indexOf(selectedUnit);
  if(axis<0){if(units.length===2){notes.push(`${label(key,column)} left out: a third unit on one chart.`);return;}units.push(selectedUnit);axis=units.length-1;}
  const values=subset.map(row=>{const value=row[key];if(!finite(value))return null;const actual=unit(column,row,key);if(actual.key!==selectedUnit){const skipped=dropped.get(key)??{count:0,units:new Set<string>()};skipped.count++;skipped.units.add(actual.key||'another unit');dropped.set(key,skipped);return null;}const scaled=value*actual.factor;return Number.isFinite(scaled)?scaled:null;});
  const series:Record<string,unknown>={name:tag&&selectedUnit&&!name.includes(selectedUnit)?`${name} (${selectedUnit})`:name,x:subset.map(row=>rowChartTime(row[recipe.x])),y:values};
  if(axis)series.yaxis='y2';
  if(recipe.type==='bar')series.type='bar';
  else if(recipe.type==='scatter')Object.assign(series,{type:'scatter',mode:'markers',marker:{size:8}});
  else{Object.assign(series,{type:'scatter',mode:recipe.type==='step'?'lines+markers':'lines',connectgaps:true,line:recipe.type==='step'?{shape:'hv',width:2}:{width:2}});if(recipe.type==='area')series.fill='tozeroy';if(recipe.type==='step')series.marker={size:5};}
  data.push(series);
 };
 if(recipe.split){
  const split=recipe.split,groups=new Map<unknown,Row[]>();
  for(const row of rows){const key=row[split];if(key==null)continue;if(!['string','number','boolean'].includes(typeof key))continue;if(!groups.has(key)){if(groups.size>=401)continue;groups.set(key,[]);}groups.get(key)!.push(row);}
  let keys=[...groups.keys()];if(keys.length>8){const sizes=new Map(keys.map(key=>[key,groups.get(key)!.reduce((sum,row)=>{const value=row[recipe.ys[0]];return sum+(finite(value)?Math.abs(value):0);},0)]));const largest=new Set(keys.slice().sort((a,b)=>sizes.get(b)!-sizes.get(a)!).slice(0,8));notes.push(`Showing the 8 largest of ${keys.length} series.`);keys=keys.filter(key=>largest.has(key));}
  if(recipe.ys.length>1)notes.push('Split uses the first Y column only.');
  for(const key of keys)trace(String(key),groups.get(key)!,recipe.ys[0],false);
 }else for(const key of recipe.ys)trace(label(key,getColumn(key)),rows,key,true);
 for(const [key,skipped] of dropped)notes.push(`${skipped.count} ${skipped.count===1?'row':'rows'} left out of ${label(key,getColumn(key))}: in ${[...skipped.units].join(', ')}, not ${columnUnit(rows,getColumn(key),key)||'the column unit'}.`);
 if(!data.some(series=>(series.y as unknown[]).some(finite)))return null;
 const column=getColumn(recipe.x),sample=rows.map(row=>row[recipe.x]).filter(value=>value!=null&&value!=='').slice(0,5);
 const date=column?.cellDataType==='date'||column?.cellDataType==='dateString'||(!column&&sample.length>0&&sample.every(value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value)&&Number.isFinite(Date.parse(value))));
 const numeric=column?.cellDataType==='number'||(!column&&sample.length>0&&sample.every(finite));
 const layout:Record<string,unknown>={...themedLayout(theme),margin:{l:52,r:units.length>1?52:14,t:data.length>1?26:10,b:notes.length?72:34},showlegend:data.length>1,legend:{orientation:'h',x:0,y:1.02,yanchor:'bottom',bgcolor:'rgba(0,0,0,0)'},xaxis:{automargin:true,type:date?'date':numeric?'linear':'category',...(numeric?{title:{text:escapeText(label(recipe.x,column))}}:{})}};
 units.forEach((key,index)=>{let peak=0;for(const series of data)if((series.yaxis==='y2')===(index===1))for(const value of series.y as unknown[])if(finite(value))peak=Math.max(peak,Math.abs(value));layout[index?'yaxis2':'yaxis']={automargin:true,...(index?{overlaying:'y',side:'right',showgrid:false,zeroline:false}:{}),tickformat:key==='%'?',.2f':peak>=1e5?'~s':peak>=100?',.0f':'',...(key?{ticksuffix:key==='%'?'%':' '+key}:{})};});
 if(recipe.type==='bar'){Object.assign(layout,{bargap:0.25,barmode:'group'});if(units.length>1)data.forEach((trace,index)=>{trace.offsetgroup=String(index);});}
 if(recipe.type==='scatter'||!date)layout.hovermode='closest';
 if(notes.length)layout.annotations=[{text:escapeText(notes.join(' ')),xref:'paper',yref:'paper',x:0,y:0,xanchor:'left',yanchor:'top',yshift:-40,showarrow:false}];
 return{data,layout};
}
