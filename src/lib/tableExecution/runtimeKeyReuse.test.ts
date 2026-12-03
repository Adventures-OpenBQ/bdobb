// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import * as runtime from './runtimeParams';
import { calculateTable } from '../tableModel/calculate';
import { input } from './fixtures';
import type { TableModelV1 } from '../tableModel/types';

afterEach(() => vi.restoreAllMocks());
const A = '["string","A"]', B = '["string","B"]';
function model(count = 64): TableModelV1 {
  return {
    schemaVersion: 1, enabled: false, params: { promotePage: true, filters: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, categoryId: `c${i}`, label: `Filter ${i}`, multiSelect: true })) },
    categories: Array.from({ length: count }, (_, i) => ({ id: `c${i}`, name: `Category ${i}`, sourceFieldId: 'region', transform: 'native' })),
    measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: false, groups: false },
  };
}
const overlay = (count = 64): runtime.RuntimeParams => Object.fromEntries(Array.from({ length: count }, (_, i) => [`pivot:filter:c${i}`, { source: 'viewer', memberKeys: null }]));

it.each(['application', 'matches'] as const)('walks promoted definitions once for 64 runtime entries during %s', mode => {
  const current = model();
  if (mode === 'application') current.checklists = current.params.filters.map(filter => ({ categoryId: filter.categoryId, memberKeys: [A] }));
  const pool = mode === 'matches' ? calculateTable({ source: input, model: current, table: {}, search: '' }).pool : undefined;
  // This transparent spy counts actual walks by the existing key-map helper.
  const walks = vi.spyOn(current.params.filters, Symbol.iterator);
  if (mode === 'application') {
    const result = runtime.effectiveRuntimeModel(current, overlay());
    expect(result.model.checklists).toEqual([]);
    expect(current.checklists).toHaveLength(64); expect(current.checklists.every(checklist => checklist.memberKeys[0] === A)).toBe(true);
  } else {
    const result = runtime.runtimeMatches(overlay(), current, pool!);
    expect(result).toHaveLength(64);
    expect(result[0]).toMatchObject({ key: 'pivot:filter:c0', matchedKeys: [A, B], matchedCount: 2, unmatchedCount: 0, classificationComplete: true });
    expect(result[63]).toMatchObject({ key: 'pivot:filter:c63', matchedKeys: [A, B], matchedCount: 2 });
    runtime.validateParamMatches(result);
  }
  expect(walks).toHaveBeenCalledTimes(1);
});

it('does not derive keys for empty overlays or before refusing unsupported group application', () => {
  const current = model(1), pool = calculateTable({ source: input, model: current, table: {}, search: '' }).pool;
  const walks = vi.spyOn(current.params.filters, Symbol.iterator);
  expect(runtime.effectiveRuntimeModel(current, {}).model).toBe(current);
  expect(runtime.runtimeMatches({}, current, pool)).toEqual([]);
  expect(() => runtime.effectiveRuntimeModel(current, { unknown: { source: 'group', groupId: 'g', transportValue: 'A' } })).toThrow('Group runtime parameters are unsupported');
  expect(walks).not.toHaveBeenCalled();
});

it('uses the authored key set for Page All and mixed filters, and derives fresh keys after demotion', () => {
  const current = model(3); current.enabled = true; current.layout.page = { categoryId: 'c2', memberKeys: [A] };
  const result = runtime.effectiveRuntimeModel(current, {
    'pivot:page': { source: 'viewer', memberKeys: null },
    'pivot:filter:c0': { source: 'viewer', memberKeys: [] },
    'pivot:filter:c1': { source: 'viewer', memberKeys: [B] },
  });
  expect(result.model.layout.page).toBeUndefined();
  expect(result.model.checklists).toEqual([{ categoryId: 'c0', memberKeys: [] }, { categoryId: 'c1', memberKeys: [B] }]);
  expect(current.layout.page).toEqual({ categoryId: 'c2', memberKeys: [A] }); expect(current.checklists).toEqual([]);
  current.params.filters = current.params.filters.filter(filter => filter.categoryId !== 'c0');
  expect(() => runtime.effectiveRuntimeModel(current, { 'pivot:filter:c0': { source: 'viewer', memberKeys: null } })).toThrow('Unknown or dormant promoted runtime key');
});

it.each(['group', 'viewer', 'empty'] as const)('derives one group-resolution key map only when needed for a %s overlay', kind => {
  const current = model(), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const entries = kind === 'empty' ? {} : kind === 'viewer' ? overlay() : Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`pivot:filter:c${i}`, { source: 'group' as const, groupId: `g${i}`, transportValue: 'A' }]));
  const result = calculateTable({ source: input, model: current, table: {}, search: '', runtimeParams: entries });
  expect(result.eligibleRows.map(row => row.id)).toEqual(kind === 'group' ? ['r0', 'r1'] : ['r0', 'r1', 'r2']);
  expect(Object.keys(result.groupResolutions)).toHaveLength(kind === 'group' ? 64 : 0);
  if (kind === 'group') {
    expect(result.groupResolutions['pivot:filter:c0']).toMatchObject({ status: 'resolved', keys: [A] });
    expect(result.groupResolutions['pivot:filter:c63']).toMatchObject({ status: 'resolved', keys: [A] });
  }
  expect(derive).toHaveBeenCalledTimes(kind === 'group' ? 1 : 0);
});
