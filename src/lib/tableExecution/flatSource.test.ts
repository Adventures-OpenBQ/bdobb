// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it, vi } from 'vitest';
import { createTable } from '@tanstack/react-table';
import { calculateView } from './engine';
import { createResultStore } from './resultStore';
import { input, revision } from './fixtures';
import { appendSubset, beginSubset, commitSubset } from './subsetTransfer';

vi.mock('@tanstack/react-table', async importOriginal => {
  const mod = await importOriginal<typeof import('@tanstack/react-table')>();
  return { ...mod, createTable: vi.fn(mod.createTable) };
});

it('avoids core row models on simple ranges and retains filtered-out selections', () => {
  const source = structuredClone(input);
  const table = { columnFilters: [{ id: 'revenue', value: { min: 20, max: 90 } }] };
  const view = calculateView(source, { table, search: '' }, { kind: 'explicit', ids: ['r0', 'r1'] });
  expect(view.logicalRows.map(r => r.id)).toEqual(['r1','r2']);
  expect(view.presentedRows.map(r => r.id)).toEqual(['r1']);
  expect(view.selectionIdentityRows).toEqual(input.rows);
  expect(view.selection).toEqual({ kind: 'explicit', ids: ['r0','r1'] });
  source.rows[1].values.revenue = 0;
  expect(view.presentedRows[0].values.revenue).toBe(20);
  expect(createTable).not.toHaveBeenCalled();
});

it('matches the sorted core path for numeric ranges, missing values, search and exclusions', () => {
  const source = structuredClone(input);
  source.rows.push({ id: 'missing', values: {} }, { id: 'null', values: { revenue: null } });
  for (const value of [{ min: 10 }, { min: 20, max: 20 }, { max: 5 }]) {
    const table = { columnFilters: [{ id: 'revenue', value }] };
    const selection = { kind: 'allMatching' as const, excludedIds: ['r1'] };
    const fast = calculateView(source, { table, search: 'a' }, selection);
    const sorted = calculateView(source, { table: { ...table, sorting: [{ id: 'revenue', desc: false }] }, search: 'a' }, selection);
    expect({ ...fast, definition: sorted.definition }).toEqual(sorted);
  }
});

it('projects only pulled batches and detaches committed rows from caller mutation', () => {
  const view = calculateView(input, { table: { hidden: ['team'] }, search: '' }, { kind: 'none' });
  const store = createResultStore(view, revision);
  const entries = vi.spyOn(Object, 'fromEntries');
  const iterator = store.presented('r', revision, 'transfer', 1)[Symbol.iterator]();
  const first = iterator.next().value;
  const count = entries.mock.calls.length;
  entries.mockRestore();
  expect(count).toBe(1);
  expect(first.rows[0].values).not.toHaveProperty('team');
  const transaction = beginSubset('transfer', revision);
  appendSubset(transaction, first);
  first.rows[0].values.revenue = -1;
  for (let batch = iterator.next(); !batch.done; batch = iterator.next()) appendSubset(transaction, batch.value);
  expect(commitSubset(transaction).rows[0].values.revenue).toBe(10);
});

it('preserves linked source identities across split and unsplit aggregation', () => {
  for (const split of [[], ['team']]) {
    const table = { pivot: { enabled: true, grouping: ['region'], split, aggregationFns: { revenue: 'sum' as const } } };
    const view = calculateView(input, { table, search: '' }, { kind: 'none' });
    expect([...view.detailMembership!.partitions.values()]).toEqual([['r0', 'r1'], ['r2']]);
    const details = view.groups.flatMap(group => group.rows.slice(1));
    expect(details).toEqual(split.length ? [] : input.rows);
  }
});

it('keeps a private worker snapshot across preview and model changes without full input or result clones', async () => {
  const { createWorkerHandler } = await import('./table.worker');
  const responses: import('./types').ExecutionResponse[] = [];
  const handle = createWorkerHandler(r => responses.push(r));
  const source = structuredClone(input);
  await handle({ kind: 'registerInput', revision, input: source, inputRevision: 1, requestId: 'register' });
  source.rows[0].values.revenue = 0;
  const definition = { table: {}, search: '' };
  await handle({ kind: 'previewDefinition', revision, definition, requestId: 'preview' });
  const preview = responses.at(-1);
  if (preview?.kind !== 'previewDefinition') throw Error('No preview');
  expect(preview.rows[0].values.revenue).toBe(10);
  preview.rows[0].values.revenue = -100;
  const clone = vi.spyOn(globalThis, 'structuredClone');
  try {
    await handle({ kind: 'applyModel', revision, definition, selection: { kind: 'none' }, requestId: 'apply' });
    expect(clone.mock.calls.some(([value]) => value && typeof value === 'object' &&
      ('logicalRows' in value || ('rows' in value && 'columns' in value)))).toBe(false);
  } finally { clone.mockRestore(); }
  await handle({ kind: 'rows', revision, request: { groupPath: [], offset: 0, limit: 1 }, requestId: 'rows' });
  expect(responses.at(-1)).toMatchObject({ kind: 'rows', rows: [{ values: { revenue: 10 } }] });
});
