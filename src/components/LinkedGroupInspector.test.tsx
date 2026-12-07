// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {LinkedGroupInspector} from './LinkedGroupInspector';
import {tableExecutionStore,type ViewState} from '../stores/tableExecutionStore';
import {useDashboardStore} from '../stores/dashboardStore';
import {categoryRecipe} from '../lib/tableModel/categories';
import * as modelValidation from '../lib/tableModel/validation';
import * as runtimeParameters from '../lib/tableExecution/runtimeParams';
import type {InspectionRequest,InspectionResult,LocalWorkerExecutor,Revision} from '../lib/tableExecution/types';
const raw={schemaVersion:1,enabled:false,params:{promotePage:false,filters:[{id:'p',categoryId:'cat',label:'Region',multiSelect:true}]},categories:[{id:'cat',name:'Region',sourceFieldId:'region',transform:'native'}],measures:[],formulas:[],layout:{rows:[],columns:[],values:[]},checklists:[],resultFilters:[],subtotals:{grandTotal:false,groups:false}};
afterEach(()=>{vi.restoreAllMocks();act(()=>useDashboardStore.setState({dashboards:[],viewer:false}));});
it.each(['pivot:filter:cat','pivot:page'])('a masked %s baseline replacement aborts held proof and only latest evidence can show completeness',async(paramKey)=>{const analytical=paramKey==='pivot:page'?{...raw,enabled:true,params:{...raw.params,promotePage:true},layout:{...raw.layout,page:{categoryId:'cat',memberKeys:['["string","A"]']}}}:raw;const dashboard=(value:string)=>({id:'d',name:'D',groups:[{id:'g',name:'Shared',paramName:'region',groupType:'region',value}],tabs:[{id:'t',name:'T',cards:[{id:'w',widgetId:'local_table',backendId:'builtin',params:{},layout:{x:0,y:0,w:1,h:1},bindings:[{paramName:paramKey,groupId:'g'}]}]}]});useDashboardStore.setState({dashboards:[dashboard('A')],viewer:true});const revision={widgetId:'w',input:1,model:1,output:1};const view:ViewState={status:'ready',requested:revision,active:revision,definition:{table:{},search:'',analytical},selection:{kind:'none'},stale:false};vi.spyOn(tableExecutionStore,'readView').mockReturnValue(view);let candidates=[{key:paramKey,entry:{source:'group' as const,groupId:'g',transportValue:'A'}}];vi.spyOn(tableExecutionStore,'readGroupCandidates').mockImplementation(()=>candidates);const runtime={[paramKey]:{source:'viewer' as const,memberKeys:null}};vi.spyOn(tableExecutionStore,'readRuntimeParams').mockReturnValue(runtime);const held:{request:InspectionRequest;signal:AbortSignal;resolve:(page:InspectionResult)=>void}[]=[];vi.spyOn(tableExecutionStore,'readExecutor').mockReturnValue({inspect:(_revision:unknown,request:InspectionRequest,signal:AbortSignal)=>new Promise<InspectionResult>(resolve=>held.push({request,signal,resolve}))} as unknown as LocalWorkerExecutor);render(<LinkedGroupInspector dashboardId="d" widgetId="w" paramKey={paramKey}/>);await waitFor(()=>expect(held).toHaveLength(1));expect(screen.getByText(/Viewer session value overrides/)).toBeVisible();act(()=>{candidates=[{key:paramKey,entry:{source:'group',groupId:'g',transportValue:'B'}}];useDashboardStore.setState({dashboards:[dashboard('B')]});});await waitFor(()=>expect(held).toHaveLength(2));expect(held[0].signal.aborted).toBe(true);const page=(i:number):InspectionResult=>({...held[i].request,kind:'inspect',requestId:'i',revision,completeness:{kind:'complete',warnings:[]},diagnostics:[],rows:[{kind:'groupMember',key:'["string","'+(i?'B':'A')+'"]',label:i?'B':'A',transport:i?'B':'A',labelTruncated:false,observedCount:1,eligibleCount:1,matched:true}],total:1,truncated:false,domain:{classificationComplete:true,categoryErrorCount:0,omittedCount:0,scanned:1,status:'resolved',inputCount:1,matchedKeyCount:1,unmatched:[],unmatchedCount:0}});await act(async()=>held[0].resolve(page(0)));expect(screen.queryByText(/Complete acquired domain/)).toBeNull();await act(async()=>held[1].resolve(page(1)));expect(screen.getByText(/Complete acquired domain/)).toBeVisible();expect(screen.getByText('B',{exact:true})).toBeVisible();expect(screen.queryByText('A',{exact:true})).toBeNull();expect(held[1].request.categoryRecipe).toBe(categoryRecipe(raw.categories[0] as import('../lib/tableModel/types').CategoryDef));});

