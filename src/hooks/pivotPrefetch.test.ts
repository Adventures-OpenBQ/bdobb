// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { adjacentPages, type PivotMotion } from './pivotPrefetch';

it('requires sustained motion, ignores small corrections and bounds both directions', () => {
  const state: PivotMotion = { top: 0, time: 0, direction: 1, streak: 0 };
  let time = 0;
  function move(top: number, offset = 500, delay = 16) {
    time += delay;
    return adjacentPages(state, top, time, [{ groupPath: [], offset, limit: 100 }], 1000, 100).map(r => r.offset);
  }
  expect(move(180)).toEqual([600]);
  expect(move(360)).toEqual([600]);
  expect(move(540)).toEqual([600, 700]);
  expect(move(516)).toEqual([600, 700]);
  expect(move(516, 500, 105)).toEqual([600]);
  expect(move(360)).toEqual([400]);
  expect(move(240)).toEqual([400]);
  expect(move(120)).toEqual([400]);
  expect(move(0)).toEqual([400, 300]);
  expect(move(6600)).toEqual([600]);
  expect(move(9000, 900)).toEqual([]);
  expect(move(0, 0)).toEqual([]);
  expect(adjacentPages(state, 0, time, [{ groupPath: ['child'], offset: 100, limit: 100 }], 900, 100)).toEqual([]);
});
