// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { WidgetDataset } from '../widgetData/types';
import type { TableDefinition } from './types';
import { resolveMeasures } from '../tableModel/measureMigration';
import type { PreparedGroups } from '../pivotTable';

type Operation = PreparedGroups['operation'];
export type NativeCache = { current?: { input: WidgetDataset; ids: Uint32Array; result: PreparedGroups } };
export type NativeAggregate = (bytes: Uint8Array | null, operation: Operation) => Promise<ArrayBuffer | null>;

// The worker keeps the full source. Only an admitted plan sends columns to Rust.
// In particular, a SQL result, a viewport or an analytical model is never admitted.
export async function prepareNativeGroups(input: WidgetDataset, definition: TableDefinition, run: NativeAggregate, cache: NativeCache = {}): Promise<PreparedGroups | undefined> {
  const { rows, columns, completeness } = input;
  const { table, search, analytical } = definition;
  const p = table.pivot;
  if (input.provenance.sourceKind === 'sql' || completeness.kind !== 'complete' ||
      [completeness.acquiredRowCount, completeness.totalRowCount].some(n => n !== undefined && n !== rows.length) ||
      !rows.length || rows.length > 1_000_000 || analytical !== undefined || search || table.columnFilters?.length ||
      !p?.enabled || p.grouping.length !== 1 || p.split.length || Object.keys(p.buckets ?? {}).length) return;
  const group = p.grouping[0];
  const measures = resolveMeasures(p, [], columns.filter(c => !table.hidden?.includes(c.id)).map(c => c.id))
    .filter(m => m.aggregation !== undefined);
  if (measures.length !== 1) return;
  const operation = measures[0].aggregation;
  if (operation !== 'sum' && operation !== 'min' && operation !== 'max') return;
  const amount = measures[0].sourceFieldId;
  // File imports have no declared dtype. encode validates every key and
  // amount before IPC, leaving the original worker metadata untouched.
  const local = input.provenance.sourceKind === 'localFile';
  const key = columns.find(c => c.id === group);
  const value = columns.find(c => c.id === amount);
  if (!key || !value || key.sqlInteger || value.sqlInteger ||
      (key.dtype !== 'text' && !(local && key.dtype === undefined)) ||
      (value.dtype !== 'number' && !(local && value.dtype === undefined))) return;

  // The worker owns an immutable input. Card IDs and revision numbers alone
  // cannot identify a registration across different dashboards or acquisitions.
  const prev = cache.current;
  const reuse = prev?.input === input && prev.result.group === group && prev.result.amount === amount;
  if (reuse && prev.result.operation === operation) return prev.result;
  const projection = reuse
    ? { ids: prev.ids, count: prev.result.groups.length, bytes: null }
    : encode(input, group, amount);
  if (!projection) return;
  cache.current = undefined;
  const { ids, bytes, count: groupCount } = projection;
  try {
    const reply = await run(bytes, operation);
    if (!reply || reply.byteLength !== rows.length * 4 + groupCount * 12) return;
    const view = new DataView(reply);
    const groups: PreparedGroups['groups'] = [];
    let cursor = 0, remaining = rows.length;
    // IDs were assigned in first-seen order. Require a complete, stable partition.
    for (let id = 0; id < groupCount; id++) {
      const count = view.getUint32(cursor, true);
      const value = Number(view.getBigInt64(cursor + 4, true));
      if (!count || count > remaining || Math.abs(value) > count * 2147483648) return;
      cursor += 12;
      const indices = new Uint32Array(count);
      let check = operation === 'sum' ? 0 : operation === 'min' ? Infinity : -Infinity;
      for (let i = 0; i < count; i++, cursor += 4) {
        const index = view.getUint32(cursor, true);
        if (ids[index] !== id || (i && index <= indices[i - 1])) return;
        indices[i] = index;
        const n = rows[index].values[amount] as number;
        check = operation === 'sum' ? check + n : operation === 'min' ? Math.min(check, n) : Math.max(check, n);
      }
      if (check !== value) return;
      groups.push({ indices, value });
      remaining -= count;
    }
    if (!remaining) {
      const result: PreparedGroups = { group, amount, operation, groups };
      cache.current = { input, ids, result };
      return result;
    }
  } catch {
    // Unavailable native command, transport failure or malformed reply. Recompute locally.
  }
}

function encode({ rows }: WidgetDataset, group: string, amount: string) {
  const dictionary = new Map<string, number>();
  const bytes = new Uint8Array(rows.length * 8);
  const data = new DataView(bytes.buffer);
  const ids = new Uint32Array(rows.length);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const key = row.values[group], value = row.values[amount];
    if (row.cellErrors || row.groupPath || !Object.hasOwn(row.values, group) || !Object.hasOwn(row.values, amount) ||
        typeof key !== 'string' || !key || typeof value !== 'number' || !Number.isInteger(value) || Object.is(value, -0) ||
        value < -2147483648 || value > 2147483647) return;
    let id = dictionary.get(key);
    if (id === undefined) {
      if (dictionary.size >= 65_536) return;
      id = dictionary.size;
      dictionary.set(key, id);
    }
    ids[i] = id;
    data.setUint32(i * 8, id, true);
    data.setInt32(i * 8 + 4, value, true);
  }
  return { ids, count: dictionary.size, bytes };
}

// A dedicated port belongs to exactly one apply. A terminated worker cannot
// deliver a late result to its replacement, even if card IDs are reused.
export const requestNativeAggregate: NativeAggregate = (bytes, operation) => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel();
  const finish = (value: ArrayBuffer | null) => {
    clearTimeout(timer);
    port1.close();
    resolve(value);
  };
  const timer = setTimeout(() => finish(null), 5000);
  port1.onmessage = event => finish(event.data instanceof ArrayBuffer ? event.data : null);
  port1.onmessageerror = () => finish(null);
  try {
    self.postMessage({ kind: 'nativeAggregate', bytes, operation }, { transfer: bytes ? [port2, bytes.buffer] : [port2] });
  } catch {
    port2.close();
    finish(null);
  }
});
