// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {compileAnalyticalModel} from './calculate';
import {evaluateAggregateFormulas,evaluateSourceFormulas} from './formulaEvaluation';
import {eligiblePool} from './facets';
import {compileStatement} from '../statementModel/compile';
import {fixture as statementFixture} from '../statementModel/compileFixtures';
import type {FormulaAst,TableModelV1} from './types';
import type {DatasetRow} from '../widgetData/types';
const ref=(id='m'):FormulaAst=>({kind:'reference',target:'measure',id});
function fixture(rows:DatasetRow[]=[{id:'a',values:{x:10,region:'A',date:'2025-03-01'}},{id:'b',values:{x:20,region:'B',date:'2025-01-01'}}],change?:(m:TableModelV1)=>void){
 const columns=[{id:'x',label:'X'},{id:'region',label:'Region'},{id:'date',label:'Date'},{id:'y',label:'Y'},{id:'flag',label:'Flag'}];
 const model:TableModelV1={schemaVersion:1,enabled:true,params:{promotePage:false,filters:[]},categories:[{id:'r',name:'Region',sourceFieldId:'region',transform:'native'}],measures:[{id:'m',sourceFieldId:'x',aggregation:'sum'}],formulas:[{id:'a',name:'A',scope:'aggregate',expression:'',format:'percent',ast:{kind:'binary',operator:'+',left:ref(),right:ref()}},{id:'b',name:'B',scope:'aggregate',expression:'',format:'integer',ast:ref()}],layout:{rows:[],columns:[],values:['m','a','b']},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:true}};
 change?.(model);const compiled=compileAnalyticalModel(model,{columns});const pool=eligiblePool(evaluateSourceFormulas(rows,compiled),{columns});
 const scope={sourceRecordIds:new Set(pool.rows.map(r=>r.id)),categoryConstraints:new Map<string,string>(),temporalContext:{dateFieldId:'date'}};
 let reads=0;for(const row of pool.rows)row.values=new Proxy(row.values,{get(t,k,r){if(k==='x')reads++;return Reflect.get(t,k,r);}});
 return {compiled,pool,scope,reads:()=>reads};
}
it('reads each successful configured measure once per exact scope and returns independent consumer cells',()=>{
 const f=fixture(),result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toEqual({ok:true,value:60});expect(result.cells.get('b')).toEqual({ok:true,value:30});expect(result.measureCells.get('m')).toEqual({ok:true,value:30});expect(f.reads()).toBe(2);
 expect(result.cells.get('b')).not.toBe(result.measureCells.get('m'));expect(result.metadata.get('b')?.sourceColumns).not.toBe(result.measureMetadata.get('m')?.sourceColumns);
 expect(result.metadata.get('a')?.format).toBe('percent');expect(result.metadata.get('b')?.format).toBe('integer');expect(result.measureMetadata.get('m')?.format).toBeUndefined();
 result.metadata.get('b')!.sourceColumns.length=0;expect(result.measureMetadata.get('m')?.sourceColumns.map(c=>c.id)).toEqual(['x']);
});
it('does not reuse failures across consumer definitions or erase exact source dependencies',()=>{
 const f=fixture([{id:'bad',values:{x:NaN,region:'A',date:'2025-01-01'}},{id:'good',values:{x:20,region:'B',date:'2025-01-02'}}]);const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 for(const id of ['a','b','m']){const cell=id==='m'?result.measureCells.get(id):result.cells.get(id);expect(cell).toMatchObject({ok:false,error:{definitionId:id,recordIds:['bad'],dependencyIds:['x']}});}
 expect(f.reads()).toBe(8);expect(result.metadata.get('a')?.sourceColumns.map(c=>c.id)).toEqual(['x']);
});
it('keeps member and root scopes separate',()=>{
 const f=fixture(undefined,m=>{m.formulas[1].ast={kind:'member',value:ref(),selectors:[{categoryId:'r',memberKey:'["string","B"]'}]};});
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('a')).toEqual({ok:true,value:60});expect(result.cells.get('b')).toEqual({ok:true,value:20});expect(result.measureCells.get('m')).toEqual({ok:true,value:30});
 expect(result.metadata.get('b')?.scopes[0].categoryConstraints.get('r')).toBe('["string","B"]');
});
it('does not carry results across calls when input values or aggregation change on the same objects',()=>{
 const f=fixture(),first=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);f.pool.rows[0].values.x=1;f.pool.rows[1].values.x=2;
 const second=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(second.cells.get('a')).toEqual({ok:true,value:6});expect(second.measureCells.get('m')).toEqual({ok:true,value:3});expect(first.measureCells.get('m')).toEqual({ok:true,value:30});
 f.compiled.symbols.measures[0].aggregation='count';expect(evaluateAggregateFormulas(f.scope,f.pool,f.compiled).measureCells.get('m')).toEqual({ok:true,value:2});
});
it('preserves lazy branches without leaking an unselected measure provenance into the consumer',()=>{
 const f=fixture(undefined,m=>{m.formulas[0].ast={kind:'call',function:'IF',args:[{kind:'literal',value:false},ref(),{kind:'literal',value:7}]};});
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('a')).toEqual({ok:true,value:7});expect(result.metadata.get('a')?.sourceColumns).toEqual([]);expect(result.metadata.get('a')?.scopes).toEqual([]);expect(result.cells.get('b')).toEqual({ok:true,value:30});
});
it('keeps differently configured measure IDs distinct',()=>{
 const f=fixture(undefined,m=>{m.measures.push({id:'max',sourceFieldId:'x',aggregation:'max'});m.formulas[0].ast={kind:'binary',operator:'+',left:ref(),right:ref('max')};m.formulas[1].ast=ref('max');});
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('a')).toEqual({ok:true,value:50});expect(result.cells.get('b')).toEqual({ok:true,value:20});expect(result.measureCells.get('m')).toEqual({ok:true,value:30});
});
it('preserves missing aggregation and unvalidated-model errors instead of admitting a result',()=>{
 const f=fixture(undefined,m=>{m.measures[0].aggregation=undefined;});let result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toMatchObject({ok:false,error:{definitionId:'a'}});expect(result.measureCells.get('m')).toEqual({ok:true,value:null});
 result=evaluateAggregateFormulas(f.scope,f.pool,{...f.compiled,graph:{...f.compiled.graph,externalValidation:'not-performed'}});expect(result.measureCells.get('m')).toMatchObject({ok:false,error:{code:'unvalidated-model',definitionId:'m'}});
});
it('retains incoming count error precedence and successful count normalization',()=>{
 const f=fixture([{id:'a',values:{x:'12',region:'A',date:'2025-01-01'}}]);const columns=f.compiled.columns.map(c=>c.id==='x'?{...c,aggregation:'count' as const}:c);const compiled={...f.compiled,columns};
 let result=evaluateAggregateFormulas(f.scope,f.pool,compiled);expect(result.cells.get('a')).toEqual({ok:true,value:24});expect(result.measureCells.get('m')).toEqual({ok:true,value:12});
 f.pool.rows[0].cellErrors={x:{code:'invalid-type',message:'incoming',dependencyIds:['original']}};result=evaluateAggregateFormulas(f.scope,f.pool,compiled);
 expect(result.cells.get('b')).toMatchObject({ok:false,error:{definitionId:'b',recordIds:['a'],dependencyIds:['x','original'],message:'incoming'}});
});
it('does not cache non-scalar successful measure values',()=>{
 const f=fixture([{id:'a',values:{x:{v:1},region:'A',date:'2025-01-01'}},{id:'b',values:{x:{v:2},region:'B',date:'2025-02-01'}}],m=>{m.measures[0].aggregation='first';});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('b')).toEqual({ok:true,value:{v:1}});expect(result.measureCells.get('m')).toEqual({ok:true,value:{v:1}});expect(f.reads()).toBe(8);
});
it('bypasses reuse for execution descriptors even on an auxiliary ordinary measure',()=>{
 const f=fixture(),statement=statementFixture(),execution=compileStatement(statement.statement,statement.source.columns).execution;
 const result=evaluateAggregateFormulas(f.scope,f.pool,{...f.compiled,execution});expect(result.measureCells.get('m')).toEqual({ok:true,value:30});expect(f.reads()).toBe(8);
});
it('retains actual row-dependent source provenance and ordered columns when sharing a result',()=>{
 const f=fixture([{id:'a',values:{x:10,y:999,flag:true,region:'A',date:'2025-01-01'}},{id:'b',values:{x:999,y:20,flag:false,region:'B',date:'2025-02-01'}}],m=>{m.measures[0].sourceFieldId='chosen';m.formulas.unshift({id:'chosen',name:'Chosen',scope:'source',expression:'',ast:{kind:'call',function:'IF',args:[{kind:'reference',target:'field',id:'flag'},{kind:'reference',target:'field',id:'x'},{kind:'reference',target:'field',id:'y'}]}});});
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('a')).toEqual({ok:true,value:60});expect(result.cells.get('b')).toEqual({ok:true,value:30});
 for(const meta of [result.metadata.get('a'),result.metadata.get('b'),result.measureMetadata.get('m')])expect(meta?.sourceColumns.map(c=>c.id)).toEqual(['chosen','flag','x','y']);
 expect([...f.pool.sourceDependencies.get('a')!.get('chosen')!]).toEqual(['flag','x']);expect([...f.pool.sourceDependencies.get('b')!.get('chosen')!]).toEqual(['flag','y']);
});

