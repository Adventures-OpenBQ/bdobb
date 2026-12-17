// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { calculateView } from '../tableExecution/engine';
import { createResultStore } from '../tableExecution/resultStore';
import type { SelectionSpec, TableDefinition } from '../tableExecution/types';
import type { TableModelV1 } from '../tableModel/types';
import { allMatching, holdings } from './fixtures';
import { membership } from './snapshot';

const pivot = (grouping = ['sector', 'lot_id'], split: string[] = []): TableDefinition => ({
  search: '', table: { pivot: { enabled: true, grouping, split, expanded: {}, aggregationFns: { quantity: 'sum' } } },
});
const explicit = (...ids: string[]): SelectionSpec => ({ kind: 'explicit', ids });
const noneChecked = { kind: 'none' } as const;

it('contributingRows', () => {
  const view = calculateView(holdings, pivot(), noneChecked);
  const energy = view.groups.find(g => g.rows[0].groupPath![0].value === 'Energy')!;
  const sector = view.groups.find(g => g.rows[0].groupPath![0].value === 'Tech')!;
  const a2 = sector.children.find(g => g.rows[0].groupPath![1].value === 'A2')!;
  const none = membership(view, holdings);
  const tech = membership(calculateView(holdings, pivot(), explicit(sector.id, a2.id)), holdings);
  const excludeA2 = membership(calculateView(holdings, pivot(), {
    kind: 'allMatching', excludedIds: [energy.id, a2.id],
  }), holdings);
  expect([...none.selected]).toEqual([0,0,0]);
  expect([...tech.selected]).toEqual([1,1,0]);
  expect([...excludeA2.selected]).toEqual([1,0,0]);
  expect([...excludeA2.filtered]).toEqual([1,1,1]);
  expect(view.presentedRows).toHaveLength(3);
  const hidden = calculateView(holdings, { ...pivot(), search: 'A1' }, explicit(sector.id));
  expect([...membership(hidden, holdings).filtered]).toEqual([1,0,0]);
  expect([...membership(hidden, holdings).selected]).toEqual([1,0,0]);
  const expanded = pivot();
  expanded.table.pivot!.expanded = true;
  expect(membership(calculateView(holdings, expanded, explicit(sector.id)), holdings)).toEqual(tech);
});

it('keeps hidden choices but clears both flags until the row returns', () => {
  const view = calculateView(holdings, { table: {}, search: 'A1' }, explicit('A1', 'A2'));
  expect(view.selection).toEqual(explicit('A1', 'A2'));
  const flags = membership(view, { ...holdings, rows: [...holdings.rows].reverse() });
  expect([...flags.filtered]).toEqual([0,0,1]);
  expect([...flags.selected]).toEqual([0,0,1]);
});

it('uses structural paths for repeated captions under collapsed parents with split columns', () => {
  const data = structuredClone(holdings);
  for (const row of data.rows) row.values.symbol = 'same';
  data.rows[1].values.quantity = null;
  const def = pivot(['sector', 'symbol'], ['lot_id']);
  const tech = calculateView(data, def, noneChecked).groups.find(g => g.rows[0].groupPath![0].value === 'Tech')!;
  const view = calculateView(data, def, explicit(tech.children[0].id));
  expect([...membership(view, data).selected]).toEqual([1,1,0]);
  const split = pivot([], ['sector']);
  const full = calculateView(data, split, allMatching);
  expect([...membership(full, data).selected]).toEqual([1,1,1]);
  const empty = calculateView(data, { ...split, search: 'no-match' }, allMatching);
  const flags = membership(empty, data);
  expect([...flags.filtered]).toEqual([0,0,0]);
  expect([...flags.selected]).toEqual([0,0,0]);
  // The engine clears eligibility for empty results. Also exercise the proof
  // boundary with the split aggregate retained and its partition empty.
  const retained = { ...empty, selectionEligibleRows: full.selectionEligibleRows };
  expect(membership(retained, data)).toEqual(flags);
  retained.detailMembership!.partitions.clear();
  expect(() => membership(retained, data)).toThrow();
});

it('includes null measures in surviving analytical groups after result filters', () => {
  const data = structuredClone(holdings);
  data.rows[1].values.quantity = null;
  const analytical: TableModelV1 = {
    schemaVersion: 1, enabled: true, params: { promotePage: false, filters: [] },
    categories: [{ id: 's', name: 'Industry', sourceFieldId: 'sector', transform: 'native' }],
    measures: [{ id: 'q', sourceFieldId: 'quantity', aggregation: 'sum' }],
    layout: { rows: ['s'], columns: [], values: ['q'] }, formulas: [], checklists: [],
    resultFilters: [{ id: 'small', categoryId: 's', target: { kind: 'measure', id: 'q' }, predicate: 'lt', value: 3 }],
    subtotals: { grandTotal: true, groups: true },
  };
  const view = calculateView(data, { analytical, search: '', table: {} }, allMatching);
  const revision = { widgetId: 'lots', input: 1, model: 1, output: 1 };
  const store = createResultStore(view, revision);
  const flags = store.membership!('test', revision, data);
  expect([...flags.filtered]).toEqual([1,1,0]);
  expect([...flags.selected]).toEqual([1,1,0]);
  // Column-only analytical models publish a pinned total without selectable groups.
  analytical.layout = { rows: [], columns: ['s'], values: ['q'] };
  const columns = calculateView(data, { analytical, search: '', table: {} }, noneChecked);
  expect(columns.selectionEligibleRows).toHaveLength(0);
  expect([...membership(columns, data).filtered]).toEqual([1,1,0]);
  expect([...membership(columns, data).selected]).toEqual([0,0,0]);
  expect(() => store.membership!('test', { ...revision, output: 2 }, data)).toThrow();
});

it('rejects duplicate or mismatched identities and missing proof', () => {
  const view = calculateView(holdings, pivot(), allMatching);
  const bad = structuredClone(holdings);
  bad.rows[1].id = 'A1';
  expect(() => membership(view, bad)).toThrow();
  bad.rows[1].id = 'other';
  expect(() => membership(view, bad)).toThrow();
  expect(() => membership({ ...view, detailMembership: undefined }, holdings)).toThrow();
});
