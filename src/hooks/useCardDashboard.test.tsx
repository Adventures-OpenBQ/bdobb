// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useCardDashboard, useCardSharingPolicy } from './useCardDashboard';
import { useDashboardStore } from '../stores/dashboardStore';
import { useWidgetRegistryStore } from '../stores/widgetRegistryStore';
import { makeDefaultDocks, DOCKS_ID } from '../lib/dashboardsFile';
import { card, widget } from '../test/fixtures';
const consumer=card({id:'c',widgetId:'w1',linkedSource:{kind:'widget',sourceWidgetId:'source'}});
const source=card({id:'source',widgetId:'public',backendId:'b2'});
beforeEach(()=>{
 useWidgetRegistryStore.setState({widgets:[widget({id:'w1'}),widget({id:'public',backendId:'b2'})]});
 useDashboardStore.setState({dashboards:[{id:'d1',name:'D',exchange:'NYSE',tabs:[{id:'t1',name:'T',cards:[consumer,source]}]}],docks:makeDefaultDocks(),activeId:'d1'});
});
it('retains render context across sibling edits while preserving groups, presets and exchange updates',()=>{
 const {result}=renderHook(()=>useCardDashboard('c','d1'));const initial=result.current;
 act(()=>useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,name:'Renamed',tabs:d.tabs.map(t=>({...t,cards:t.cards.map(c=>c.id==='source'?{...c,title:'Sibling'}:c)}))}))})));
 expect(result.current).toBe(initial);
 act(()=>useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,groups:[{id:'g',name:'G',paramName:'symbol',groupType:'symbol',value:'MSFT'}],groupsDisabled:true,presets:[{name:'Recent',expr:'T-1d'}],exchange:'LSE'}))})));
 expect(result.current).toMatchObject({id:'d1',exchange:'LSE',groupsDisabled:true,presets:[{name:'Recent',expr:'T-1d'}]});
 expect(result.current!.groups![0].value).toBe('MSFT');
});
it('preserves explicit and docks ownership rather than borrowing the active dashboard',()=>{
 const implicit=renderHook(()=>useCardDashboard('c'));
 const explicit=renderHook(()=>useCardDashboard('c','d1'));
 const docks=renderHook(()=>useCardDashboard('locked',DOCKS_ID));
 act(()=>useDashboardStore.setState(s=>({dashboards:[...s.dashboards,{id:'d2',name:'Other',exchange:'LSE',tabs:[{id:'t2',name:'T',cards:[]}]}],activeId:'d2'})));
 expect(implicit.result.current!.id).toBe('d1');expect(explicit.result.current!.id).toBe('d1');expect(docks.result.current!.id).toBe(DOCKS_ID);
});
it('live ancestry and registry changes update sharing policy without a broad dashboard snapshot',()=>{
 const {result}=renderHook(()=>useCardSharingPolicy(consumer,'d1'));expect(result.current).toBe(false);
 act(()=>useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,tabs:d.tabs.map(t=>({...t,cards:t.cards.map(c=>c.id==='source'?{...c,widgetId:'missing'}:c)}))}))})));
 expect(result.current).toBe(true); // Unknown ancestors remain private.
 act(()=>useWidgetRegistryStore.setState(s=>({widgets:[...s.widgets,widget({id:'missing',backendId:'b2',type:'table'})]})));
 expect(result.current).toBe(false);
 act(()=>useWidgetRegistryStore.setState(s=>({widgets:s.widgets.map(w=>w.backendId==='b2'&&w.id==='missing'?{...w,type:'keys'}:w)})));
 expect(result.current).toBe(true);
 act(()=>useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,tabs:d.tabs.map(t=>({...t,cards:t.cards.map(c=>c.id==='source'?{...c,backendId:'b1',widgetId:'w1'}:c)}))}))})));
 expect(result.current).toBe(false);
});
