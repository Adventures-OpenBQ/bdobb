// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import { observedGroupResolution } from './groupResolution';
import { calculateTable } from './calculate';
import { calculateView } from '../tableExecution/engine';
import { input } from '../tableExecution/fixtures';
import { validateParamMatches } from '../tableExecution/runtimeParams';
import type { TableModelV1 } from './types';

afterEach(() => vi.restoreAllMocks());
function model(transform: 'native' | 'Y' = 'native'): TableModelV1 {
  return { schemaVersion: 1, enabled: false, params: { promotePage: false, filters: [{ id: 'p', categoryId: 'cat', label: 'Category', multiSelect: true }] },
    categories: [{ id: 'cat', name: 'Category', sourceFieldId: transform === 'native' ? 'region' : 'date', transform }],
    measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: false, groups: false } };
}
const empty = (classificationComplete: boolean) => ({ status: 'resolved', keys: [], unmatched: [], inputCount: 0, classificationComplete });

it.each(['native', 'Y'] as const)('checks membership without preparing an unused %s domain for empty transport', transform => {
  const current = model(transform), source = structuredClone(input);
  source.rows = Array.from({ length: 1024 }, (_, i) => ({ id: `r${i}`, values: { ...input.rows[i % input.rows.length].values } }));
  const evaluated = calculateTable({ source, model: current, table: {}, search: '' }).pool.universe;
  let domainReads = 0;
  for (const members of evaluated.members.values()) {
    const member = members.get('cat')!;
    if (!member.ok) throw new Error('Fixture must have complete category membership');
    const field = transform === 'native' ? 'value' : 'label', value = member.value[field];
    Object.defineProperty(member.value, field, { configurable: true, get() { domainReads++; return value; } });
  }
  const membership = vi.spyOn(evaluated.members, 'get');
  expect(observedGroupResolution('', current, 'cat', evaluated)).toEqual(empty(true));
  expect(membership).toHaveBeenCalledTimes(1024);
  const emptyDomainReads = domainReads; domainReads = 0;
  membership.mockClear();
  expect(observedGroupResolution(transform === 'native' ? 'A' : '2026', current, 'cat', evaluated)).toEqual({ status: 'resolved', keys: [transform === 'native' ? '["string","A"]' : '["string","2026"]'], unmatched: [], inputCount: 1, classificationComplete: true });
  expect(domainReads).toBe(1024);
  expect(emptyDomainReads).toBe(0);
});

it.each(['complete', 'partial', 'unknown', 'no rows'] as const)('retains empty-group completeness for %s membership', kind => {
  const current = model('Y'), source = structuredClone(input);
  if (kind === 'partial') source.rows[1].values.date = 'invalid-date';
  if (kind === 'no rows') source.rows = [];
  const evaluated = calculateTable({ source, model: current, table: {}, search: '' }).pool.universe;
  expect(observedGroupResolution('', current, kind === 'unknown' ? 'missing' : 'cat', evaluated)).toEqual(empty(kind !== 'partial' && kind !== 'unknown'));
});

it.each([
  { value: '', transport: ',', key: '["blank",null]', count: 2 },
  { value: ' ', transport: ' ', key: '["string"," "]', count: 1 },
])('keeps nonempty transport $transport distinct from an empty selection', ({ value, transport, key, count }) => {
  const current = model(), source = structuredClone(input); source.rows[0].values.region = value;
  const evaluated = calculateTable({ source, model: current, table: {}, search: '' }).pool.universe;
  expect(observedGroupResolution(transport, current, 'cat', evaluated)).toEqual({ status: 'resolved', keys: [key], unmatched: [], inputCount: count, classificationComplete: true });
});

it('continues to apply an empty group as no selected members and publishes complete zero-count metadata', () => {
  const current = model(), key = 'pivot:filter:cat';
  const result = calculateView(input, { table: {}, search: '', analytical: current }, { kind: 'none' }, true, undefined, [], { [key]: { source: 'group', groupId: 'g', transportValue: '' } });
  expect(result.presentedRows).toEqual([]);
  expect(result.definition.analytical).toEqual(current);
  expect(result.paramMatches).toEqual([{ key, matchedKeys: [], matched: [], unmatched: [], matchedCount: 0, unmatchedCount: 0, excludedCount: 0, totalCount: 0, classificationComplete: true, truncated: false, source: 'group', groupId: 'g', inputCount: 0, status: 'resolved' }]);
  validateParamMatches(result.paramMatches);
});
