// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {afterEach,expect,it,vi} from 'vitest';
import {createWorkerHandler} from './table.worker';
import {calculateView} from './engine';
import * as stores from './resultStore';
import {input,definition as legacy,revision} from './fixtures';
import type {ExecutionResponse,ExecutionRequest,TableDefinition} from './types';
import type {TableModelV1} from '../tableModel/types';
import {fixture as statementFixture} from '../statementModel/compileFixtures';
const model:TableModelV1={schemaVersion:1,enabled:true,params:{promotePage:false,filters:[]},categories:[{id:'regionCategory',name:'Region',sourceFieldId:'region',transform:'native'}],measures:[{id:'sum',sourceFieldId:'revenue',aggregation:'sum'}],formulas:[],layout:{rows:['regionCategory'],columns:[],values:['sum']},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:false}};
const analytical:TableDefinition={table:{},search:'',analytical:model};
afterEach(()=>vi.restoreAllMocks());
function session(){const messages:ExecutionResponse[]=[];const handler=createWorkerHandler(response=>messages.push(response));let serial=0;
 return {messages,handler,async send(kind:ExecutionRequest['kind'],body:Record<string,unknown>={},r=revision){const requestId='ownership-'+(++serial);await handler({kind,requestId,revision:r,...body});const result=messages.find(v=>v.requestId===requestId);expect(result).toBeDefined();return result!;},async apply(definition=analytical,selection:unknown={kind:'none'}){return this.send('applyModel',{definition,selection});}};
}
it('transfers fresh private analytical and legacy views without a whole-view clone',async()=>{
 const s=session();await s.send('registerInput',{input,inputRevision:revision.input});const native=globalThis.structuredClone,views:unknown[]=[];
 vi.spyOn(globalThis,'structuredClone').mockImplementation((value,options)=>{if(value&&typeof value==='object'&&'logicalRows'in value&&'selectionHierarchy'in value)views.push(value);return native(value,options);});
 expect(await s.apply()).toMatchObject({kind:'viewReady'});expect(views).toHaveLength(0);
 expect(await s.apply(legacy)).toMatchObject({kind:'viewReady'});expect(views).toHaveLength(0);
});
it('keeps caller-owned constructor snapshots and revision copies',()=>{
 const view=calculateView(input,analytical,{kind:'none'}),r={...revision},store=stores.createResultStore(view,r),before=store.ready('before',revision);
 view.definition={table:{},search:'MUTATED'};view.columns=[];r.input++;
 expect(store.ready('before',revision)).toEqual(before);
});
it('transfers a fresh private statement view without a whole-view clone',async()=>{
 const {source,statement}=statementFixture(),s=session();await s.send('registerInput',{input:source,inputRevision:revision.input});
 const native=globalThis.structuredClone,views:unknown[]=[];
 vi.spyOn(globalThis,'structuredClone').mockImplementation((value,options)=>{if(value&&typeof value==='object'&&'logicalRows'in value&&'selectionHierarchy'in value)views.push(value);return native(value,options);});
 expect(await s.apply({table:{},search:'',analytical:statement})).toMatchObject({kind:'viewReady'});expect(views).toHaveLength(0);
});
it('isolates legacy and statement deliveries after private-view transfer',async()=>{
 const {source,statement}=statementFixture();
 for(const [dataset,definition] of [[input,legacy],[source,{table:{},search:'',analytical:statement}]] as const){
  const s=session();await s.send('registerInput',{input:dataset,inputRevision:revision.input});await s.apply(definition);
  const before=await s.send('totals'),saved=structuredClone(before);expect(before.kind).toBe('totals');
  before.completeness.warnings.push('MUTATED');before.revision.input=999;
  if(before.kind==='totals')for(const key of Object.keys(before.values))before.values[key]=-999;
  const after=await s.send('totals');expect({...after,requestId:saved.requestId}).toEqual(saved);
 }
});
it('owned constructor copies deliveries and revision, with the view transferred exactly once',()=>{
 const view=calculateView(input,analytical,{kind:'none'}),r={...revision},native=globalThis.structuredClone,clones:unknown[]=[];
 vi.spyOn(globalThis,'structuredClone').mockImplementation((value,options)=>{clones.push(value);return native(value,options);});
 const store=stores.createWorkerOwnedResultStore(view,r);expect(clones).not.toContain(view);r.input++;
 const rows=store.rows('rows',revision,{groupPath:[],offset:0,limit:100});const original=structuredClone(rows);rows.rows[0].values.sum=-999;
 expect(store.rows('rows',revision,{groupPath:[],offset:0,limit:100})).toEqual(original);
 expect(()=>store.totals('stale',{...revision,output:99})).toThrow('revision');
});
it('error envelope mutation cannot alter active stored metadata or results',async()=>{
 const s=session();await s.send('registerInput',{input,inputRevision:1});await s.apply();const before=await s.send('totals');
 const error=await s.send('rows',{request:{groupPath:['missing'],offset:0,limit:100}});expect(error.kind).toBe('error');
 error.completeness.kind='unknown';error.completeness.warnings.push('MUTATED');error.diagnostics.push({code:'MUTATED',message:'MUTATED',severity:'error'});
 const after=await s.send('totals');expect({...after,requestId:before.requestId}).toEqual(before);
});
it('owned stores isolate every delivery, including deferred export batches',()=>{
 const store=stores.createWorkerOwnedResultStore(calculateView(input,analytical,{kind:'none'}),revision);
 const read=()=>[store.ready('r',revision),store.rows('b',revision,{groupPath:[],offset:0,limit:1}),store.facets('f',revision,'regionCategory'),store.totals('t',revision),store.chartData('c',revision,['sum']),store.inspect('i',revision,{collection:'warnings',offset:0,limit:100}),store.selection('s',revision,{kind:'summary'},[])];
 const before=read();for(const response of read()){response.completeness.warnings.push('MUTATED');response.revision.input=999;response.diagnostics.push({code:'MUTATED',message:'MUTATED',severity:'error'});}
 expect(read()).toEqual(before);
 const batches=store.presented('p',revision,'transfer',1)[Symbol.iterator](),first=batches.next().value!;
 first.rows[0].values.sum=-999;first.completeness.warnings.push('MUTATED');first.revision.input=999;
 const second=batches.next().value!;expect(second.revision).toEqual(revision);expect(second.completeness.warnings).not.toContain('MUTATED');
 expect([...store.presented('p',revision,'transfer',1)][0].rows[0].values.sum).not.toBe(-999);expect(read()).toEqual(before);
});
it('retains public response isolation and commits selection through applyModel',async()=>{
 const s=session();const acquired=structuredClone(input);await s.send('registerInput',{input:acquired,inputRevision:1});const ready=await s.apply();expect(ready.kind).toBe('viewReady');
 acquired.rows[0].values.revenue=999999;const first=await s.send('rows',{request:{groupPath:[],offset:0,limit:100}});if(first.kind!=='rows')throw Error('Expected rows');const held=structuredClone(first);first.rows[0].values.sum=-999;
 const repeated=await s.send('rows',{request:{groupPath:[],offset:0,limit:100}});expect({...repeated,requestId:held.requestId}).toEqual(held);
 const all=await s.send('selection',{action:{kind:'all'},visibleIds:[]});if(all.kind!=='selection')throw Error('Expected selection');const selected=structuredClone(all.selection);await s.apply(analytical,selected);
 const summary=await s.send('selection',{action:{kind:'summary'},visibleIds:[]});expect(summary).toMatchObject({kind:'selection',selection:selected,selectedCount:2});
 if(summary.kind!=='selection'||summary.selection.kind!=='allMatching')throw Error('Expected allMatching');summary.selection.excludedIds.push('MUTATED');expect(await s.send('selection',{action:{kind:'summary'},visibleIds:[]})).toMatchObject({selection:selected});
 const total=await s.send('totals');expect(total).toMatchObject({values:{sum:120}});
});
it('source replacement and disposal invalidate old results without changing held packets',async()=>{
 const s=session();await s.send('registerInput',{input,inputRevision:1});await s.apply();const held=await s.send('totals'),saved=structuredClone(held),changed=structuredClone(input);changed.rows[0].values.revenue=50;
 const next={...revision,input:2,model:2,output:2};await s.send('registerInput',{input:changed,inputRevision:2},next);await s.send('applyModel',{definition:analytical,selection:{kind:'none'}},next);
 expect(await s.send('totals',{},next)).toMatchObject({values:{sum:160}});expect(held).toEqual(saved);expect(await s.send('totals')).toMatchObject({kind:'error',error:{code:'REVISION_MISMATCH'}});
 await s.handler({kind:'dispose',requestId:'dispose',revision:next});expect(await s.send('totals',{},next)).toMatchObject({kind:'error'});
});

