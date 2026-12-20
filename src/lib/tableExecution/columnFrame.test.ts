// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { columnFrame } from './columnFrame';

it('encodes a bounded column slice with exact doubles and UTF-8 lengths', () => {
  const id = 'a'.repeat(36);
  const { bytes, count } = columnFrame(id, 1, ['x','α'], [['x','🧾'],[1,-0],[1,100.00000000000001]]);
  const view = new DataView(bytes.buffer);
  expect(count).toBe(1);
  expect(view.getUint32(40,true)).toBe(1);
  expect(view.getUint32(44,true)).toBe(1);
  expect(view.getUint32(48,true)).toBe(2);
  expect(view.getUint32(54,true)).toBe(4);
  expect(view.getFloat64(62,true)).toBe(-0);
  expect(view.getFloat64(70,true)).toBe(100.00000000000001);
  expect(bytes.length).toBe(78);
  expect(() => columnFrame(id,0,['\ud800'],[])).toThrow('Invalid native text');
  expect(() => columnFrame(id,0,['x'],[[NaN]])).toThrow('Invalid native number');
});
