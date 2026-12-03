// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import { calculateTable } from '../tableModel/calculate';
import { runtimeMatches, validateParamMatches, type RuntimeParams } from './runtimeParams';
import { input } from './fixtures';
import type { TableModelV1 } from '../tableModel/types';
import type { EligiblePool } from '../tableModel/facets';

afterEach(() => vi.restoreAllMocks());
const key = 'pivot:filter:cat';
const model: TableModelV1 = {
  schemaVersion: 1, enabled: false, params: { promotePage: false, filters: [{ id: 'p', categoryId: 'cat', label: 'Region', multiSelect: true }] },
  categories: [{ id: 'cat', name: 'Region', sourceFieldId: 'region', transform: 'native' }],
  measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: false, groups: false },
};
function observeLabels(pool: EligiblePool) {
  const read = new Set<string>();
  for (const [key, member] of pool.observedMembers.get('cat')!) {
    const label = member.label;
    Object.defineProperty(member, 'label', { configurable: true, get() { read.add(key); return label; } });
  }
  return read;
}

it('prepares only eight matched previews while counting every match and exclusion', () => {
  const prefix = '🙂'.repeat(100), labels = Array.from({ length: 1024 }, (_, i) => prefix + i);
  const source = { ...structuredClone(input), rows: labels.map((region, i) => ({ id: `r${i}`, values: { region, revenue: i } })) };
  const result = calculateTable({ source, model, table: { columnFilters: [{ id: 'revenue', value: { min: 512 } }] }, search: '' });
  const prepared = observeLabels(result.pool);
  const matches = runtimeMatches({ [key]: { source: 'viewer', memberKeys: null } }, model, result.pool);
  expect(matches[0]).toMatchObject({ matchedCount: 1024, excludedCount: 512, unmatchedCount: 0, totalCount: 1024, classificationComplete: true, truncated: true });
  expect(matches[0].matchedKeys).toEqual(labels.slice(0, 8).map(value => JSON.stringify(['string', value])));
  expect(matches[0].matched).toEqual(Array(8).fill('🙂'.repeat(64)));
  validateParamMatches(matches);
  expect(prepared.size).toBe(8);
});

it.each(['viewer', 'group'] as const)('serializes only eight unmatched %s previews and retains all counts', kind => {
  const missing = Array.from({ length: 1024 }, (_, i) => `Missing${i}`);
  const runtime: RuntimeParams = kind === 'viewer'
    ? { [key]: { source: 'viewer', memberKeys: missing.map(value => JSON.stringify(['string', value])) } }
    : { [key]: { source: 'group', groupId: 'g', transportValue: missing.join(',') } };
  const calculated = calculateTable({ source: input, model, table: {}, search: '', ...(kind === 'group' ? { runtimeParams: runtime } : {}) });
  const serialize = vi.spyOn(JSON, 'stringify');
  const matches = runtimeMatches(runtime, model, calculated.pool, calculated.groupResolutions);
  const serializations = serialize.mock.calls.filter(([value]) => typeof value === 'string').length;
  serialize.mockRestore();
  expect(matches[0]).toMatchObject({ matchedCount: 0, unmatchedCount: 1024, totalCount: 1024, classificationComplete: true, truncated: true });
  expect(matches[0].unmatched).toEqual(missing.slice(0, 8).map(value => kind === 'viewer' ? JSON.stringify(['string', value]) : value));
  if (kind === 'group') expect(matches[0]).toMatchObject({ source: 'group', groupId: 'g', inputCount: 1024, status: 'resolved' });
  validateParamMatches(matches);
  expect(serializations).toBe(8);
});