it('Previous revisits the actual byte-bounded page rather than subtracting requested limit',async()=>{useDashboardStore.setState({dashboards:[{id:'d',name:'D',groups:[{id:'g',name:'Shared',paramName:'region',groupType:'region',value:'A'}],tabs:[{id:'t',name:'T',cards:[{id:'w',widgetId:'local_table',backendId:'builtin',params:{},layout:{x:0,y:0,w:1,h:1},bindings:[{paramName:'pivot:filter:cat',groupId:'g'}]}]}]}]});const revision={widgetId:'w',input:1,model:1,output:1};vi.spyOn(tableExecutionStore,'readView').mockReturnValue({status:'ready',requested:revision,active:revision,definition:{table:{},search:'',analytical:raw},selection:{kind:'none'},stale:false});vi.spyOn(tableExecutionStore,'readGroupCandidates').mockReturnValue([{key:'pivot:filter:cat',entry:{source:'group',groupId:'g',transportValue:'A'}}]);vi.spyOn(tableExecutionStore,'readRuntimeParams').mockReturnValue({});const offsets:number[]=[];vi.spyOn(tableExecutionStore,'readExecutor').mockReturnValue({inspect:async(_revision:unknown,request:InspectionRequest)=>{offsets.push(request.offset);return {...request,kind:'inspect',requestId:'i',revision,completeness:{kind:'complete',warnings:[]},diagnostics:[],rows:[],total:50,truncated:true,nextOffset:request.offset+10,domain:{classificationComplete:true,categoryErrorCount:0,omittedCount:0,scanned:10,status:'resolved',inputCount:1,matchedKeyCount:0,unmatched:[],unmatchedCount:0}};}} as unknown as LocalWorkerExecutor);render(<LinkedGroupInspector dashboardId="d" widgetId="w" paramKey="pivot:filter:cat"/>);await screen.findByText(/Scanned 10 of 50/);fireEvent.click(screen.getByRole('button',{name:'Next group page'}));await screen.findByText(/Scanned 20 of 50/);fireEvent.click(screen.getByRole('button',{name:'Next group page'}));await screen.findByText(/Scanned 30 of 50/);fireEvent.click(screen.getByRole('button',{name:'Previous group page'}));await waitFor(()=>expect(offsets.at(-1)).toBe(10));});