function sourceEvidenceView(){
 const definition:TableModelV1={...structuredClone(model),measures:[{id:'sum',sourceFieldId:'scaled',aggregation:'sum'}],formulas:[
  {id:'lifted',name:'Lifted',scope:'source',expression:'',ast:{kind:'binary',operator:'+',left:{kind:'reference',target:'field',id:'revenue'},right:{kind:'literal',value:1}}},
  {id:'scaled',name:'Scaled',scope:'source',expression:'',ast:{kind:'binary',operator:'*',left:{kind:'reference',target:'formula',id:'lifted'},right:{kind:'literal',value:2}}},
  {id:'twice',name:'Twice',scope:'aggregate',expression:'',ast:{kind:'binary',operator:'+',left:{kind:'reference',target:'measure',id:'sum'},right:{kind:'reference',target:'measure',id:'sum'}}},
 ],layout:{rows:['regionCategory'],columns:[],values:['sum','twice']}};
 return calculateView(input,{table:{},search:'',analytical:definition},{kind:'none'});
}
it('owned admission detaches completed source evidence from both retained roots without mutating the graph',()=>{
 const view=sourceEvidenceView(),pool=view.analytical!.pool,universe=pool.universe,dependencies=pool.sourceDependencies,original=structuredClone(dependencies),cells=pool.formulaCells,members=pool.members;
 expect(dependencies).toBe(universe.sourceDependencies);expect(dependencies.size).toBe(3);expect([...dependencies.values()].reduce((n,m)=>n+m.size,0)).toBe(6);
 const store=stores.createWorkerOwnedResultStore(view,revision);
 expect(pool.sourceDependencies.size).toBe(0);expect(pool.universe.sourceDependencies).toBe(pool.sourceDependencies);expect(pool.universe).not.toBe(universe);
 expect(dependencies).toEqual(original);expect(universe.sourceDependencies).toBe(dependencies);expect(pool.formulaCells).toBe(cells);expect(pool.members).toBe(members);expect(pool.universe.rows).toBe(universe.rows);
 expect(store.totals('totals',revision).values).toEqual({sum:246,twice:492});
 const defs=store.inspect('definitions',revision,{collection:'definitions',offset:0,limit:100});expect(defs.rows.find(row=>row.kind==='formula'&&row.id==='scaled')).toMatchObject({scope:'source',sourceFilterKind:'number',referenceIds:['lifted']});
 const first=store.presented('export',revision,'transfer',1,true)[Symbol.iterator]();expect(first.next().value?.rows[0].values.sum).toBe(64);expect(first.next().value?.rows[0].values.sum).toBe(182);
});
it('caller-owned construction preserves reusable source evidence in the caller snapshot',()=>{
 const view=sourceEvidenceView(),pool=view.analytical!.pool,universe=pool.universe,dependencies=structuredClone(pool.sourceDependencies);
 const store=stores.createResultStore(view,revision);expect(pool.sourceDependencies).toEqual(dependencies);expect(pool.universe).toBe(universe);expect(pool.sourceDependencies.size).toBe(3);
 expect(store.totals('t',revision).values).toEqual({sum:246,twice:492});
});
it('owned admission leaves guarded source evidence usable for a separate experimental borrower',async()=>{
 const {eligiblePool}=await import('../tableModel/facets'),{evaluateAggregateFormulas}=await import('../tableModel/formulaEvaluation');
 const view=sourceEvidenceView(),table=view.analytical!,universe=table.pool.universe,dependencies=universe.sourceDependencies,compiled=table.compiled,scope=table.totals.scope,original=structuredClone(dependencies);
 // This witness guards foreign immutable data; it does not promote borrowing.
 for(const method of ['set','delete','clear'])Object.defineProperty(dependencies,method,{value(){throw Error('Borrowed graph mutated');}});Object.freeze(universe);
 expect(()=>stores.createWorkerOwnedResultStore(view,revision)).not.toThrow();expect(dependencies).toEqual(original);expect(dependencies.size).toBe(3);
 const separatePool=eligiblePool(universe,{columns:compiled.columns}),result=evaluateAggregateFormulas(scope,separatePool,compiled);
 expect(result.measureCells.get('sum')).toEqual({ok:true,value:246});expect(result.cells.get('twice')).toEqual({ok:true,value:492});expect(result.measureMetadata.get('sum')?.sourceColumns.map(column=>column.id)).toEqual(['scaled','lifted','revenue']);
 expect(separatePool.sourceDependencies).toBe(dependencies);expect(table.pool.sourceDependencies.size).toBe(0);
});