it('skips label work for oversized identities and still publishes later fitting previews', () => {
  const value = '\\'.repeat(8192), source = structuredClone(input);
  source.rows[0].values.region = value;
  const runtime: RuntimeParams = { [key]: { source: 'group', groupId: 'g', transportValue: value + ',A' } };
  const result = calculateTable({ source, model, table: {}, search: '', runtimeParams: runtime });
  const prepared = observeLabels(result.pool), matches = runtimeMatches(runtime, model, result.pool, result.groupResolutions);
  expect(result.eligibleRows.map(row => row.id)).toEqual(['r0', 'r1']);
  expect(matches[0]).toMatchObject({ matchedCount: 2, matchedKeys: ['["string","A"]'], matched: ['A'], unmatchedCount: 0, totalCount: 2, truncated: true });
  validateParamMatches(matches);
  expect(prepared.size).toBe(1); expect(prepared.has('["string","A"]')).toBe(true);
});

it.each([
  { name: 'empty', label: '', expected: '' },
  { name: 'ASCII at limit', label: 'x'.repeat(256), expected: 'x'.repeat(256) },
  { name: 'ASCII overflow', label: 'x'.repeat(257), expected: 'x'.repeat(256) },
  { name: 'two-byte at limit', label: 'é'.repeat(128), expected: 'é'.repeat(128) },
  { name: 'two-byte overflow', label: 'é'.repeat(129), expected: 'é'.repeat(128) },
  { name: 'three-byte at limit', label: '€'.repeat(85) + 'a', expected: '€'.repeat(85) + 'a' },
  { name: 'three-byte overflow before fitting suffix', label: '€'.repeat(86) + 'a', expected: '€'.repeat(85) },
  { name: 'emoji at limit', label: '🙂'.repeat(64), expected: '🙂'.repeat(64) },
  { name: 'emoji overflow', label: '🙂'.repeat(65), expected: '🙂'.repeat(64) },
  { name: 'mixed prefix at limit', label: 'x'.repeat(252) + '🙂tail', expected: 'x'.repeat(252) + '🙂' },
  { name: 'mixed prefix overflow', label: 'x'.repeat(253) + '🙂tail', expected: 'x'.repeat(253) },
  { name: 'unpaired high surrogate at limit', label: 'x'.repeat(253) + '\ud800', expected: 'x'.repeat(253) + '\ud800' },
  { name: 'unpaired low surrogate overflow', label: 'x'.repeat(254) + '\udc00', expected: 'x'.repeat(254) },
  { name: 'unpaired surrogate before a pair', label: 'x'.repeat(250) + '\ud800\ud800\udc00', expected: 'x'.repeat(250) + '\ud800' },
])('preserves the UTF-8 label prefix for $name', ({ label, expected }) => {
  const calculated = calculateTable({ source: input, model, table: {}, search: '' });
  calculated.pool.observedMembers.get('cat')!.get('["string","A"]')!.label = label;
  const matches = runtimeMatches({ [key]: { source: 'viewer', memberKeys: ['["string","A"]'] } }, model, calculated.pool);
  expect(matches[0]).toMatchObject({ matchedKeys: ['["string","A"]'], matched: [expected], matchedCount: 1, totalCount: 1, truncated: expected !== label });
  validateParamMatches(matches);
});

it('encodes each visited label character once instead of encoding growing prefixes', () => {
  const calculated = calculateTable({ source: input, model, table: {}, search: '' });
  calculated.pool.observedMembers.get('cat')!.get('["string","A"]')!.label = 'x'.repeat(300);
  const encode = vi.spyOn(TextEncoder.prototype, 'encode');
  const matches = runtimeMatches({ [key]: { source: 'viewer', memberKeys: ['["string","A"]'] } }, model, calculated.pool);
  const encodedLabelBytes = encode.mock.calls.reduce((sum, [value]) => sum + (typeof value === 'string' && /^x+$/.test(value) ? value.length : 0), 0);
  encode.mockRestore();
  expect(matches[0]).toMatchObject({ matched: ['x'.repeat(256)], matchedCount: 1, truncated: true });
  validateParamMatches(matches);
  expect(encodedLabelBytes).toBe(257);
});
