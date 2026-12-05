// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {evaluateSourceFormulas} from './formulaEvaluation';
import {context,formula,literal,profit,ref} from './evaluationTestHelpers';
import type {DatasetColumn} from '../widgetData/types';

it('diagnostic lookup work does not grow with source row count',()=>{
 const sample=(count:number)=>{
  const cycle=formula('cycle',{kind:'reference',target:'formula',id:'cycle'}),base=context([cycle,profit]);let reads=0;
  const diagnostics=base.graph.diagnostics.map(d=>new Proxy(d,{get(target,key,receiver){if(key==='definitionId')reads++;return Reflect.get(target,key,receiver);}}));
  const result=evaluateSourceFormulas(Array.from({length:count},(_,i)=>({id:'r'+i,values:{revenue:10,cost:4}})),{...base,graph:{...base.graph,diagnostics}});
  expect(result.rows).toHaveLength(count);expect(result.formulaCells.get('r0')?.get('profit')).toEqual({ok:true,value:6});return reads;
 };
 expect(sample(40)).toBeLessThanOrEqual(sample(1));
});
it('schema lookup work does not grow with source row count',()=>{
 const sample=(count:number)=>{const base=context([profit]);let reads=0;
  const columns=base.columns.map(c=>new Proxy(c,{get(target,key,receiver){if(key==='id')reads++;return Reflect.get(target,key,receiver);}}));
  const result=evaluateSourceFormulas(Array.from({length:count},(_,i)=>({id:'r'+i,values:{revenue:10,cost:4}})),{...base,columns});
  expect(result.rows.at(-1)?.values.profit).toBe(6);return reads;
 };
 expect(sample(40)).toBeLessThanOrEqual(sample(1));
});
it('skips diagnostic lookup preparation for an empty invalid source',()=>{
 const base=context([formula('cycle',{kind:'reference',target:'formula',id:'cycle'}),profit]);let reads=0;
 const diagnostics=base.graph.diagnostics.map(d=>new Proxy(d,{get(target,key,receiver){if(key==='definitionId')reads++;return Reflect.get(target,key,receiver);}}));
 const result=evaluateSourceFormulas([],{...base,graph:{...base.graph,diagnostics}});
 expect(result.rows).toEqual([]);expect(result.formulaCells.size).toBe(0);expect(reads).toBe(0);expect(result.graphDiagnostics).toBe(diagnostics);
});
it('keeps own-property collisions row-specific, including undefined values',()=>{
 const model=context([profit]),rows=[{id:'a',values:{revenue:10,cost:4,profit:undefined}},{id:'b',values:{revenue:10,cost:4}}];
 const result=evaluateSourceFormulas(rows,model);
 expect(result.formulaCells.get('a')?.get('profit')).toMatchObject({ok:false,error:{code:'ambiguous-reference',recordIds:['a']}});
 expect(result.formulaCells.get('b')?.get('profit')).toEqual({ok:true,value:6});expect(rows[1].values.profit).toBeUndefined();
});
it.each([['count','sum',true],['sum','count',false]] as const)('preserves first duplicate column metadata (%s before %s)',(first,second,numeric)=>{
 const base=context([formula('copy',ref('revenue'))]),columns:DatasetColumn[]=[{id:'revenue',label:'First',aggregation:first},{id:'revenue',label:'Second',aggregation:second}];
 const result=evaluateSourceFormulas([{id:'r',values:{revenue:'12'}}],{...base,columns});
 expect(result.rows[0].values.copy).toBe(numeric?12:'12');
});
it('preserves incoming errors before count normalization and category propagation',()=>{
 const model=context([formula('copy',ref('revenue'))],[{id:'category',name:'Category',sourceFieldId:'copy',transform:'native'}]);
 const result=evaluateSourceFormulas([{id:'r',values:{revenue:'12'},cellErrors:{revenue:{code:'invalid-type',message:'upstream failed',dependencyIds:['original']}}}],{...model,columns:[{id:'revenue',label:'Count',aggregation:'count'}]});
 expect(result.formulaCells.get('r')?.get('copy')).toMatchObject({ok:false,error:{code:'blocked-dependency',recordIds:['r'],dependencyIds:['revenue','original']}});
 expect(result.members.get('r')?.get('category')).toMatchObject({ok:false,error:{code:'blocked-dependency',message:'upstream failed'}});
});
it('keeps empty results fresh and rebuilds lookups when the same model changes',()=>{
 const model=context([formula('value',literal(1))]),rows=[{id:'r',values:{}}];
 expect(evaluateSourceFormulas([],model).rows).toEqual([]);const first=evaluateSourceFormulas(rows,model);first.rows[0].values.value=999;
 model.graph.entries[0].value!.ast=literal(2);
 const next=evaluateSourceFormulas(rows,model);expect(next.rows[0].values.value).toBe(2);expect(next.formulaCells.get('r')?.get('value')).toEqual({ok:true,value:2});expect(rows[0].values).toEqual({});
});
