// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, it, vi } from "vitest";
import { QuotePacer } from "./quotePacer";

afterEach(() => vi.unstubAllGlobals());

function clock() {
  let time = 0;
  let next: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { next = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { next = undefined; });
  return (hz: number) => {
    const f = next;
    next = undefined;
    f?.(time += 1000 / hz);
    return !!f;
  };
}

it("starts at 60, upgrades on a fast display and falls back when frames slow", () => {
  const tick = clock();
  const grants: number[] = [];
  const drawn: unknown[] = [];
  const p = new QuotePacer(hz => grants.push(hz), rows => drawn.push(rows[0]), () => { throw Error("overflow"); });
  try {
    p.receive([0]);
    let delivered = 0;
    for (let i = 0; i < 110; i++) {
      tick(i < 55 ? 120 : 60);
      if (delivered < grants.length) p.receive([++delivered]);
    }
    expect(grants[0]).toBe(60);
    expect(grants).toContain(120);
    expect(grants.at(-1)).toBe(60);
    expect(drawn).toEqual(Array.from({ length: drawn.length }, (_, i) => i));
  } finally { p.dispose(); }
  expect(tick(60)).toBe(false);
});

it("bounds requests on idle feeds and draws a burst in order on distinct frames", () => {
  const tick = clock();
  const grant = vi.fn(), draw = vi.fn(), fail = vi.fn();
  const p = new QuotePacer(grant, draw, fail);
  try {
    p.receive([1]);
    for (let i = 0; i < 40; i++) tick(60);
    expect(grant).toHaveBeenCalledTimes(3);
    expect(tick(60)).toBe(false);
    p.receive([2]);
    p.receive([3]);
    tick(60);
    expect(draw.mock.calls).toEqual([[[1]], [[2]]]);
    tick(60);
    expect(draw).toHaveBeenLastCalledWith([3]);
    expect(fail).not.toHaveBeenCalled();
  } finally { p.dispose(); }
});

it("pauses credits while hidden and resumes on visibility change", () => {
  const tick = clock();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const grant = vi.fn(), draw = vi.fn();
  const p = new QuotePacer(grant, draw, vi.fn());
  try {
    p.receive([1]);
    expect(tick(60)).toBe(false);
    expect(grant).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    tick(60);
    expect(draw).toHaveBeenCalledWith([1]);
    expect(grant).toHaveBeenCalledWith(60);
  } finally { p.dispose(); hidden.mockRestore(); }
});
