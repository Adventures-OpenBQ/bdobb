// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { WidgetDataset } from '../../widgetData/types';

// BPR1: little-endian count and width, then length-prefixed row IDs and
// scalar values in schema order. A missing property is NOT an undefined value.
const maximum = 32 * 1024 * 1024;
const encoder = new TextEncoder();
export function packRows({ rows, columns }: WidgetDataset): Uint8Array | undefined {
  const width = columns.length;
  if (!rows.length || rows.length > 100_000 || !width || width > 256 || rows.length * width > 1_000_000) return;
  const keys = columns.map(c => c.id);
  if (new Set(keys).size !== width) return;
  let buffer = new Uint8Array(12 + rows.length * (12 + 10 * width));
  let view = new DataView(buffer.buffer);
  let pos = 0;
  function room(size: number) {
    if (pos + size <= buffer.length) return true;
    if (pos + size > maximum) return false;
    const next = new Uint8Array(Math.min(maximum, Math.max(pos + size, buffer.length * 2)));
    next.set(buffer);
    buffer = next;
    view = new DataView(next.buffer);
    return true;
  }
  function word(n: number) {
    view.setUint32(pos, n, true);
    pos += 4;
  }
  function text(value: string) {
    if (!room(4 + 3 * value.length)) return false;
    const start = pos + 4;
    let i = 0;
    for (; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code > 127) break;
      buffer[start + i] = code;
    }
    const n = i === value.length ? i : encoder.encodeInto(value, buffer.subarray(start)).written;
    word(n);
    pos += n;
    return true;
  }
  word(0x31525042);
  word(rows.length);
  word(width);
  for (const row of rows) {
    if (Object.keys(row).length !== 2 || !Object.hasOwn(row, 'id') || !Object.hasOwn(row, 'values')) return;
    if (Object.keys(row.values).length !== width || !text(row.id)) return;
    for (const key of keys) {
      if (!Object.hasOwn(row.values, key) || !room(9)) return;
      const v = row.values[key];
      if (typeof v === 'number') {
        buffer[pos++] = 5;
        view.setFloat64(pos, v, true);
        pos += 8;
      } else if (typeof v === 'string') {
        buffer[pos++] = 4;
        if (!text(v)) return;
      } else if (v === undefined) buffer[pos++] = 0;
      else if (v === null) buffer[pos++] = 1;
      else if (typeof v === 'boolean') buffer[pos++] = v ? 3 : 2;
      else return;
    }
  }
  return buffer.subarray(0, pos);
}