type HeldDomain = { revision: Revision; request: InspectionRequest; signal: AbortSignal; resolve: (page: InspectionResult) => void };
function demandFixture(analytical: unknown = raw) {
 const dashboard = (value: string) => ({ id: 'd', name: 'D', groups: [{ id: 'g', name: 'Shared', paramName: 'region', groupType: 'region', value }], tabs: [{ id: 't', name: 'T', cards: [{ id: 'w', widgetId: 'local_table', backendId: 'builtin', params: {}, layout: { x: 0, y: 0, w: 1, h: 1 }, bindings: [{ paramName: 'pivot:filter:cat', groupId: 'g' }] }] }] });
 useDashboardStore.setState({ dashboards: [dashboard('A')], viewer: true });
 const revision = { widgetId: 'w', input: 1, model: 1, output: 1 };
 let view: ViewState = { status: 'ready', requested: revision, active: revision, definition: { table: {}, search: '', analytical }, selection: { kind: 'none' }, stale: false };
 let candidates = [{ key: 'pivot:filter:cat', entry: { source: 'group' as const, groupId: 'g', transportValue: 'A' } }];
 vi.spyOn(tableExecutionStore, 'readView').mockImplementation(() => view);
 vi.spyOn(tableExecutionStore, 'readGroupCandidates').mockImplementation(() => candidates);
 vi.spyOn(tableExecutionStore, 'readRuntimeParams').mockReturnValue({});
 const held: HeldDomain[] = [];
 vi.spyOn(tableExecutionStore, 'readExecutor').mockReturnValue({ inspect: (revision: Revision, request: InspectionRequest, signal: AbortSignal) => new Promise<InspectionResult>(resolve => held.push({ revision, request, signal, resolve })) } as unknown as LocalWorkerExecutor);
 return { held, replaceDefinition: (analytical: unknown) => { const next = { ...view.active!, model: view.active!.model + 1, output: view.active!.output + 1 }; view = { ...view, definition: { ...view.definition, analytical }, active: next, requested: next }; }, change: (value: string, advance = true) => { if(advance){const next = { ...revision, input: 2, model: 2, output: 2 }; view = { ...view, active: next, requested: next };} candidates = [{ key: 'pivot:filter:cat', entry: { source: 'group', groupId: 'g', transportValue: value } }]; useDashboardStore.setState({ dashboards: [dashboard(value)] }); } };
}
function domainPage(read: HeldDomain, value: string): InspectionResult {
 return { ...read.request, kind: 'inspect', requestId: 'held', revision: read.revision, completeness: { kind: 'complete', warnings: [] }, diagnostics: [], rows: [{ kind: 'groupMember', key: JSON.stringify(['string', value]), label: value, transport: value, labelTruncated: false, observedCount: 1, eligibleCount: 1, matched: true }], total: 1, truncated: false, domain: { classificationComplete: true, categoryErrorCount: 0, omittedCount: 0, scanned: 1, status: 'resolved', inputCount: 1, matchedKeyCount: 1, unmatched: [], unmatchedCount: 0 } };
}
it('does not acquire a group domain for an initially inactive inspector', async () => {
 const { held } = demandFixture(); const props = { dashboardId: 'd', widgetId: 'w', paramKey: 'pivot:filter:cat', active: false };
 render(<LinkedGroupInspector {...props} />);
 await act(async () => { await Promise.resolve(); });
 expect(held).toHaveLength(0);
});
it.each([false,true])('inactive inspection aborts held reads and reopens on the latest baseline (new revision: %s)', async advance => {
 const fixture = demandFixture(), props = { dashboardId: 'd', widgetId: 'w', paramKey: 'pivot:filter:cat', active: true };
 const { rerender } = render(<LinkedGroupInspector {...props} />);
 await waitFor(() => expect(fixture.held).toHaveLength(1));
 rerender(<LinkedGroupInspector {...props} active={false} />);
 expect(fixture.held[0].signal.aborted).toBe(true);
 act(() => fixture.change('B', advance));
 await act(async () => fixture.held[0].resolve(domainPage(fixture.held[0], 'A')));
 expect(fixture.held).toHaveLength(1);
 expect(screen.queryByText(/Complete acquired domain/)).toBeNull();
 rerender(<LinkedGroupInspector {...props} active />);
 await waitFor(() => expect(fixture.held).toHaveLength(2));
 expect(fixture.held[1].revision.input).toBe(advance?2:1);
 expect(fixture.held[1].request.groupEvidence?.transportValue).toBe('B');
 await act(async () => fixture.held[1].resolve(domainPage(fixture.held[1], 'B')));
 expect(screen.getByText('B', { exact: true })).toBeVisible();
 expect(screen.queryByText('A', { exact: true })).toBeNull();
});
it('keeps the current group page and Previous history across inactive visibility', async () => {
 const { held } = demandFixture(), props = { dashboardId: 'd', widgetId: 'w', paramKey: 'pivot:filter:cat', active: true };
 const { rerender } = render(<LinkedGroupInspector {...props} />);
 const page = (read: HeldDomain) => ({ ...domainPage(read, 'A'), total: 50, truncated: true, nextOffset: read.request.offset + 10, domain: { ...domainPage(read, 'A').domain!, scanned: 10 } });
 await waitFor(() => expect(held).toHaveLength(1)); await act(async () => held[0].resolve(page(held[0])));
 fireEvent.click(screen.getByRole('button', { name: 'Next group page' }));
 await waitFor(() => expect(held).toHaveLength(2)); await act(async () => held[1].resolve(page(held[1])));
 rerender(<LinkedGroupInspector {...props} active={false} />);
 rerender(<LinkedGroupInspector {...props} active />);
 await waitFor(() => expect(held).toHaveLength(3)); expect(held[2].request.offset).toBe(10);
 await act(async () => held[2].resolve(page(held[2])));
 fireEvent.click(screen.getByRole('button', { name: 'Previous group page' }));
 await waitFor(() => expect(held).toHaveLength(4)); expect(held[3].request.offset).toBe(0);
});

