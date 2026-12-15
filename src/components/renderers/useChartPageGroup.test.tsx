// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, act, renderHook, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { card } from '../../test/fixtures';
import { __reset } from '../../test/memfs';
import { useDashboardStore as store } from '../../stores/dashboardStore';
import { useChartPageGroup } from './useChartPageGroup';

const chart = card({id:'chart', widgetId:'linked_chart', params:{memo:'keep'}});
const years = [2024, 2025].map(value => ({value, key:'n'+value, label:String(value)}));
const current = () => store.getState().dashboards[0];
const shared = () => current().groups?.[0].value;
const initial = store.getState();
function useGroup(viewer=false, enabled=true, members: {value:unknown; key:string; label:string}[]=years) {
  const c = store(s=>s.dashboards[0].tabs[0].cards[0]);
  return useChartPageGroup('d',c,'Year',members,viewer,enabled,1);
}
beforeEach(() => {
  __reset();
  store.setState({viewer:false,dashboards:[{id:'d',name:'Dashboard',tabs:[{id:'t',name:'Tab',cards:[chart]}],
    groups:[{id:'g',paramName:'pivot:page',groupType:'Year',name:'Fiscal',value:'2024'}]}]});
});
afterEach(()=>{cleanup();store.setState(initial,true);});

it('joins an existing pivot field group only on request and shares raw years while preserving params',async()=>{
  function Controls() {
    const page = useGroup();
    return <>{page.link}<output>{page.index ?? 'local'}</output>
      <button onClick={()=>page.select?.(1)}>Advance</button></>;
  }
  const original=current();
  render(<Controls/>);
  expect(current()).toBe(original);
  expect(screen.getByRole('status')).toHaveTextContent('local');
  await userEvent.click(screen.getByRole('button',{name:/Group Page/}));
  await userEvent.click(screen.getByRole('menuitemcheckbox',{name:/Fiscal/}));
  expect(screen.getByRole('status')).toHaveTextContent('0');
  await userEvent.click(screen.getByText('Advance'));
  await waitFor(()=>expect(shared()).toBe('2025'));
  expect(current().tabs[0].cards[0].params).toEqual({memo:'keep'});
  expect(screen.getByRole('status')).toHaveTextContent('1');
});

it('keeps viewer changes local and ignores stale events after disabling groups',async()=>{
  await store.getState().joinGroup('g','chart','chart:page:Year');
  const {result,rerender}=renderHook(({viewer})=>useGroup(viewer),{initialProps:{viewer:true}});
  expect(result.current.link).toBeNull();
  expect(result.current.index).toBe(0);
  act(()=>result.current.select?.(1));
  expect(result.current.index).toBe(1);
  expect(shared()).toBe('2024');
  rerender({viewer:false});
  const previous=result.current.select;
  await act(()=>store.getState().setGroupsDisabled('d', true));
  expect(result.current.index).toBeUndefined();
  act(()=>previous?.(1));
  expect(shared()).toBe('2024');
});

it('refuses partial multi-member matches and lets editors repair them',async()=>{
  await store.getState().joinGroup('g','chart','chart:page:Year');
  await store.getState().applyCardParams('chart',{cardParams:chart.params,groupEdits:[{groupId:'g',value:'2024,2023'}]});
  const {result}=renderHook(()=>useGroup());
  expect(result.current.index).toBe(-1);
  expect(result.current.message).toBeTruthy();
  act(()=>result.current.select?.(1));
  expect(shared()).toBe('2025');
});

it('blocks links for typed values that collapse to identical pivot transport text',()=>{
  const {result}=renderHook(()=>useGroup(false,true,[...years,{value:'2024',key:'t2024',label:'2024'}]));
  expect(result.current.link).toBeNull();
  expect(result.current.select).toBeUndefined();
});

it('keeps values over the pivot transport limit local',()=>{
  const large = '€'.repeat(6000);
  const {result}=renderHook(()=>useGroup(false,true,[{value:large,key:'x',label:'Large'},...years]));
  expect(result.current.link).toBeNull();
});
