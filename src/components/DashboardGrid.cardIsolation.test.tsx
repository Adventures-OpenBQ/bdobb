// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
vi.mock('react-grid-layout',()=>({default:({children}:{children:ReactNode})=><div>{children}</div>,WidthProvider:(c:unknown)=>c}));
vi.mock('./TableExecutionRuntime',()=>({TableExecutionRuntime:()=>null}));
vi.mock('./TabBar',()=>({TabBar:()=>null}));
vi.mock('./WidgetCard',()=>({WidgetCard:vi.fn(({card,onRemove}:{card:{id:string};onRemove:()=>void})=><button aria-label={'remove '+card.id} onClick={onRemove}>{card.id}</button>)}));
import { DashboardGrid } from './DashboardGrid';
import { WidgetCard } from './WidgetCard';
import { useDashboardStore } from '../stores/dashboardStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useWidgetRegistryStore } from '../stores/widgetRegistryStore';
import { DEFAULT_SETTINGS } from '../lib/settingsFile';
import { card,widget } from '../test/fixtures';
const remove=vi.fn(async()=>{}),openLibrary=()=>{};
beforeEach(()=>{
 vi.mocked(WidgetCard).mockClear();remove.mockClear();
 useSettingsStore.setState({settings:{...DEFAULT_SETTINGS}});
 useWidgetRegistryStore.setState({widgets:[widget({id:'w1'})]});
 useDashboardStore.setState({dashboards:[{id:'d1',name:'D',tabs:[{id:'t1',name:'T',cards:[card({id:'c1',widgetId:'w1'}),card({id:'c2',widgetId:'w1'})]}]}],activeId:'d1',activeTabId:'t1',activeTabIds:{d1:'t1'},maximizedCardId:null,removeCard:remove});
});
it('only passes a sibling edit to the changed card, retaining the correct remove action',()=>{
 render(<DashboardGrid onOpenLibrary={openLibrary}/>);vi.mocked(WidgetCard).mockClear();
 act(()=>useDashboardStore.setState(s=>({dashboards:s.dashboards.map(d=>({...d,tabs:d.tabs.map(t=>({...t,cards:t.cards.map(c=>c.id==='c2'?{...c,title:'Renamed'}:c)}))}))})));
 expect(vi.mocked(WidgetCard).mock.calls.map(([props])=>props.card.id)).toEqual(['c2']);
 fireEvent.click(screen.getByRole('button',{name:'remove c2'}));expect(remove).toHaveBeenCalledWith('c2');
});
it('viewer changes still reach both cards',()=>{
 const {rerender}=render(<DashboardGrid onOpenLibrary={openLibrary}/>);vi.mocked(WidgetCard).mockClear();
 rerender(<DashboardGrid onOpenLibrary={openLibrary} viewer/>);
 expect(vi.mocked(WidgetCard).mock.calls.map(([props])=>[props.card.id,props.viewer])).toEqual([['c1',true],['c2',true]]);
});
