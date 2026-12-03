// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { msToNextMinute, useMinuteTick } from "./useMinuteTick";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useMinuteTick", () => {
  it("returns the current time immediately", () => {
    vi.setSystemTime(new Date("2026-01-15T17:30:20Z"));
    const { result } = renderHook(() => useMinuteTick());
    expect(result.current.toISOString()).toBe("2026-01-15T17:30:20.000Z");
  });

  it("schedules to the next minute boundary, not a fixed interval", () => {
    vi.setSystemTime(new Date("2026-01-15T17:30:20Z"));
    const spy = vi.spyOn(globalThis, "setTimeout");
    renderHook(() => useMinuteTick());
    // 40 seconds remain until 17:31:00.
    expect(spy.mock.calls[0][1]).toBe(40_000);
  });

  it("updates on the boundary and reschedules a full minute", () => {
    vi.setSystemTime(new Date("2026-01-15T17:30:20Z"));
    const { result } = renderHook(() => useMinuteTick());

    act(() => void vi.advanceTimersByTime(40_000));
    expect(result.current.toISOString()).toBe("2026-01-15T17:31:00.000Z");

    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.toISOString()).toBe("2026-01-15T17:32:00.000Z");
  });

  it("does not fire before the boundary", () => {
    vi.setSystemTime(new Date("2026-01-15T17:30:20Z"));
    const { result } = renderHook(() => useMinuteTick());
    act(() => void vi.advanceTimersByTime(39_000));
    expect(result.current.toISOString()).toBe("2026-01-15T17:30:20.000Z");
  });

  it("clears its timer on unmount", () => {
    vi.setSystemTime(new Date("2026-01-15T17:30:20Z"));
    const clear = vi.spyOn(globalThis, "clearTimeout");
    const { unmount } = renderHook(() => useMinuteTick());
    unmount();
    expect(clear).toHaveBeenCalled();
  });
});

describe("msToNextMinute", () => {
  it("is the time left to the next minute boundary", () => {
    expect(msToNextMinute(Date.UTC(2026, 0, 1, 0, 0, 15))).toBe(45_000);
    expect(msToNextMinute(Date.UTC(2026, 0, 1, 0, 0, 59, 999))).toBe(1);
  });
});

it('does not schedule or tick when disabled',()=>{
 vi.setSystemTime(new Date('2026-01-15T17:30:20Z'));
 const {result}=renderHook(()=>useMinuteTick(false));
 expect(vi.getTimerCount()).toBe(0);
 act(()=>void vi.advanceTimersByTime(100000));
 expect(result.current.toISOString()).toBe('2026-01-15T17:30:20.000Z');
});

it('starts at the next current boundary when enabled and clears on disable',()=>{
 vi.setSystemTime(new Date('2026-01-15T17:30:20Z'));
 const {result,rerender,unmount}=renderHook(({enabled})=>useMinuteTick(enabled),{initialProps:{enabled:false}});
 act(()=>void vi.advanceTimersByTime(10000));
 rerender({enabled:true});expect(vi.getTimerCount()).toBe(1);
 act(()=>void vi.advanceTimersByTime(30000));
 expect(result.current.toISOString()).toBe('2026-01-15T17:31:00.000Z');
 rerender({enabled:false});expect(vi.getTimerCount()).toBe(0);
 act(()=>void vi.advanceTimersByTime(90000));
 rerender({enabled:true});expect(vi.getTimerCount()).toBe(1);
 act(()=>void vi.advanceTimersByTime(30000));
 expect(result.current.toISOString()).toBe('2026-01-15T17:33:00.000Z');
 unmount();expect(vi.getTimerCount()).toBe(0);
});
