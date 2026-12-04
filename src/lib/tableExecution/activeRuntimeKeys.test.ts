// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import { activeRuntimeKeys } from './runtimeParams';
import * as controls from '../tableModel/pivotParams';
import type { TableModelV1 } from '../tableModel/types';

afterEach(() => vi.restoreAllMocks());
const model = (): TableModelV1 => ({
  schemaVersion: 1, enabled: true,
  params: { promotePage: true, filters: [{ id: 'f', categoryId: 'region', label: 'Region', multiSelect: true }] },
  categories: [{ id: 'region', name: 'Region', sourceFieldId: 'region', transform: 'native' }, { id: 'period', name: 'Period', sourceFieldId: 'period', transform: 'native' }],
  measures: [], formulas: [],
  layout: { rows: [], columns: [], values: [], page: { categoryId: 'period', memberKeys: ['["string","2026"]'] } },
  checklists: [{ categoryId: 'region', memberKeys: ['["string","A"]'] }],
  resultFilters: [], subtotals: { grandTotal: false, groups: false },
});

it('derives ordered runtime identities without constructing controls or looking up their labels and selections', () => {
  const current = model(), rows = vi.spyOn(controls, 'paramRow');
  const categories = vi.spyOn(current.categories, 'find'), checklists = vi.spyOn(current.checklists, 'find');
  expect([...activeRuntimeKeys(current)]).toEqual([['pivot:page', 'period'], ['pivot:filter:region', 'region']]);
  expect(rows).not.toHaveBeenCalled();
  expect(categories).not.toHaveBeenCalled(); expect(checklists).not.toHaveBeenCalled();
});

it.each(['disabled', 'unpromoted', 'absent'] as const)('keeps promoted filters while Page is %s', state => {
  const current = model();
  if (state === 'disabled') current.enabled = false;
  else if (state === 'unpromoted') current.params.promotePage = false;
  else delete current.layout.page;
  expect([...activeRuntimeKeys(current)]).toEqual([['pivot:filter:region', 'region']]);
});

it('derives a fresh map after demotion and does not mutate an earlier map', () => {
  const current = model(), first = activeRuntimeKeys(current);
  current.params.filters = []; current.params.promotePage = false;
  const second = activeRuntimeKeys(current);
  expect([...second]).toEqual([]);
  expect([...first]).toEqual([['pivot:page', 'period'], ['pivot:filter:region', 'region']]);
  second.set('external', 'other');
  expect([...activeRuntimeKeys(current)]).toEqual([]);
});

it('retains filter insertion order and one key for repeated category identities', () => {
  const current = model(); delete current.layout.page;
  current.params.filters = ['__proto__', 'region', '__proto__', 'page'].map((categoryId, i) => ({ id: `p${i}`, categoryId, label: categoryId, multiSelect: false }));
  expect([...activeRuntimeKeys(current)]).toEqual([
    ['pivot:filter:__proto__', '__proto__'], ['pivot:filter:region', 'region'], ['pivot:filter:page', 'page'],
  ]);
});

it('does no checklist searches for 64 promoted filter identities', () => {
  const current = model(); delete current.layout.page;
  current.params.filters = Array.from({ length: 64 }, (_, i) => ({ id: `p${i}`, categoryId: `c${i}`, label: `Category ${i}`, multiSelect: true }));
  current.checklists = Array.from({ length: 64 }, (_, i) => ({ categoryId: `c${i}`, memberKeys: ['["string","A"]'] }));
  const find = vi.spyOn(current.checklists, 'find');
  const keys = activeRuntimeKeys(current);
  expect(keys.size).toBe(64); expect(keys.get('pivot:filter:c0')).toBe('c0'); expect(keys.get('pivot:filter:c63')).toBe('c63');
  expect(find).not.toHaveBeenCalled();
});
