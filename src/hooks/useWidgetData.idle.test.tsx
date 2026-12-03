// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWidgetData } from './useWidgetData';
import { DateProbeRenderer } from '../components/renderers/DateProbeRenderer';
import { BUILTIN_WIDGETS } from '../lib/builtins';
import { DEFAULT_SETTINGS } from '../lib/settingsFile';
import { card, widget, backend } from '../test/fixtures';
import { useWidgetRegistryStore } from '../stores/widgetRegistryStore';
import { useBackendsStore } from '../stores/backendsStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useDashboardStore } from '../stores/dashboardStore';
const fetchData=vi.hoisted(()=>vi.fn(async()=>[{value:42}]));
vi.mock('../lib/dataClient',async original=>({...await original<typeof import('../lib/dataClient')>(),fetchWidgetData:fetchData}));
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-15T17:30:20Z'));
 fetchData.mockClear();
 useWidgetRegistryStore.setState({widgets:BUILTIN_WIDGETS});
 useBackendsStore.setState({backends:[backend()],statuses:{}});
 useSettingsStore.setState({settings:{...DEFAULT_SETTINGS}});
 useDashboardStore.setState({refreshEpoch:0});
});
afterEach(()=>vi.useRealTimers());

it.each(['local','linked','clock'] as const)('does not wake an idle %s table without a completion timestamp',async kind=>{
 const c=card({widgetId:kind==='clock'?'clock':'local_table',backendId:'builtin',...(kind==='linked'?{linkedSource:{kind:'widget' as const,sourceWidgetId:'parent'}}:{})});
 let renders=0;const {result,unmount}=renderHook(()=>{renders++;return useWidgetData(c,c.params);});
 expect(result.current.status).toBe('ready');expect(result.current.completedAt).toBeNull();
 const before=renders;
 expect(vi.getTimerCount()).toBe(0);
 await act(async()=>{await vi.advanceTimersByTimeAsync(100000);});
 expect(renders).toBe(before);expect(fetchData).not.toHaveBeenCalled();
 unmount();expect(vi.getTimerCount()).toBe(0);
});

it('keeps minute updates for a completed fetch without polling or refetching',async()=>{
 useWidgetRegistryStore.setState({widgets:[widget({refetchInterval:false})]});
 const c=card();let renders=0;
 const {result,unmount}=renderHook(()=>{renders++;return useWidgetData(c,c.params);});
 expect(result.current.completedAt).toBeNull();expect(vi.getTimerCount()).toBe(1);
 await act(async()=>{});
 expect(vi.getTimerCount()).toBe(1);
 expect(result.current.status).toBe('ready');expect(result.current.completedAt).not.toBeNull();
 const before=renders,completion=result.current.completedAt;
 await act(async()=>{await vi.advanceTimersByTimeAsync(40000);});
 expect(renders).toBeGreaterThan(before);expect(result.current.completedAt).toBe(completion);
 expect(fetchData).toHaveBeenCalledTimes(1);unmount();expect(vi.getTimerCount()).toBe(0);
});

it.each(['live_grid','live_chart'] as const)('keeps age updates for renderer-owned %s data',async type=>{
 useWidgetRegistryStore.setState({widgets:[widget({type,refetchInterval:false})]});
 const c=card();let renders=0;
 const {result,unmount}=renderHook(()=>{renders++;return useWidgetData(c,c.params);});
 expect(result.current.completedAt).toBeNull();const before=renders;
 await act(async()=>{await vi.advanceTimersByTimeAsync(40000);});
 expect(renders).toBeGreaterThan(before);expect(fetchData).not.toHaveBeenCalled();
 unmount();expect(vi.getTimerCount()).toBe(0);
});


it('keeps a date expression following midnight even without a fetched timestamp',async()=>{
 vi.setSystemTime(new Date('2026-01-15T23:59:20Z'));
 const c=card({widgetId:'date_probe',backendId:'builtin',params:{expr:'T'}});
 function Probe(){useWidgetData(c,c.params);return <DateProbeRenderer params={c.params} zone="UTC"/>;}
 const view=render(<Probe/>);
 expect(screen.getByLabelText('date')).toHaveTextContent('2026-01-15');
 await act(async()=>{await vi.advanceTimersByTimeAsync(40000);});
 expect(screen.getByLabelText('date')).toHaveTextContent('2026-01-16');
 view.unmount();expect(vi.getTimerCount()).toBe(0);
});


it('lets a separate age display tick without waking a fixed-date fetched data hook',async()=>{
 useWidgetRegistryStore.setState({widgets:[widget({refetchInterval:false})]});
 const c=card({params:{date:'2025-12-31'}});let renders=0;
 const {result,unmount}=renderHook(()=>{renders++;return useWidgetData(c,c.params,undefined,undefined,undefined,undefined,undefined,false);});
 await act(async()=>{});expect(result.current.status).toBe('ready');
 const before=renders;
 await act(async()=>{await vi.advanceTimersByTimeAsync(100000);});
 expect(renders).toBe(before);expect(fetchData).toHaveBeenCalledTimes(1);
 unmount();expect(vi.getTimerCount()).toBe(0);
});
