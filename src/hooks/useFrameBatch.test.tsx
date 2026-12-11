// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useFrameBatch } from "./useFrameBatch";

let frames: FrameRequestCallback[];
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void (frames[id - 1] = () => {}));
});
afterEach(() => vi.unstubAllGlobals());

it("hands everything added before a frame to apply once, in order, and asks for one frame", () => {
  const apply = vi.fn();
  const { result } = renderHook(() => useFrameBatch<number>(apply));
  result.current(1);
  result.current(2);
  expect(apply).not.toHaveBeenCalled();
  expect(frames).toHaveLength(1);
  frames[0](0);
  expect(apply.mock.calls).toEqual([[[1, 2]]]);
  result.current(3);
  frames[1](0);
  expect(apply.mock.calls[1]).toEqual([[3]]);
});

it("applies at once when 200 items wait with no frame (a hidden page)", () => {
  const apply = vi.fn();
  const { result } = renderHook(() => useFrameBatch<number>(apply));
  for (let i = 0; i < 200; i++) result.current(i);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0][0]).toHaveLength(200);
  frames[0](0); // the frame it had asked for was cancelled
  expect(apply).toHaveBeenCalledTimes(1);
});

it("applies nothing after unmount", () => {
  const apply = vi.fn();
  const { result, unmount } = renderHook(() => useFrameBatch<number>(apply));
  result.current(1);
  unmount();
  frames[0](0);
  expect(apply).not.toHaveBeenCalled();
});
