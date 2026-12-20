// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { calculateOwnedView } from './engine';
import { input, revision } from './fixtures';
import { nativeHierarchy } from './nativeHierarchy';
import { createResultStore } from './resultStore';
import { pivotPlan } from './pivotFrame';
import type { TableDefinition } from './types';
import type { WidgetDataset } from '../widgetData/types';

const fields = ['region', 'product'];
const data: WidgetDataset = {
  ...input,
  columns: [
    ...fields.map((id) => ({ id, label: id, dtype: 'text' as const })),
    { id: 'sales', label: 'sales', dtype: 'number' },
  ],
  rows: ['p10', 'p2', '', 'p2', 'a\x1fb'].map((product, i) => ({
    id: String(i),
    values: { region: '東', product, sales: i + 1 },
  })),
};
const def: TableDefinition = {
  search: '',
  table: {
    pivot: {
      enabled: true,
      grouping: fields,
      split: [],
      keyEncoding: 'typed-v1',
      aggregationFns: { sales: 'sum' },
    },
  },
};

it('rejects duplicate and non-text hierarchy keys', () => {
  expect(pivotPlan(def, data)?.keys).toEqual([0, 1]);
  for (const grouping of [
    ['region', 'region'],
    ['region', 'sales'],
    [...fields, 'sales'],
  ])
    expect(pivotPlan({ ...def, table: { pivot: { ...def.table.pivot!, grouping } } }, data)).toBeUndefined();
  expect(pivotPlan({ ...def, table: { pivot: { ...def.table.pivot!, split: ['product'] } } }, data)).toBeUndefined();
});

it('matches TypeScript child identities, blank order, paged values and detail counts', () => {
  const view = calculateOwnedView(data, def, { kind: 'none' });
  const store = createResultStore(view, revision);
  const tree = nativeHierarchy({ token: 'index', labels: ['p10', 'p2', '', 'a\x1fb'].map((p) => ['東', p]) }, fields, [
    'sales',
  ]);
  const cells: [number, string[]][] = [
    [1, ['1']],
    [2, ['6']],
    [1, ['3']],
    [1, ['5']],
  ];
  for (const offset of [0, 2, 4]) {
    const request = { groupPath: view.groups[0].path, offset, limit: 2 };
    const expected = store.rows('test', revision, request);
    const actual = store.rows('test', revision, { ...request, groupPath: [] });
    const indices = tree.page(request);
    tree.project(actual, request, indices, { values: indices.map((i) => cells[i]) }, false);
    expect(actual.rows).toEqual(expected.rows);
    expect(actual.groups).toEqual(expected.groups);
    expect(actual.siblingCount).toBe(expected.siblingCount);
  }
  expect(() => tree.page({ groupPath: ['unknown'], offset: 0, limit: 10 })).toThrow();
});

it('preserves sparse split cells, parent counts, selections and identity through four levels', () => {
  const grouping = ['region', 'band', 'product', 'lot'];
  const columns = [
    ...data.columns,
    ...['band', 'lot', 'side'].map((id) => ({ id, label: id, dtype: 'text' as const })),
  ];
  const rows = ['gain', 'loss', 'gain'].map((side, i) => ({
    id: 'r' + i,
    values: { region: 'A', band: 'π', product: 'p', lot: i === 2 ? '2' : '1', side, sales: i + 1 },
  }));
  const model = { ...def, table: { pivot: { ...def.table.pivot!, grouping, split: ['side'] } } };
  const source = { ...data, columns, rows };
  expect(pivotPlan(model, source)?.keys).toEqual([0, 3, 1, 4, 5]);
  const view = calculateOwnedView(source, model, { kind: 'none' });
  const store = createResultStore(view, revision);
  const labels = [
    ['A', 'π', 'gain'],
    ['A', 'π', 'loss'],
    ['A', 'π', 'p', 'gain'],
    ['A', 'π', 'p', 'loss'],
    ['A', 'π', 'p', '1', 'gain'],
    ['A', 'π', 'p', '1', 'loss'],
    ['A', 'π', 'p', '2', 'gain'],
  ];
  const tree = nativeHierarchy({ token: 'scope', labels }, grouping, ['sales'], true);
  const amounts = [4, 2, 4, 2, 1, 2, 3];
  let path = view.groups[0].path;
  for (let depth = 1; depth < 4; depth++) {
    const query = { groupPath: path, offset: 0, limit: 10 };
    const expected = store.rows('test', revision, query);
    const block = store.rows('test', revision, { ...query, groupPath: [] });
    const indices = tree.page(query);
    tree.project(
      block,
      query,
      indices,
      { values: tree.cellsFor(indices).map((i) => [1, [String(amounts[i])]]) },
      false,
    );
    expect(block.rows).toEqual(expected.rows);
    expect(block.groups).toEqual(expected.groups);
    path = block.groups[0].path;
  }
  expect(tree.detail(path)).toBeUndefined();
  expect(tree.count).toBe(2);
  const index = tree.selectionView({ kind: 'none' });
  expect(index.selectionHierarchy.get(path[0])).toEqual(view.selectionHierarchy.get(path[0]));
  expect(index.selectionEligibleRows.map((r) => r.id)).toEqual(view.selectionEligibleRows.map((r) => r.id));
});
