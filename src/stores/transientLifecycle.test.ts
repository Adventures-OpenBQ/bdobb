// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach,afterEach,expect,it } from 'vitest';
import { useDashboardStore } from './dashboardStore';
import { clearDrawerDashboard,dispatchDrawer,getDrawerState } from './pivotDrawerStore';
import { saveDashboard,deleteDashboard,makeDefaultDocks } from '../lib/dashboardsFile';
import { __reset,__failPath } from '../test/memfs';
import { __resetJsonStoreForTests } from '../lib/jsonStore';
import { card } from '../test/fixtures';
import type { Dashboard } from '../lib/types';
const a:Dashboard={id:'a',name:'A',tabs:[{id:'ta',name:'Main',cards:[card({id:'ca',widgetId:'local_table',backendId:'builtin',params:{}})]}]};
const b:Dashboard={id:'b',name:'B',tabs:[{id:'tb',name:'Main',cards:[]}]};
beforeEach(async()=>{__reset();__resetJsonStoreForTests();clearDrawerDashboard('a');clearDrawerDashboard('b');
 await saveDashboard(a);await saveDashboard(b);useDashboardStore.setState({dashboards:structuredClone([a,b]),activeId:'a',activeTabId:'ta',activeTabIds:{a:'ta',b:'tb'},viewer:false,pendingCardRemoval:null,dockEdit:null});});
afterEach(()=>{clearDrawerDashboard('a');clearDrawerDashboard('b');});
it('keeps saved drawer state on switches, then releases deleted dashboard state and tab selection',async()=>{
 dispatchDrawer('a','ca',{kind:'select',section:'pages'});const saved=getDrawerState('a','ca');
 useDashboardStore.getState().setActive('b');expect(getDrawerState('a','ca')).toBe(saved);
 await useDashboardStore.getState().removeDashboard('a');
 expect(getDrawerState('a','ca').open).toBe(false);expect(useDashboardStore.getState().activeTabIds).toEqual({b:'tb'});
});
it('preserves transient state when durable dashboard deletion fails',async()=>{
 dispatchDrawer('a','ca',{kind:'toggle'});const saved=getDrawerState('a','ca');__failPath('dashboards/a.json');
 await expect(useDashboardStore.getState().removeDashboard('a')).rejects.toThrow();
 expect(getDrawerState('a','ca')).toBe(saved);expect(useDashboardStore.getState().activeTabIds.a).toBe('ta');
});
it('preserves the undo owner until dismissal and restores its drawer on Undo',async()=>{
 dispatchDrawer('a','ca',{kind:'select',section:'formulas'});const saved=getDrawerState('a','ca');
 await useDashboardStore.getState().removeCard('ca');expect(getDrawerState('a','ca')).toBe(saved);
 await useDashboardStore.getState().undoCardRemoval();expect(getDrawerState('a','ca')).toBe(saved);
 await useDashboardStore.getState().removeCard('ca');await useDashboardStore.getState().dismissCardRemoval();
 expect(getDrawerState('a','ca').open).toBe(false);
});
it('prunes remote dashboard deletion and successful reload without writing viewer data',async()=>{
 dispatchDrawer('a','ca',{kind:'toggle'});await deleteDashboard('a');useDashboardStore.setState({viewer:true});
 await useDashboardStore.getState().syncDashboard('a');expect(getDrawerState('a','ca').open).toBe(false);
 expect(useDashboardStore.getState().activeTabIds).toEqual({b:'tb'});
});
it('prunes removed cards on a successful authoritative reload',async()=>{
 dispatchDrawer('a','ca',{kind:'toggle'});await saveDashboard({...a,tabs:[{...a.tabs[0],cards:[]}]});
 await useDashboardStore.getState().load();expect(getDrawerState('a','ca').open).toBe(false);
});

it('retains a locked-widget editor snapshot until Cancel or Commit resolves its ownership',async()=>{
 const docks=makeDefaultDocks();docks.tabs[0].cards=[card({id:'dc',widgetId:'local_table',backendId:'builtin',params:{}})];
 useDashboardStore.setState({docks});dispatchDrawer(docks.id,'dc',{kind:'select',section:'pages'});const saved=getDrawerState(docks.id,'dc');
 useDashboardStore.getState().beginDockEdit('top');await useDashboardStore.getState().removeCard('dc');
 expect(getDrawerState(docks.id,'dc')).toBe(saved);
 await useDashboardStore.getState().cancelDockEdit();expect(getDrawerState(docks.id,'dc')).toBe(saved);
 useDashboardStore.getState().beginDockEdit('top');await useDashboardStore.getState().removeCard('dc');await useDashboardStore.getState().commitDockEdit();
 expect(getDrawerState(docks.id,'dc').open).toBe(false);clearDrawerDashboard(docks.id);
});
