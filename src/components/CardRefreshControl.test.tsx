// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CardRefreshControl } from './CardRefreshControl';
import { widget } from '../test/fixtures';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-15T17:30:20Z'));});
afterEach(()=>vi.useRealTimers());
const props=()=>({cardId:'statement',widget:widget(),status:'ready',stale:false,dataStale:false,completedAt:Date.now(),liveAt:null,liveStatus:'idle' as const,onStamp:vi.fn(),onRun:vi.fn(),onRefresh:vi.fn()});
it('ages refresh text without re-rendering an unchanged historical statement body',()=>{
 let parentRenders=0,bodyRenders=0;
 function Body(){bodyRenders++;return <p>Statement dated 2025-12-31</p>;}
 function Parent(){parentRenders++;return <><CardRefreshControl {...props()}/><Body/></>;}
 render(<Parent/>);const before=[parentRenders,bodyRenders];
 expect(screen.getByRole('button',{name:'Refresh'})).toHaveAttribute('title',expect.stringContaining('just now'));
 act(()=>void vi.advanceTimersByTime(100000));
 expect(screen.getByRole('button',{name:'Refresh'})).toHaveAttribute('title',expect.stringContaining('2 minutes ago'));
 expect([parentRenders,bodyRenders]).toEqual(before);
});
it('keeps run, hard-refresh, accessible description, stale tint and stamp behavior',()=>{
 const p={...props(),widget:widget({runButton:true}),stale:true,intervalMs:60000};
 render(<CardRefreshControl {...p}/>);const button=screen.getByRole('button',{name:'Run'});
 expect(button).toHaveClass('card-stale');expect(button).toHaveAccessibleDescription(expect.stringContaining('Parameters changed'));
 fireEvent.click(button);fireEvent.click(button,{ctrlKey:true});fireEvent.click(button,{metaKey:true});
 expect(p.onRun).toHaveBeenCalledTimes(1);expect(p.onRefresh).toHaveBeenCalledTimes(2);
 fireEvent.focus(button);fireEvent.pointerEnter(button);expect(p.onStamp).toHaveBeenCalledTimes(2);
 act(()=>void vi.advanceTimersByTime(100000));expect(button).toHaveAttribute('data-tone','stale');
});
it('does not start an age timer when nothing has been fetched',()=>{
 render(<CardRefreshControl {...props()} completedAt={null}/>);
 expect(vi.getTimerCount()).toBe(0);expect(screen.getByRole('button')).toHaveAttribute('title','Not fetched yet');
});
