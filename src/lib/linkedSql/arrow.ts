// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import {
  Bool, type Data, DataType, DateDay, Field, Float64, Int32, Int64, RecordBatch, Schema, Struct, Table,
  TimeUnit, TimestampMillisecond, Uint64, Utf8, makeData, tableFromIPC, tableToIPC, makeBuilder,
} from 'apache-arrow';
import type { DatasetColumn, WidgetDataset } from '../widgetData/types';
import type { Membership, SqlSnapshot } from './snapshot';

import { invalid, validText, namesFor } from './fields';

function sourceType(column: DatasetColumn, sample: unknown): DataType {
  if (column.sqlInteger === 'uint64') return new Uint64();
  if (column.sqlInteger === 'int64') return new Int64();
  switch (column.dtype) {
    case 'dateString': return new DateDay();
    case 'date': return new TimestampMillisecond('UTC');
    case 'boolean': return new Bool();
    case 'text': return new Utf8();
    case 'number': return typeof sample === 'bigint' ? new Int64() : new Float64();
    case 'object': return invalid(column.id);
  }
  switch (typeof sample) {
    case 'number': return new Float64();
    case 'bigint': return new Int64();
    case 'string': return new Utf8();
    case 'boolean': return new Bool();
    default: return invalid(column.id);
  }
}

function scalar(id: string, type: DataType, value: unknown) {
  if (value == null) return null;
  if (DataType.isUtf8(type) && validText(value)) return value;
  if (DataType.isBool(type) && typeof value === 'boolean') return value;
  if (DataType.isFloat(type) && typeof value === 'number' && Number.isFinite(value)
    && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value;
  if (DataType.isInt(type) && typeof value === 'bigint'
    && (type.isSigned ? BigInt.asIntN : BigInt.asUintN)(64, value) === value) return value;
  if (DataType.isDate(type) && typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value)) return ms;
  }
  if (DataType.isTimestamp(type)) {
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime();
    if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) {
      const ms = Date.parse(value);
      if (Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value.slice(0,19))) return ms;
    }
  }
  return invalid(id);
}

function encode(data: WidgetDataset, names: Map<string,string>, flags?: Membership, types?: Map<string,DataType>) {
  const fields: Field[] = [];
  const children: Data[] = [];
  const length = data.rows.length;
  function append(name: string, type: DataType, values: unknown[], nullable = true) {
    fields.push(new Field(name, type, nullable));
    // Arrow 17 compiles null sentinels via new Function in vectorFromArray.
    // Write validity explicitly so the worker can keep the application CSP.
    const builder = makeBuilder({ type });
    values.forEach((value, i) => {
      if (value === null) builder.setValid(i, false);
      else builder.set(i, value);
    });
    children.push(builder.finish().flush());
  }
  for (const column of data.columns) {
    const { id } = column;
    const values = data.rows.map(row => {
      if (row.cellErrors && Object.hasOwn(row.cellErrors, id)) invalid(id);
      return Object.hasOwn(row.values, id) ? row.values[id] : null;
    });
    const type = types?.get(id) ?? sourceType(column, values.find(v => v != null));
    append(names.get(id)!, type, values.map(value => scalar(id, type, value)));
  }
  if (flags) {
    append('_row_id', new Utf8(), data.rows.map(row => validText(row.id) ? row.id : invalid('_row_id')), false);
    append('_filtered', new Int32(), Array.from(flags.filtered), false);
    append('_selected', new Int32(), Array.from(flags.selected), false);
  }
  const batch = new RecordBatch(new Schema(fields), makeData({ type: new Struct(fields), length, children }));
  return tableToIPC(new Table(batch));
}

export function encodeSource(s: SqlSnapshot) {
  const names = namesFor(s.input.columns, true);
  const base = encode(s.input, names, s.flags);
  const presented = s.presented && encode(s.presented, namesFor(s.presented.columns, false));
  return { base, presented, names };
}

type Budget = {
  guard(bytes:number):void;
  accept(ipc:Uint8Array):void;
  checkpoint():Promise<void> | undefined;
};

