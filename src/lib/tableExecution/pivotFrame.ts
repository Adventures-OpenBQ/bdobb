// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { WidgetDataset } from '../widgetData/types';

import type { TableDefinition } from './types';

type Packed = [string, string[], number];
const invalid = (): never => { throw new Error('Invalid native pivot frame'); };
// The intrinsic also recognizes transferred ArrayBuffers from another realm
// and rejects SharedArrayBuffer and objects spoofing the prototype.
const byteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// PVT1 carries counts, IDs and each field in separate little-endian columns.
// Parse only the small header and requested count keys on the UI thread.
function openFrame(buffer: ArrayBuffer, { columns }: WidgetDataset) {
  if (byteLength.call(buffer) > 16 * 1024 * 1024) invalid();
  const view = new DataView(buffer);
  let offset = 0;
  const take = (size: number) => {
    const start = offset;
    offset += size;
    if (offset > view.byteLength) invalid();
    return start;
  };
  const u32 = () => view.getUint32(take(4), true);
  if (u32() !== 0x31545650) invalid();
  const n = u32();
  if (n > 65536 || u32() !== columns.length || !columns.length || columns.length > 64) invalid();
  const size = u32();
  const totals = new Uint8Array(buffer, take(size), size);
  const counts = take(n * 4);
  const fields: { start: number; end: number; numeric: boolean }[] = [];
  for (let j = -1; j < columns.length; j++) {
    const numeric = j >= 0 && columns[j].dtype === 'number';
    if (u32() !== Number(numeric)) invalid();
    const length = u32();
    if (numeric ? length !== n * 8 : length < n * 4) invalid();
    const start = take(length);
    fields.push({ start, end: offset, numeric });
  }
  if (offset !== view.byteLength) invalid();
  function strings(field: number, visit: (i: number, text: string) => void) {
    const col = fields[field];
    if (!col || col.numeric) invalid();
    let pos = col.start;
    for (let i = 0; i < n; i++) {
      if (pos + 4 > col.end) invalid();
      const len = view.getUint32(pos, true);
      pos += 4;
      if (pos + len > col.end) invalid();
      visit(i, utf8.decode(new Uint8Array(buffer, pos, len)));
      pos += len;
    }
    if (pos !== col.end) invalid();
  }
  return { n, fields, strings, view, counts, totals };
}

export function pivotSummary(buffer: ArrayBuffer, data: WidgetDataset, keys: number[]) {
  const frame = openFrame(buffer, data);
  const totals: Packed[] = JSON.parse(utf8.decode(frame.totals));
  if (!Array.isArray(totals) || totals.length > frame.n || !totals.every(row =>
    Array.isArray(row) && typeof row[0] === 'string' && Array.isArray(row[1]) &&
    row[1].length === data.columns.length && row[1].every(v => typeof v === 'string') &&
    Number.isSafeInteger(row[2]) && row[2] > 0)) invalid();
  const counts = keys.length === 1 ? new Map<string, number>() : undefined;
  if (counts) frame.strings(keys[0] + 1, (i, key) => {
    const count = frame.view.getUint32(frame.counts + i * 4, true);
    if (!count) invalid();
    counts.set(key, count);
  });
  return { totals, counts };
}

// The worker keeps numeric fields in the transferred frame. Decode text once
// per column and validate the entire frame before replacing a registered input.
export function pivotColumns(buffer: ArrayBuffer, data: WidgetDataset) {
  const frame = openFrame(buffer, data);
  const ids: string[] = [];
  const fields = new Map<string, (index: number) => string | number>();
  frame.strings(0, (i, id) => {
    if (!id || !frame.view.getUint32(frame.counts + i * 4, true)) invalid();
    ids.push(id);
  });
  data.columns.forEach(({ id, dtype }, j) => {
    if (fields.has(id) || (dtype !== 'number' && dtype !== 'text')) invalid();
    const field = frame.fields[j + 1];
    if (field.numeric) {
      const value = (i: number) => frame.view.getFloat64(field.start + i * 8, true);
      for (let i = 0; i < frame.n; i++) if (!Number.isFinite(value(i))) invalid();
      fields.set(id, value);
    } else {
      const values: string[] = [];
      frame.strings(j + 1, (_, v) => values.push(v));
      fields.set(id, i => values[i]);
    }
  });
  return { ids, read: (index: number, field: string) => fields.get(field)?.(index) };
}

export type PivotColumns = ReturnType<typeof pivotColumns> & {
  // Native detail and SQL requests rehydrate the complete source separately.
  groupsOnly?: true;
};

export function pivotPlan(def: TableDefinition, data: WidgetDataset) {
  const p = def.table.pivot;
  if (
    !p?.enabled ||
    Object.keys(def.table).some((k) => k !== 'pivot') ||
    Object.keys(p).some(
      (k) => !['enabled', 'grouping', 'split', 'aggregationFns', 'keyEncoding', 'expanded'].includes(k),
    ) ||
    (p.grouping.length < 1 || p.grouping.length > 4) ||
    p.split.length > 1 ||
    p.keyEncoding !== 'typed-v1' ||
    Object.keys(p.expanded ?? {}).length
  )
    return;
  const keys = [...p.grouping, ...p.split].map((id) =>
    data.columns.findIndex((c) => c.id === id && c.dtype === 'text'),
  );
  if (keys.includes(-1) || new Set(keys).size !== keys.length) return;
  const measures = [];
  for (const [id, op] of Object.entries(p.aggregationFns ?? {})) {
    const index = data.columns.findIndex((c) => c.id === id && c.dtype === 'number');
    if (index < 0 || (op !== 'sum' && op !== 'mean')) return;
    measures.push({ index, mean: op === 'mean' });
  }
  if (measures.length) return { keys, measures };
}
