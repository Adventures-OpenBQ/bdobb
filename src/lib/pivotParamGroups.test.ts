// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {afterEach,expect,it,vi} from 'vitest';
import {resolvePivotParams} from './pivotParamGroups';
import {pivotOffModel} from './tableExecution/testContract';
import * as runtime from './tableExecution/runtimeParams';
afterEach(()=>vi.restoreAllMocks());
function groupFixture(){
 const model=structuredClone(pivotOffModel),cat=model.categories[0];
 model.params.filters=[{id:'p',categoryId:cat.id,label:'Filter',multiSelect:false}];
 const group={id:'g',name:'G',paramName:'symbol',groupType:cat.sourceFieldId,value:'A'};
 return {model,group,binding:{groupId:group.id,paramName:'pivot:filter:'+cat.id}};
}
it.each([
 {name:'absent',bindings:undefined},
 {name:'empty',bindings:[]},
 {name:'ordinary',bindings:[{groupId:'g',paramName:'symbol'}]},
])('does not derive runtime keys for $name pivot bindings',({bindings})=>{
 const {model,group}=groupFixture(),derive=vi.spyOn(runtime,'activeRuntimeKeys');
 expect(resolvePivotParams(model,bindings,[group])).toEqual({candidates:[],diagnostics:[]});
 expect(derive).not.toHaveBeenCalled();
 expect(resolvePivotParams(undefined,bindings,undefined)).toEqual({candidates:[],diagnostics:[]});
 expect(derive).not.toHaveBeenCalled();
});
it('derives once for multiple pivot bindings and uses the current model on the next call',()=>{
 const {model,group,binding}=groupFixture(),derive=vi.spyOn(runtime,'activeRuntimeKeys');
 const second={...group,id:'g2',value:'B'};
 const resolved=resolvePivotParams(model,[{groupId:'g',paramName:'symbol'},binding,{...binding,groupId:second.id}],[group,second]);
 expect(resolved).toEqual({candidates:[{key:binding.paramName,entry:{source:'group',groupId:'g2',transportValue:'B'}}],diagnostics:[]});
 expect(derive).toHaveBeenCalledTimes(1);
 derive.mockClear();
 const demoted={...model,params:{...model.params,filters:[]}};
 expect(resolvePivotParams(demoted,[binding],[group])).toEqual({candidates:[],diagnostics:[{key:binding.paramName,message:'Filter is not promoted or unavailable'}]});
 expect(derive).toHaveBeenCalledTimes(1);
});
it('preserves disabled-group diagnostic ordering for filters and dormant Page bindings',()=>{
 const {model,binding,group}=groupFixture(),derive=vi.spyOn(runtime,'activeRuntimeKeys');
 const groups=[group],findGroup=vi.spyOn(groups,'find'),findCategory=vi.spyOn(model.categories,'find');
 const bindings=[{groupId:'g',paramName:'symbol'},binding,{...binding,paramName:'pivot:page'}];
 for(const current of [model,undefined])expect(resolvePivotParams(current,bindings,groups,true)).toEqual({candidates:[],diagnostics:[
  {key:binding.paramName,message:'Grouping is disabled'},
  {key:'pivot:page',message:'Grouping is disabled'},
 ]});
 expect(derive).not.toHaveBeenCalled();expect(findCategory).not.toHaveBeenCalled();expect(findGroup).not.toHaveBeenCalled();
});
it('bounds disabled diagnostics and resolves fresh groups when re-enabled',()=>{
 const {model,binding,group}=groupFixture(),derive=vi.spyOn(runtime,'activeRuntimeKeys');
 const bindings=Array.from({length:100},(_,i)=>({...binding,paramName:'pivot:'+String(i)+'x'.repeat(200)}));
 const disabled=resolvePivotParams(model,bindings,[group],true);
 expect(disabled.candidates).toEqual([]);expect(disabled.diagnostics).toHaveLength(64);
 expect(disabled.diagnostics.every(d=>d.key.length===128&&d.message==='Grouping is disabled')).toBe(true);
 expect(derive).not.toHaveBeenCalled();
 expect(resolvePivotParams(model,[binding],[{...group,value:'B'}],false)).toEqual({candidates:[{key:binding.paramName,entry:{source:'group',groupId:'g',transportValue:'B'}}],diagnostics:[]});
 expect(derive).toHaveBeenCalledTimes(1);
});
it('requires active compatible filter binding and refuses absent dormant Page',()=>{
 const model=structuredClone(pivotOffModel);const cat=model.categories[0];model.params.filters=[{id:'p',categoryId:cat.id,label:'Filter',multiSelect:false}];const group={id:'g',name:'G',paramName:'symbol',groupType:cat.sourceFieldId,value:'ACME, Inc'};const binding={groupId:'g',paramName:'pivot:filter:'+cat.id};
 expect(resolvePivotParams(model,[binding],[group],false).candidates).toEqual([{key:binding.paramName,entry:{source:'group',groupId:'g',transportValue:'ACME, Inc'}}]);
 expect(resolvePivotParams(model,[binding],[group],true).candidates).toEqual([]);expect(resolvePivotParams(model,[binding],[{...group,groupType:'wrong'}],false).candidates).toEqual([]);
 expect(resolvePivotParams(model,[{...binding,paramName:'pivot:page'}],[group],false).diagnostics[0].message).toMatch(/Page is not active/);
});
it('persisted invalid entries and aggregate group envelope refuse with bounded diagnostics, not protocol relaxation',()=>{
 const model=structuredClone(pivotOffModel);const cat=model.categories[0];model.params.filters=[{id:'p',categoryId:cat.id,label:'Filter',multiSelect:false}];const key='pivot:filter:'+cat.id;const group={id:'g'.repeat(257),name:'G',paramName:'symbol',groupType:cat.sourceFieldId,value:'A'};
 const refused=resolvePivotParams(model,[{groupId:group.id,paramName:key}],[group],false);expect(refused.candidates).toEqual([]);expect(refused.diagnostics).toHaveLength(1);expect(refused.diagnostics[0].message.length).toBeLessThan(128);
 const unknown=resolvePivotParams(model,Array.from({length:100},()=>({groupId:'g',paramName:'pivot:'+ 'x'.repeat(20000)})),[],false);expect(unknown.diagnostics).toHaveLength(64);expect(unknown.diagnostics.every(d=>d.key.length<=128&&d.message.length<128)).toBe(true);
});