// Infer a single schema across the source, including all-null initial batches.
// Bound row/cell counts independently of IPC size. Guard UTF-8 without first
// allocating the encoded value, then charge actual IPC including all framing.
export async function encodeBatches(data:WidgetDataset, budget:Budget, flags?:Membership) {
  const {columns,rows} = data;
  const encoder = new TextEncoder();
  const scratch = new Uint8Array(65536);
  let minimum = flags ? rows.length * 12 : 0;
  budget.guard(minimum + 32 * columns.length);
  function text(value:string) {
    budget.guard(minimum + value.length);
    for (let i=0; i<value.length;) {
      const {read,written} = encoder.encodeInto(value.slice(i,i+scratch.length+1),scratch);
      i += read;
      minimum += written;
      budget.guard(minimum);
    }
  }
  for (const column of columns) text(column.id);
  const names = namesFor(columns,!!flags);
  const samples = new Map<string,unknown>();
  const ids = new Set<string>();
  const stride = Math.max(1,Math.min(1024,Math.floor(16384 / Math.max(columns.length,1))));
  const splits: {start:number; stop:number; textBytes:number}[] = [];
  const nameBytes = minimum - (flags ? rows.length*12 : 0);
  let start = 0, batchMinimum = minimum;
  function split(stop:number) {
    splits.push({start,stop,textBytes:minimum-batchMinimum});
    batchMinimum = minimum;
    start = stop;
  }
  for (let i=0; i<rows.length; i++) {
    const row = rows[i];
    if (flags) {
      if (flags.filtered[i]>1 || flags.selected[i]>flags.filtered[i] ||
          !validText(row.id) || !row.id || ids.has(row.id)) throw new Error('SQL_INPUT');
      text(row.id);
      ids.add(row.id);
    }
    for (const {id,dtype} of columns) {
      const value = Object.hasOwn(row.values,id) ? row.values[id] : null;
      if (value != null && !samples.has(id)) samples.set(id,value);
      if (typeof value === 'string' && dtype !== 'date' && dtype !== 'dateString') text(value);
    }
    // Keep text-heavy batches small. Preserve a single IPC frame for tiny
    // tables with one large cell at the exact serialized input boundary.
    if (i-start+1 === stride || (rows.length>16 && minimum-batchMinimum >= 1024*1024)) {
      split(i+1);
      await budget.checkpoint();
    }
  }
  if (start < rows.length || !rows.length) split(rows.length);
  const types = new Map(columns.map(c=>[c.id,sourceType(c,samples.get(c.id))]));
  let rowBytes = flags ? 12 : 0;
  for (const type of types.values()) {
    const width = DataType.isBool(type) ? 1/8 : DataType.isUtf8(type) || DataType.isDate(type) ? 4 : 8;
    rowBytes += width;
    minimum += width * rows.length;
  }
  budget.guard(minimum);
  const batches = [];
  for (const {start:i,stop,textBytes} of splits) {
    await budget.checkpoint();
    budget.guard(textBytes + rowBytes*(stop-i) + nameBytes);
    const masks = flags && {filtered:flags.filtered.subarray(i,stop),selected:flags.selected.subarray(i,stop)};
    const ipc = encode({...data,rows:rows.slice(i,stop)},names,masks,types);
    budget.accept(ipc);
    batches.push(ipc);
  }
  return batches;
}

function resultColumn({ name: id, type }: Field): DatasetColumn {
  const column = { id, label: id };
  if (DataType.isInt(type) && type.bitWidth === 64) {
    return { ...column, dtype: 'number', sqlInteger: type.isSigned ? 'int64' : 'uint64' };
  }
  if (DataType.isInt(type) || DataType.isFloat(type)) return { ...column, dtype: 'number' };
  if (DataType.isBool(type)) return { ...column, dtype: 'boolean' };
  if (DataType.isUtf8(type)) return { ...column, dtype: 'text' };
  if (DataType.isDate(type)) return { ...column, dtype: 'dateString' };
  if (DataType.isTimestamp(type) && (!type.timezone || type.timezone === 'UTC')) return { ...column, dtype: 'date' };
  return invalid(id);
}

export function decodeResult(ipc: Uint8Array, generation: number): Pick<WidgetDataset,'columns'|'rows'> {
  const table = tableFromIPC(ipc);
  // Each UTF-8 cell is data. A leading U+FEFF belongs to the value.
  const utf8 = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
  const columns = table.schema.fields.map(resultColumn);
  namesFor(columns, false);
  const rows: WidgetDataset['rows'] = [];
  for (const batch of table.batches) {
    const vectors = columns.map((_, i) => batch.getChildAt(i)!);
    for (let i = 0; i < batch.numRows; i++) {
      const values = Object.create(null);
      columns.forEach(({ id, dtype }, j) => {
        const vector = vectors[j];
        const type = vector.type;
        if (!vector.isValid(i)) { values[id] = null; return; }
        // Check raw ticks before Arrow converts to milliseconds and rounds away low bits.
        if (DataType.isTimestamp(type)) {
          const divisor = type.unit === TimeUnit.MICROSECOND ? 1000n : type.unit === TimeUnit.NANOSECOND ? 1000000n : 1n;
          if (vector.data[0].values[i] % divisor !== 0n) invalid(id);
        }
        let value;
        try {
          if (DataType.isUtf8(type)) {
            const { values: bytes, valueOffsets } = vector.data[0];
            value = utf8.decode(bytes.subarray(valueOffsets[i], valueOffsets[i + 1]));
          } else {
            value = vector.get(i);
          }
        } catch {
          // Arrow conversion errors can include raw cell contents.
          return invalid(id);
        }
        if (typeof value === 'number' && !Number.isFinite(value)) invalid(id);
        if (dtype === 'date' || dtype === 'dateString') {
          const date = new Date(value);
          if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) invalid(id);
          const iso = date.toISOString();
          if (dtype === 'dateString' && value % 86400000) invalid(id);
          values[id] = dtype === 'date' ? iso : iso.slice(0,10);
        } else values[id] = value;
      });
      rows.push({ id: `sql:${generation}:${rows.length}`, values });
    }
  }
  return { columns, rows };
}
