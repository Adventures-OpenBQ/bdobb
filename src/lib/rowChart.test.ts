// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {parseRowChart,rowChartTime,rowRecipeFigure} from './rowChart';
import type {ColumnSpec} from './types';
const recipe={schemaVersion:1,kind:'libre-quick-chart',x:'date',ys:['value'],type:'line'};
const rows=[{date:'2026-12-08',value:0.234,other:5},{date:'2026-12-07',value:0.1,other:6}];
const columns:ColumnSpec[]=[{field:'date',cellDataType:'date'},{field:'value',headerName:'Ownership',cellDataType:'number',formatterFn:'normalizedPercent'},{field:'other',headerName:'Spread',cellDataType:'number',suffix:'bp'}];
it('preserves two distinct units and the requested series order',()=>{
 const figure=rowRecipeFigure(rows,columns,{...recipe,ys:['value','other']})!;
 expect(figure.data).toHaveLength(2);expect(figure.data[0]).toMatchObject({name:'Ownership (%)',y:[10,23.400000000000002]});expect(figure.data[1]).toMatchObject({name:'Spread (bp)',y:[6,5],yaxis:'y2'});expect(figure.layout).toMatchObject({yaxis:{ticksuffix:'%'},yaxis2:{ticksuffix:' bp',overlaying:'y'}});
});
it('omits a third unit explicitly without rejecting the two supported axes',()=>{
 const figure=rowRecipeFigure(rows.map(row=>({...row,third:7})),[...columns,{field:'third',suffix:'USD'}],{...recipe,ys:['value','other','third']})!;
 expect(figure.data).toHaveLength(2);expect(JSON.stringify(figure.layout.annotations)).toContain('third unit');
});
it('leaves a conflicting per-row unit out and reports it',()=>{
 const figure=rowRecipeFigure([{date:'2026-12-07',value:0.1},{date:'2026-12-08',value:5,_fmt:{value:{formatterFn:'int',suffix:'bp'}}}],columns,recipe)!;
 expect(figure.data[0].y).toEqual([10,null]);expect(JSON.stringify(figure.layout.annotations)).toContain('1 row left out');
});
it('uses the common alternate unit when every numeric row declares it',()=>{
 const figure=rowRecipeFigure([{date:'2026-12-08',value:5,_fmt:{value:{formatterFn:'int',suffix:'bp'}}}],columns,recipe)!;
 expect(figure.data[0].y).toEqual([5]);expect(figure.layout.yaxis).toMatchObject({ticksuffix:' bp'});
});
it('keeps only the eight largest split groups, in their original encounter order',()=>{
 const input=Array.from({length:9},(_,i)=>({date:'2026-12-08',group:String.fromCharCode(65+i),value:i+1}));
 const figure=rowRecipeFigure(input,undefined,{...recipe,split:'group'})!;
 expect(figure.data.map(trace=>trace.name)).toEqual(['B','C','D','E','F','G','H','I']);expect(JSON.stringify(figure.layout.annotations)).toContain('8 largest of 9');
});
it('does not lose categories named like object prototypes',()=>{
 const figure=rowRecipeFigure([{date:'2026-12-08',group:'__proto__',value:2},{date:'2026-12-08',group:'constructor',value:3}],undefined,{...recipe,split:'group'})!;
 expect(figure.data.map(trace=>trace.name)).toEqual(['__proto__','constructor']);
});
it.each(['bar','area','scatter','step'])('retains the source %s marks',type=>{
 const figure=rowRecipeFigure(rows,undefined,{...recipe,type})!;const trace=figure.data[0];
 if(type==='bar'){expect(trace.type).toBe('bar');expect(trace.orientation).toBeUndefined();}
 if(type==='area')expect(trace.fill).toBe('tozeroy');
 if(type==='scatter')expect(trace.mode).toBe('markers');
 if(type==='step'){expect(trace.line).toMatchObject({shape:'hv'});expect(trace.mode).toBe('lines+markers');}
});
it('keeps dates and numeric axes intact and converts only explicitly zoned times',()=>{
 expect(rowChartTime('2026-12-08T00:00:00Z')).toBe('2026-12-08');
 expect(rowChartTime('2026-12-08T14:30:00Z')).toBe('2026-12-08 09:30:00');
 expect(rowChartTime('2026-12-08 09:30:00')).toBe('2026-12-08 09:30:00');expect(rowChartTime(30.019178)).toBe(30.019178);
});
it('sorts named month periods by month and never edits source rows',()=>{
 const input=[{date:'February 2026',value:2},{date:'January 2026',value:1}];const before=structuredClone(input);Object.freeze(input);for(const row of input)Object.freeze(row);
 const figure=rowRecipeFigure(input,undefined,recipe)!;expect(figure.data[0].x).toEqual(['January 2026','February 2026']);expect(input).toEqual(before);
});
it('refuses absent selected fields instead of choosing unrelated numbers',()=>{
 expect(rowRecipeFigure(rows,undefined,{...recipe,x:'missing'})).toBeNull();expect(rowRecipeFigure(rows,undefined,{...recipe,ys:['missing']})).toBeNull();
});
it('retains explicit source unit/header overrides independently of provider defaults',()=>{
 const spec={...recipe,formats:[{field:'value',formatterFn:'percent',headerName:'Source percentage'}]};
 expect(parseRowChart(spec)).toMatchObject({formats:spec.formats});
 const figure=rowRecipeFigure(rows,columns,spec)!;expect(figure.data[0]).toMatchObject({name:'Source percentage (%)',y:[0.1,0.234]});expect(figure.layout.yaxis).toMatchObject({ticksuffix:'%'});
});
it('supports an explicit source override clearing a provider formatter',()=>{
 const figure=rowRecipeFigure(rows,columns,{...recipe,formats:[{field:'value',formatterFn:null}]})!;
 expect(figure.data[0].y).toEqual([0.1,0.234]);expect(figure.layout.yaxis).not.toHaveProperty('ticksuffix');
});
it('uses an explicit row unit clear rather than retaining the provider percentage',()=>{
 const figure=rowRecipeFigure([{date:'2026-12-08',value:5,_fmt:{value:{formatterFn:null,suffix:'bp'}}}],columns,recipe)!;
 expect(figure.data[0].y).toEqual([5]);expect(figure.layout.yaxis).toMatchObject({ticksuffix:' bp'});
});
it('rejects unbounded, unknown or duplicate selected format overrides',()=>{
 for(const formats of [
  [{field:'other',formatterFn:'percent'}],
  [{field:'value',formatterFn:'callback()'}],
  [{field:'value',formatterFn:'percent'},{field:'value',suffix:'bp'}],
  [{field:'value',suffix:'a'.repeat(257)}],
  [{field:'value',headerName:''}],
  [{field:'value',callback:'invoke()'}],
 ])expect(parseRowChart({...recipe,formats})).toBeUndefined();
});
it('keeps mixed-unit bars side by side across their two axes',()=>{
 const figure=rowRecipeFigure(rows,columns,{...recipe,type:'bar',ys:['value','other']})!;
 expect(figure.data.map(trace=>trace.offsetgroup)).toEqual(['0','1']);
 expect(figure.layout).toMatchObject({barmode:'group',yaxis2:{overlaying:'y'}});
});