it('reuses category derivation across metadata, baseline and visibility updates', async () => {
 const fixture = demandFixture(), props = { dashboardId: 'd', widgetId: 'w', paramKey: 'pivot:filter:cat', active: true };
 const validation = vi.spyOn(modelValidation, 'validateTableModel'), keys = vi.spyOn(runtimeParameters, 'activeRuntimeKeys');
 const { rerender } = render(<LinkedGroupInspector {...props} />);
 await waitFor(() => expect(fixture.held).toHaveLength(1));
 await act(async () => fixture.held[0].resolve(domainPage(fixture.held[0], 'A')));
 expect(screen.getByText(/Complete acquired domain/)).toBeVisible();
 act(() => fixture.change('B', false));
 await waitFor(() => expect(fixture.held).toHaveLength(2));
 expect(fixture.held[1].request.groupEvidence?.transportValue).toBe('B');
 rerender(<LinkedGroupInspector {...props} active={false} />);
 rerender(<LinkedGroupInspector {...props} />);
 await waitFor(() => expect(fixture.held).toHaveLength(3));
 await act(async () => fixture.held[2].resolve(domainPage(fixture.held[2], 'B')));
 expect(screen.getByText('B', { exact: true })).toBeVisible();
 expect(validation).toHaveBeenCalledTimes(1);
 expect(keys).toHaveBeenCalledTimes(1);
});
it('derives runtime keys once when the bound category follows many other categories', async () => {
 const fixture = demandFixture({ ...raw, categories: [...Array.from({ length: 31 }, (_, i) => ({ ...raw.categories[0], id: 'unused'+i, name: 'Unused '+i })), ...raw.categories] });
 const keys = vi.spyOn(runtimeParameters, 'activeRuntimeKeys');
 render(<LinkedGroupInspector dashboardId="d" widgetId="w" paramKey="pivot:filter:cat" />);
 await waitFor(() => expect(fixture.held).toHaveLength(1));
 expect(screen.getByText(/Region · region/)).toBeVisible();
 expect(keys).toHaveBeenCalledTimes(1);
});
it('replacement definitions refresh category evidence and refuse a demoted filter', async () => {
 const fixture = demandFixture(), props = { dashboardId: 'd', widgetId: 'w', paramKey: 'pivot:filter:cat' };
 const { rerender } = render(<LinkedGroupInspector {...props} />);
 await waitFor(() => expect(fixture.held).toHaveLength(1));
 const replacement = { ...raw, categories: [{ ...raw.categories[0], name: 'Team', sourceFieldId: 'team' }] };
 fixture.replaceDefinition(replacement); rerender(<LinkedGroupInspector {...props} />);
 await waitFor(() => expect(fixture.held).toHaveLength(2));
 expect(fixture.held[0].signal.aborted).toBe(true);
 expect(fixture.held[1].request.categoryRecipe).toBe(categoryRecipe(replacement.categories[0] as import('../lib/tableModel/types').CategoryDef));
 expect(screen.getByText(/Team · team/)).toBeVisible();
 await act(async () => fixture.held[0].resolve(domainPage(fixture.held[0], 'A')));
 expect(screen.queryByText(/Complete acquired domain/)).toBeNull();
 fixture.replaceDefinition({ ...replacement, params: { ...replacement.params, filters: [] } }); rerender(<LinkedGroupInspector {...props} />);
 expect(screen.getByText(/Page or filter is not active/)).toBeVisible();
 expect(fixture.held[1].signal.aborted).toBe(true);
 expect(fixture.held).toHaveLength(2);
 fixture.replaceDefinition({ schemaVersion: 999 }); rerender(<LinkedGroupInspector {...props} />);
 expect(screen.getByText(/Page or filter is not active/)).toBeVisible();
 expect(fixture.held).toHaveLength(2);
});
