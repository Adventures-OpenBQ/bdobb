// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {calculateTable} from './calculate';
import type {TableModelV1} from './types';
import type {WidgetDataset} from '../widgetData/types';
function fixture(){
 const source:WidgetDataset={columns:[{id:'region',label:'Region'},{id:'period',label:'Period'},{id:'x',label:'X'}],rows:[{id:'a',values:{region:'A',period:'P1',x:10}},{id:'b',values:{region:'A',period:'P2',x:20}},{id:'c',values:{region:'B',period:'P1',x:100}}],resultRevision:1,outputRevision:1,provenance:{sourceWidgetId:'reuse-test'},freshness:{availability:'available',stale:false},completeness:{kind:'complete',warnings:[]}};
 const model:TableModelV1={schemaVersion:1,enabled:true,params:{promotePage:false,filters:[]},categories:[{id:'r',name:'Region',sourceFieldId:'region',transform:'native'},{id:'p',name:'Period',sourceFieldId:'period',transform:'native'}],measures:[{id:'sum',sourceFieldId:'x',aggregation:'sum'}],formulas:[{id:'double',name:'Double',scope:'aggregate',expression:'',ast:{kind:'binary',operator:'*',left:{kind:'reference',target:'measure',id:'sum'},right:{kind:'literal',value:2}}}],layout:{rows:['r'],columns:[],values:['sum','double']},checklists:[],resultFilters:[],subtotals:{grandTotal:true,groups:true}};
 return {source,model,table:{},search:''};
}
it('reuses the same private unsplit total cells rather than evaluating an identical scope twice',()=>{
 const result=calculateTable(fixture());
 expect(result.totals.measures.cells.get('sum')).toEqual({ok:true,value:130});expect(result.totals.formulas.cells.get('double')).toEqual({ok:true,value:260});
 expect(result.totalCells.get('sum')).toBe(result.totals.measures.cells.get('sum'));expect(result.totalCells.get('double')).toBe(result.totals.formulas.cells.get('double'));
});
it('uses post-qualification page inputs and recomputes fresh values and cells on the next call',()=>{
 const f=fixture();f.model.layout.page={categoryId:'p',memberKeys:['["string","P1"]']};f.model.resultFilters=[{id:'keep',categoryId:'r',target:{kind:'measure',id:'sum'},predicate:'gt',value:50}];
 const first=calculateTable(f);expect([...first.recordIds]).toEqual(['c']);expect(first.totalCells.get('sum')).toEqual({ok:true,value:100});expect(first.totalCells.get('sum')).toBe(first.totals.measures.cells.get('sum'));
 f.source.rows[2].values.x=200;const second=calculateTable(f);expect(second.totalCells.get('sum')).toEqual({ok:true,value:200});expect(second.totalCells.get('sum')).not.toBe(first.totalCells.get('sum'));expect(first.totalCells.get('sum')).toEqual({ok:true,value:100});
});
it('keeps split totals scoped instead of substituting the all-row grand total',()=>{
 const f=fixture();f.model.layout.columns=['p'];const result=calculateTable(f);
 expect(result.totals.measures.cells.get('sum')).toEqual({ok:true,value:130});
 const columns=result.columns.filter(c=>c.measureId==='sum');expect(columns).toHaveLength(2);
 expect(columns.map(c=>result.totalCells.get(c.id))).toEqual([{ok:true,value:110},{ok:true,value:20}]);
 for(const column of columns)expect(result.totalCells.get(column.id)).not.toBe(result.totals.measures.cells.get('sum'));
});
it('retains blocked formula diagnostics and source identities in the reused cell',()=>{
 const f=fixture();f.model.formulas=[{id:'bad',name:'Bad',scope:'aggregate',expression:'',ast:{kind:'reference',target:'measure',id:'missing'}}];f.model.layout.values=['sum','bad'];const result=calculateTable(f);
 const cell=result.totalCells.get('bad');expect(cell).toMatchObject({ok:false,error:{definitionId:'bad',recordIds:['a','b','c'],dependencyIds:['missing']}});expect(cell).toBe(result.totals.formulas.cells.get('bad'));expect(result.complete).toBe(false);
});
it('keeps disabled and valid empty inputs empty without retaining a previous total',()=>{
 const f=fixture();calculateTable(f);f.model.enabled=false;const off=calculateTable(f);expect(off.totals.empty).toBe(true);expect(off.totalCells.size).toBe(0);
 f.model.enabled=true;f.source.rows=[];const empty=calculateTable(f);expect(empty.totals.empty).toBe(true);expect(empty.recordIds.size).toBe(0);expect(empty.rows).toEqual([]);
});

it('preserves disjoint counterpart contexts after page selection and result qualification',()=>{
 const f=fixture();f.source.columns.push({id:'scenario',label:'Scenario'},{id:'date',label:'Date'});
 f.source.rows=[['a','A','P1','Actual',100],['b','B','P2','Actual',10],['ab','A','P1','Budget',70],['bb','B','P2','Budget',999],['crossA','A','P2','Budget',400],['crossB','B','P1','Budget',500]].map(([id,region,period,scenario,x])=>({id:String(id),values:{region,period,scenario,x,date:period==='P1'?'2025-01-01':'2025-04-01'}}));
 f.model.categories.push({id:'s',name:'Scenario',sourceFieldId:'scenario',transform:'native'});f.model.layout={rows:['p','r'],columns:[],values:['sum','budget'],page:{categoryId:'s',memberKeys:['["string","Actual"]']}};
 f.model.formulas=[{id:'budget',name:'Budget',scope:'aggregate',expression:'',ast:{kind:'member',value:{kind:'reference',target:'measure',id:'sum'},selectors:[{categoryId:'s',memberKey:'["string","Budget"]'}]}}];
 f.model.resultFilters=[{id:'keep',categoryId:'r',target:{kind:'measure',id:'sum'},predicate:'gt',value:50}];
 const result=calculateTable({...f,context:{temporalContext:{dateFieldId:'date',companyFieldId:'region'}}});
 expect([...result.recordIds]).toEqual(['a']);expect(result.totalCells.get('sum')).toEqual({ok:true,value:100});expect(result.totalCells.get('budget')).toEqual({ok:true,value:70});expect(result.totalCells.get('budget')).toBe(result.totals.formulas.cells.get('budget'));
});
it('retains non-execution totals when the authored grand-total flag is off',()=>{
 const f=fixture();f.model.subtotals.grandTotal=false;const result=calculateTable(f);
 expect(result.totalCells.get('sum')).toEqual({ok:true,value:130});expect(result.totalCells.get('sum')).toBe(result.totals.measures.cells.get('sum'));
});
it('keeps chronological first and last totals independent of display sorting',()=>{
 const f=fixture();f.source.columns.push({id:'date',label:'Date'});['2025-03-01','2025-01-01','2025-02-01'].forEach((date,i)=>{f.source.rows[i].values.date=date;});
 f.model.categories[1]={id:'p',name:'Year',sourceFieldId:'date',transform:'Y'};f.model.measures=[{id:'first',sourceFieldId:'x',aggregation:'first'},{id:'last',sourceFieldId:'x',aggregation:'last'}];f.model.formulas=[];f.model.layout.values=['first','last'];
 const result=calculateTable({...f,table:{sorting:[{id:'last',desc:true}]}});
 expect(result.totalCells.get('first')).toEqual({ok:true,value:20});expect(result.totalCells.get('last')).toEqual({ok:true,value:10});expect(result.totalCells.get('last')).toBe(result.totals.measures.cells.get('last'));
});