it('merges cached provenance after existing consumer columns while leaving direct aggregate calls independent',()=>{
 const sum=(id:string):FormulaAst=>({kind:'call',function:'sum',args:[{kind:'reference',target:'field',id}]});
 const f=fixture([{id:'a',values:{x:10,y:1,region:'A',date:'2025-01-01'}},{id:'b',values:{x:20,y:2,region:'B',date:'2025-02-01'}}],m=>{m.formulas[1].ast={kind:'binary',operator:'+',left:{kind:'binary',operator:'+',left:sum('y'),right:ref()},right:sum('x')};});
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('b')).toEqual({ok:true,value:63});expect(result.metadata.get('b')?.sourceColumns.map(c=>c.id)).toEqual(['y','x']);expect(result.metadata.get('b')?.format).toBe('integer');expect(result.measureMetadata.get('m')?.sourceColumns.map(c=>c.id)).toEqual(['x']);expect(f.reads()).toBe(4);
});
it('reuses a successful undefined value without treating it as a cache miss',()=>{
 const f=fixture([{id:'a',values:{x:undefined,region:'A',date:'2025-01-01'}},{id:'b',values:{x:undefined,region:'B',date:'2025-02-01'}}]);
 const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);expect(result.cells.get('a')).toMatchObject({ok:false,error:{code:'invalid-type',definitionId:'a'}});expect(result.cells.get('b')).toEqual({ok:true,value:undefined});expect(result.measureCells.get('m')).toEqual({ok:true,value:undefined});expect(f.reads()).toBe(2);
});
it.each(['count','uniqueCount'] as const)('preserves numeric metadata for cached %s results',aggregation=>{
 const f=fixture([{id:'a',values:{x:10,region:'A',date:'2025-01-01'}},{id:'b',values:{x:10,region:'B',date:'2025-02-01'}}],m=>{m.measures[0].aggregation=aggregation;});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled),value=aggregation==='count'?2:1;
 expect(result.cells.get('a')).toEqual({ok:true,value:value*2});expect(result.cells.get('b')).toEqual({ok:true,value});expect(result.measureCells.get('m')).toEqual({ok:true,value});
 for(const meta of [result.metadata.get('a'),result.metadata.get('b'),result.measureMetadata.get('m')])expect(meta?.valueKind).toBe('number');expect(f.reads()).toBe(2);
});
it('reuses within one resolved member scope and conservatively misses separately resolved scopes',()=>{
 const member=(value:FormulaAst):FormulaAst=>({kind:'member',value,selectors:[{categoryId:'r',memberKey:'["string","B"]'}]});
 const f=fixture(undefined,m=>{m.formulas[0].ast=member({kind:'binary',operator:'+',left:ref(),right:ref()});m.formulas[1].ast=member(ref());});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toEqual({ok:true,value:40});expect(result.cells.get('b')).toEqual({ok:true,value:20});expect(result.measureCells.get('m')).toEqual({ok:true,value:30});expect(f.reads()).toBe(4);expect(result.metadata.get('a')?.scopes[0]).not.toBe(result.metadata.get('b')?.scopes[0]);
});
it('does not admit a nonempty first consumer metadata prefix as if it belonged to the measure',()=>{
 const f=fixture([{id:'a',values:{x:10,y:1,region:'A',date:'2025-01-01'}},{id:'b',values:{x:20,y:2,region:'B',date:'2025-02-01'}}],m=>{m.formulas[0].ast={kind:'binary',operator:'+',left:{kind:'call',function:'sum',args:[{kind:'reference',target:'field',id:'y'}]},right:ref()};});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toEqual({ok:true,value:33});expect(result.cells.get('b')).toEqual({ok:true,value:30});expect(result.metadata.get('a')?.sourceColumns.map(c=>c.id)).toEqual(['y','x']);expect(result.metadata.get('b')?.sourceColumns.map(c=>c.id)).toEqual(['x']);expect(f.reads()).toBe(4);
});
it('requires an empty scope list as well as empty columns before admission',()=>{
 const f=fixture(undefined,m=>{m.formulas[0].ast={kind:'binary',operator:'+',left:{kind:'member',value:{kind:'call',function:'sum',args:[{kind:'literal',value:1}]},selectors:[{categoryId:'r',memberKey:'["string","B"]'}]},right:ref()};});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toEqual({ok:true,value:31});expect(result.metadata.get('a')?.scopes).toHaveLength(2);expect(result.metadata.get('b')?.scopes).toHaveLength(1);expect(result.metadata.get('b')?.scopes[0]).toBe(f.scope);expect(f.reads()).toBe(4);
});
it('owns cache provenance lists when the first consumer later accumulates other columns and scopes',()=>{
 const f=fixture([{id:'a',values:{x:10,y:1,region:'A',date:'2025-01-01'}},{id:'b',values:{x:20,y:2,region:'B',date:'2025-02-01'}}],m=>{m.formulas[0].ast={kind:'binary',operator:'+',left:ref(),right:{kind:'member',value:{kind:'call',function:'sum',args:[{kind:'reference',target:'field',id:'y'}]},selectors:[{categoryId:'r',memberKey:'["string","B"]'}]}};});const result=evaluateAggregateFormulas(f.scope,f.pool,f.compiled);
 expect(result.cells.get('a')).toEqual({ok:true,value:32});expect(result.metadata.get('a')?.sourceColumns.map(c=>c.id)).toEqual(['x','y']);expect(result.metadata.get('a')?.scopes).toHaveLength(2);expect(result.metadata.get('b')?.sourceColumns.map(c=>c.id)).toEqual(['x']);expect(result.metadata.get('b')?.scopes).toHaveLength(1);expect(result.measureMetadata.get('m')?.sourceColumns.map(c=>c.id)).toEqual(['x']);expect(f.reads()).toBe(2);
});
