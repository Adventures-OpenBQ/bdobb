// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { Decimal, Float64, Int64, Table, TimestampMicrosecond, TimestampMillisecond, Uint64, tableToIPC, makeVector, vectorFromArray } from 'apache-arrow';
import { holdings } from './fixtures';
import { encodeSource, decodeResult } from './arrow';
import type { DatasetColumn, WidgetDataset } from '../widgetData/types';

function encode(input: WidgetDataset, presented?: WidgetDataset) {
  const all = new Uint8Array(input.rows.length).fill(1);
  return encodeSource({ revision: { widgetId: 'lots', input: 1, model: 1, output: 1 }, input,
    flags: { filtered: all, selected: all }, presented });
}
function dataset(values: Record<string, unknown>, types: Record<string, DatasetColumn['dtype']> = {}): WidgetDataset {
  return { ...holdings, columns: Object.keys(values).map(id => ({ id, label: id, dtype: types[id] })),
    rows: [{ id: 'A1', values }] };
}

it('typedEmptyAndExact', () => {
  const projected = { ...holdings, columns: [holdings.columns[0], holdings.columns[2]], rows: [] };
  const empty = decodeResult(encode(holdings, projected).presented!, 1);
  const encoded = encode(dataset({ n: 9007199254740993n, _selected: 'prior', data__selected: 42, _FILTERED: true }));
  const roundTrip = decodeResult(encoded.base, 2);
  expect(empty.rows).toEqual([]);
  expect(empty.columns.map(c=>c.id)).toEqual(['lot_id','quantity']);
  expect(roundTrip.rows[0].values.n).toBe(9007199254740993n);
  expect(encoded.names.get('_selected')).toBe('data_data__selected');
  expect(empty.columns.map(c => c.dtype)).toEqual(['text','number']);
  expect(roundTrip.rows[0].values).toMatchObject({ data__selected: 42, data_data__selected: 'prior',
    data__FILTERED: true, _selected: 1, _filtered: 1, _row_id: 'A1' });
  expect(decodeResult(encode(holdings).base, 7).rows.map(r => r.id)).toEqual(['sql:7:0','sql:7:1','sql:7:2']);
});

it('preserves UTF-8, dates, UTC, booleans, nulls and fractional values', () => {
  const values = { name: '東京🌞', day: '1969-12-31', at: '2026-01-02T00:00:00.123Z', yes: false, missing: null, price: 1.5 };
  const source = dataset(values, { day: 'dateString', at: 'date', missing: 'number' });
  const result = decodeResult(encode(source).base, 1);
  expect(result.rows[0].values).toMatchObject(values);
  expect(result.columns.slice(0,6).map(c => c.dtype)).toEqual(['text','dateString','date','boolean','number','number']);
});

it.each([Infinity, NaN, {}, { a: [1] }, 2n ** 64n, Number.MAX_SAFE_INTEGER + 1, '\ud800'])('rejects invalid input %#', value => {
  expect(() => encode(dataset({ bad: value }))).toThrow(/bad/);
});
it('rejects invalid dates, precision loss and cell errors by field', () => {
  for (const bad of ['2001-02-29','2026-01-01T00:00:00.000001Z']) {
    expect(() => encode(dataset({ bad }, { bad: bad.includes('T') ? 'date' : 'dateString' }))).toThrow(/bad/);
  }
  const source = dataset({ bad: 1 });
  source.rows[0].cellErrors = { bad: { code: 'error', message: 'private' } };
  expect(() => encode(source)).toThrow(/bad/);
});
it('rejects decimal, nonfinite, submillisecond and duplicate outputs', () => {
  for (const bad of [vectorFromArray([], new Decimal(2,10)), vectorFromArray([Infinity], new Float64()),
    makeVector({ data: new BigInt64Array([9007199254740993n]), type: new TimestampMicrosecond("UTC") })]) {
    expect(() => decodeResult(tableToIPC(new Table({ bad })), 1)).toThrow(/bad/);
  }
  const bad = vectorFromArray([], new Int64());
  expect(() => decodeResult(tableToIPC(new Table({ bad, BAD: bad })), 1)).toThrow(/duplicate/i);
});
it('retains unsigned 64-bit output schema through chaining', () => {
  const n = vectorFromArray([2n ** 64n - 1n], new Uint64());
  const result = decodeResult(tableToIPC(new Table({ n })), 1);
  expect(decodeResult(encode({ ...holdings, ...result }).base, 2).rows[0].values.n).toBe(2n ** 64n - 1n);
});

it('keeps leading U+FEFF distinct from unprefixed UTF-8 values', () => {
  const source = dataset({ symbol: 'A' });
  source.rows.push({ id: 'A2', values: { symbol: '\uFEFFA' } });
  expect(decodeResult(encode(source).base, 1).rows.map(row => row.values.symbol)).toEqual(['A', '\uFEFFA']);
});

it('identifies out-of-range timestamp fields without disclosing their values', () => {
  const bad = makeVector({ data: new BigInt64Array([9223372036854775807n]), type: new TimestampMillisecond('UTC') });
  const decode = () => decodeResult(tableToIPC(new Table({ bad })), 1);
  expect(decode).toThrow(/bad/);
  expect(decode).not.toThrow(/9223372036854775807/);
});
