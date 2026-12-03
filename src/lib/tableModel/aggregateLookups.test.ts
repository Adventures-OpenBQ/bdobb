// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {compileAnalyticalModel} from './calculate';
import {evaluateAggregateFormulas,evaluateSourceFormulas} from './formulaEvaluation';
import {eligiblePool} from './facets';
import type {TableModelV1} from './types';
import type {DatasetColumn,DatasetRow} from '../widgetData/types';
function fixture(rows:DatasetRow[],derived=true){
 const columns:DatasetColumn[]=[{id:'x',label:'X'},...Array.from({length:32},(_,i)=>({id:'extra'+i,label:'Extra'+i}))];
 const model:TableModelV1={schemaVersion:1,enabled:true,params:{promotePage:false,filters:[]},categories:[],measures:[{id:'m',sourceFieldId:derived?'s':'x',aggregation:'sum'}],formulas:[...(derived?[{id:'s',name:'S',scope:'source' as const,expression:'',ast:{kind:'binary' as const,operator:'+' as const,left:{kind:'reference' as const,target:'field' as const,id:'x'},right:{kind:'literal' as const,value:1}}}]:[]),{id:'total',name:'Total',scope:'aggregate',expression:'',ast:{kind:'reference',target:'measure',id:'m'}}],layout:{rows:[],columns:[],values:['m','total']},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:true}};
 const compiled=compileAnalyticalModel(model,{columns}),pool=eligiblePool(evaluateSourceFormulas(rows,compiled),{columns});
 const scope={sourceRecordIds:new Set(pool.rows.map(r=>r.id)),categoryConstraints:new Map<string,string>(),temporalContext:{}};
 return {compiled,pool,scope};
}
it('bounds schema and provenance column reads independently of source row count',()=>{
 const sample=(n:number)=>{const f=fixture(Array.from({length:n},(_,i)=>({id:'r'+i,values:{x:i+1}})));let reads=0;
  const track=(cols:readonly DatasetColumn[])=>cols.map(c=>new Proxy(c,{get(t,k,r){if(k==='id')reads++;return Reflect.get(t,k,r);}}));
  const compiled={...f.compiled,columns:track(f.compiled.columns)};f.pool.columns=track(f.pool.columns);
  const result=evaluateAggregateFormulas(f.scope,f.pool,compiled);expect(result.cells.get('total')).toEqual({ok:true,value:n*(n+3)/2});expect(result.measureCells.get('m')).toEqual({ok:true,value:n*(n+3)/2});return reads;
 };
 expect(sample(40)).toBeLessThanOrEqual(sample(1));
});
it.each([['count','sum',12],['sum','count',undefined]] as const)('keeps first duplicate count metadata (%s then %s)',(first,second,value)=>{
 const f=fixture([{id:'a',values:{x:'12'}}],false);const columns:DatasetColumn[]=[{id:'x',label:'First',aggregation:first},{id:'x',label:'Second',aggregation:second}];
 f.pool.columns=columns;const result=evaluateAggregateFormulas(f.scope,f.pool,{...f.compiled,columns});
 expect(result.cells.get('total')).toEqual({ok:true,value});expect(result.metadata.get('total')?.sourceColumns.map(c=>c.label)).toEqual(['First']);
});
it('retains incoming error identities before indexed count normalization',()=>{
 const f=fixture([{id:'a',values:{x:'12'},cellErrors:{x:{code:'invalid-type',message:'upstream failed',dependencyIds:['original']}}}],false);
 const columns:DatasetColumn[]=[{id:'x',label:'Count',aggregation:'count'}];f.pool.columns=columns;
 const result=evaluateAggregateFormulas(f.scope,f.pool,{...f.compiled,columns});expect(result.cells.get('total')).toMatchObject({ok:false,error:{recordIds:['a'],dependencyIds:['x','original'],message:'upstream failed'}});
});
it('rebuilds indexes when schema and metadata change between calls with the same objects',()=>{
 const f=fixture([{id:'a',values:{x:'12'}}],false);const columns:DatasetColumn[]=[{id:'x',label:'First',aggregation:'count'}];const compiled={...f.compiled,columns};f.pool.columns=[columns[0]];
 const first=evaluateAggregateFormulas(f.scope,f.pool,compiled);expect(first.cells.get('total')).toEqual({ok:true,value:12});
 columns[0]={id:'x',label:'Replacement',aggregation:'sum'};f.pool.columns[0]=columns[0];const second=evaluateAggregateFormulas(f.scope,f.pool,compiled);
 expect(second.cells.get('total')).toEqual({ok:true,value:undefined});expect(second.metadata.get('total')?.sourceColumns[0].label).toBe('Replacement');expect(first.metadata.get('total')?.sourceColumns[0].label).toBe('First');
});
it('does not prepare unused provenance columns for an empty scope',()=>{
 const f=fixture([]);let reads=0;f.pool.columns=f.pool.columns.map(c=>new Proxy(c,{get(t,k,r){if(k==='id')reads++;return Reflect.get(t,k,r);}}));
 expect(evaluateAggregateFormulas(f.scope,f.pool,f.compiled).empty).toBe(true);expect(reads).toBe(0);
});
it('keeps actual lazy source dependencies and provenance order across different row branches',()=>{
 const rows=[{id:'a',values:{flag:true,x:10,y:999}},{id:'b',values:{flag:false,x:999,y:20}}];const f=fixture(rows);const columns=[...f.compiled.columns,{id:'flag',label:'Flag'},{id:'y',label:'Y'}];
 const source=f.compiled.model.formulas.find(x=>x.id==='s')!;source.ast={kind:'call',function:'IF',args:[{kind:'reference',target:'field',id:'flag'},{kind:'reference',target:'field',id:'x'},{kind:'reference',target:'field',id:'y'}]};
 const compiled=compileAnalyticalModel(f.compiled.model,{columns});const pool=eligiblePool(evaluateSourceFormulas(rows,compiled),{columns});const result=evaluateAggregateFormulas(f.scope,pool,compiled);
 expect(result.cells.get('total')).toEqual({ok:true,value:30});expect(result.metadata.get('total')?.sourceColumns.map(c=>c.id)).toEqual(['s','flag','x','y']);expect([...pool.sourceDependencies.get('a')!.get('s')!]).toEqual(['flag','x']);expect([...pool.sourceDependencies.get('b')!.get('s')!]).toEqual(['flag','y']);
});

it('seeds provenance membership from earlier aggregate inputs in the same expression',()=>{
 const f=fixture([{id:'a',values:{x:10,y:20}}],false),columns=[...f.compiled.columns,{id:'y',label:'Y'}];
 const sum=(id:string)=>({kind:'call' as const,function:'sum' as const,args:[{kind:'reference' as const,target:'field' as const,id}]});
 f.compiled.model.formulas[0].ast={kind:'binary',operator:'+',left:sum('x'),right:{kind:'binary',operator:'+',left:sum('y'),right:sum('x')}};
 const compiled=compileAnalyticalModel(f.compiled.model,{columns}),pool=eligiblePool(evaluateSourceFormulas(f.pool.rows,compiled),{columns});const result=evaluateAggregateFormulas(f.scope,pool,compiled);
 expect(result.cells.get('total')).toEqual({ok:true,value:40});expect(result.metadata.get('total')?.sourceColumns.map(c=>c.id)).toEqual(['x','y']);
});
