// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { buildLinkedFigure } from './chartFigure';
import type { LinkedChartSettings, WidgetDataset } from './types';

const settings: LinkedChartSettings = { type: 'surface', category: 'strike', measures: ['iv'], display: 'grouped' };
function raw(): WidgetDataset {
  return {
    columns: [{ id: 'strike', label: 'Strike', dtype: 'number' }, { id: 'iv', label: 'IV', dtype: 'number' }, { id: 'pair', label: 'Pair' }, { id: 'date', label: 'Date' }],
    rows: [
      { id: 'a', values: { pair: 'a — b', date: 'c', strike: 0, iv: 10 } },
      { id: 'b', values: { pair: 'a — b', date: 'c', strike: 1, iv: null } },
      { id: 'c', values: { pair: 'a', date: 'b — c', strike: 2, iv: 20 } },
      { id: 'd', values: { pair: 'a', date: 'b — c', strike: 3, iv: 30 } },
    ],
    resultRevision: 1, outputRevision: 1, provenance: { sourceWidgetId: 'source' },
    completeness: { kind: 'complete', warnings: [] }, freshness: { availability: 'available', stale: false },
  };
}

it('keeps distinct pair/date tuples in separate plots when their display titles collide', () => {
  const result = buildLinkedFigure(raw(), settings, 'dark');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  expect(result.figure.data).toHaveLength(2);
  expect(result.figure.data[0]).toMatchObject({ x: [0, 1], y: [10, null] });
  expect(result.figure.data[1]).toMatchObject({ x: [2, 3], y: [20, 30] });
});

it.each([NaN, Infinity, -Infinity, null, undefined, true])('refuses invalid surface category %s instead of drawing blank or nonfinite coordinates', invalid => {
  const data = raw();
  data.rows[0].values.strike = invalid;
  expect(buildLinkedFigure(data, settings, 'dark').ok).toBe(false);
});

it('keeps finite zero, text coordinates and missing measure holes valid', () => {
  const data = raw();
  data.rows = data.rows.slice(0, 2);
  data.rows[0].values.strike = 'ATM';
  data.rows[1].values.strike = '';
  const result = buildLinkedFigure(data, settings, 'dark');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  expect(result.figure.data[0]).toMatchObject({ x: [0, 1], y: [10, null] });
  expect(result.figure.layout.xaxis).toMatchObject({ ticktext: ['ATM', ''] });
});

it.each(['surface', 'column'] as const)('refuses duplicated selected measures in imported %s settings', type => {
  expect(buildLinkedFigure(raw(), { ...settings, type, measures: ['iv', 'iv'] }, 'dark').ok).toBe(false);
});

it('keeps pivot group identities distinct even when their display labels are identical', () => {
  const data = raw();
  data.columns = [{ id: 'iv', label: 'IV', dtype: 'number', measureId: 'height', splitPath: [{ field: 'expiry', value: '1M' }] }];
  data.rows = [
    { id: 'a', values: { iv: 10 }, groupPath: [{ field: 'pair', value: 'EURUSD', label: 'Same' }, { field: 'strike', value: 0 }] },
    { id: 'b', values: { iv: 11 }, groupPath: [{ field: 'pair', value: 'EURUSD', label: 'Same' }, { field: 'strike', value: 1 }] },
    { id: 'c', values: { iv: 20 }, groupPath: [{ field: 'pair', value: 'USDJPY', label: 'Same' }, { field: 'strike', value: 2 }] },
    { id: 'd', values: { iv: 21 }, groupPath: [{ field: 'pair', value: 'USDJPY', label: 'Same' }, { field: 'strike', value: 3 }] },
  ];
  const result = buildLinkedFigure(data, { ...settings, height: 'height', measures: [] }, 'dark');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  expect(result.figure.data).toHaveLength(2);
  expect(result.figure.data[0]).toMatchObject({ x: [0, 1], y: [10, 11] });
  expect(result.figure.data[1]).toMatchObject({ x: [2, 3], y: [20, 21] });
});

it('keeps structural raw split values separate without changing nullish blank grouping', () => {
  const data = raw();
  data.rows[0].values.pair = { code: 'EURUSD' };
  data.rows[1].values.pair = { code: 'EURUSD' };
  data.rows[2].values.pair = { code: 'USDJPY' };
  data.rows[3].values.pair = { code: 'USDJPY' };
  data.rows.forEach(row => { row.values.date = ''; });
  const distinct = buildLinkedFigure(data, settings, 'dark');
  expect(distinct.ok && distinct.figure.data).toHaveLength(2);
  data.rows[0].values.pair = null;
  data.rows[1].values.pair = undefined;
  data.rows[2].values.pair = '';
  data.rows[3].values.pair = null;
  const blanks = buildLinkedFigure(data, settings, 'dark');
  expect(blanks.ok && blanks.figure.data).toHaveLength(1);
});

it.each([NaN, Infinity, -Infinity])('refuses nonfinite pivot numeric row coordinates %s', invalid => {
  const data = raw();
  data.columns = [{ id: 'iv', label: 'IV', dtype: 'number', measureId: 'height', splitPath: [{ field: 'expiry', value: '1M' }] }];
  data.rows = [
    { id: 'a', values: { iv: 10 }, groupPath: [{ field: 'strike', value: invalid }] },
    { id: 'b', values: { iv: 20 }, groupPath: [{ field: 'strike', value: 1 }] },
  ];
  expect(buildLinkedFigure(data, { ...settings, height: 'height', measures: [] }, 'dark').ok).toBe(false);
});
