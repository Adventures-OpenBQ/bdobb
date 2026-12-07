// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import { createTableExecutionStore } from './tableExecutionStore';
import * as groups from '../lib/pivotParamGroups';
import * as validation from '../lib/tableModel/validation';
import * as runtime from '../lib/tableExecution/runtimeParams';
import * as controls from '../lib/tableModel/pivotParams';
import type { Dashboard } from '../lib/types';
import type { TableModelV1 } from '../lib/tableModel/types';

afterEach(() => vi.restoreAllMocks());
const analytical: TableModelV1 = { schemaVersion: 1, enabled: false, params: { promotePage: true, filters: [{ id: 'p', categoryId: 'cat', label: 'Region', multiSelect: true }] }, categories: [{ id: 'cat', name: 'Region', sourceFieldId: 'region', transform: 'native' }], measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: false, groups: false } };
function dashboard(count: number): Dashboard {
  return { id: 'd', name: 'D', groups: [{ id: 'g', name: 'Region', paramName: 'region', groupType: 'region', value: 'A' }], tabs: [{ id: 't', name: 'T', cards: Array.from({ length: count }, (_, i) => ({ id: `w${i}`, widgetId: 'local_table', backendId: 'builtin', params: { file: `${i}.csv` }, layout: { x: 0, y: i, w: 1, h: 1 }, bindings: [{ groupId: 'g', paramName: 'pivot:filter:cat' }], tableDefinition: { table: {}, search: '', analytical } })) }] };
}

it('derives execution keys without assembling UI controls during bound-table synchronization', () => {
  const rows = vi.spyOn(controls, 'paramRow'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const store = createTableExecutionStore({ source: () => undefined }), initial = dashboard(32);
  try {
    store.syncDashboard(initial);
    expect({ validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length, controlRows: rows.mock.calls.length }).toEqual({ validations: 32, runtimeKeys: 32, controlRows: 0 });
    const views = initial.tabs[0].cards.map(card => store.readView('d', card.id));
    rows.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard({ ...initial, name: 'Renamed' });
    expect({ validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length, controlRows: rows.mock.calls.length }).toEqual({ validations: 32, runtimeKeys: 32, controlRows: 0 });
    initial.tabs[0].cards.forEach((card, i) => {
      expect(store.readView('d', card.id)).toBe(views[i]);
      expect(store.readGroupCandidates('d', card.id)).toEqual([{ key: 'pivot:filter:cat', entry: { source: 'group', groupId: 'g', transportValue: 'A' } }]);
    });
  } finally { store.disposeDashboard('d'); }
});

it('skips disabled group lookups during sync and resolves the latest baseline on re-enable', () => {
  const resolve = vi.spyOn(groups, 'resolvePivotParams'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const store = createTableExecutionStore({ source: () => undefined }), initial = { ...dashboard(32), groupsDisabled: true };
  try {
    store.syncDashboard(initial);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 0 });
    const views = initial.tabs[0].cards.map(card => store.readView('d', card.id));
    const changed = { ...initial, groups: initial.groups!.map(group => ({ ...group, value: 'B' })) };
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard(changed);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 0 });
    initial.tabs[0].cards.forEach((card, i) => {
      expect(store.readView('d', card.id)).toBe(views[i]);
      expect(store.readGroupCandidates('d', card.id)).toEqual([]);
    });
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard({ ...changed, groupsDisabled: false });
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 32 });
    initial.tabs[0].cards.forEach((card, i) => {
      expect(store.readGroupCandidates('d', card.id)).toEqual([{ key: 'pivot:filter:cat', entry: { source: 'group', groupId: 'g', transportValue: 'B' } }]);
      expect(store.readView('d', card.id).requested.model).toBe(views[i].requested.model + 1);
    });
  } finally { store.disposeDashboard('d'); }
});

it.each([
  { name: 'absent', bindings: undefined },
  { name: 'empty', bindings: [] },
  { name: 'ordinary', bindings: [{ groupId: 'g', paramName: 'symbol' }] },
])('skips group runtime-key derivation for $name pivot bindings and activates a later binding', ({ bindings }) => {
  const resolve = vi.spyOn(groups, 'resolvePivotParams'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const store = createTableExecutionStore({ source: () => undefined });
  const initial = dashboard(32);
  initial.tabs[0].cards.forEach(card => { if (bindings === undefined) delete card.bindings; else card.bindings = bindings; });
  try {
    store.syncDashboard(initial);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 0 });
    const views = initial.tabs[0].cards.map(card => store.readView('d', card.id));
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard({ ...initial, name: 'Renamed' });
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 0 });
    initial.tabs[0].cards.forEach((card, i) => {
      expect(store.readView('d', card.id)).toBe(views[i]);
      expect(store.readGroupCandidates('d', card.id)).toEqual([]);
    });
    const bound = { ...initial, tabs: initial.tabs.map(tab => ({ ...tab, cards: tab.cards.map((card, i) => i ? card : { ...card, bindings: [{ groupId: 'g', paramName: 'pivot:filter:cat' }] }) })) };
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard(bound);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 1 });
    expect(store.readGroupCandidates('d', 'w0')).toEqual([{ key: 'pivot:filter:cat', entry: { source: 'group', groupId: 'g', transportValue: 'A' } }]);
    expect(store.readView('d', 'w0').requested.model).toBe(views[0].requested.model + 1);
    initial.tabs[0].cards.slice(1).forEach((card, i) => expect(store.readView('d', card.id)).toBe(views[i + 1]));
  } finally { store.disposeDashboard('d'); }
});

it.each([8, 32])('resolves one live group baseline per existing table during metadata syncs (%i tables)', count => {
  const resolve = vi.spyOn(groups, 'resolvePivotParams'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const executor = vi.fn(() => { throw new Error('Preparation must not create a worker'); });
  const source = vi.fn(() => undefined);
  const store = createTableExecutionStore({ executor, source }), initial = dashboard(count);
  try {
    store.syncDashboard(initial);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: count, validations: count, runtimeKeys: count });
    const views = initial.tabs[0].cards.map(card => store.readView('d', card.id));
    const candidates = initial.tabs[0].cards.map(card => store.readGroupCandidates('d', card.id));
    const title = { ...initial, tabs: initial.tabs.map(tab => ({ ...tab, cards: tab.cards.map(card => ({ ...card, title: 'Renamed' })) })) };
    const moved = { ...initial, tabs: initial.tabs.map(tab => ({ ...tab, cards: tab.cards.map(card => ({ ...card, layout: { ...card.layout, x: 1 } })) })) };
    for (const next of [initial, { ...initial, name: 'Renamed dashboard' }, title, moved]) {
      resolve.mockClear(); validate.mockClear(); derive.mockClear();
      store.syncDashboard(next);
      expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: count, validations: count, runtimeKeys: count });
      initial.tabs[0].cards.forEach((card, i) => {
        expect(store.readView('d', card.id)).toBe(views[i]);
        expect(store.readGroupCandidates('d', card.id)).toBe(candidates[i]);
        expect(candidates[i]).toEqual([{ key: 'pivot:filter:cat', entry: { source: 'group', groupId: 'g', transportValue: 'A' } }]);
      });
    }
    expect(executor).not.toHaveBeenCalled(); expect(source).not.toHaveBeenCalled();
  } finally { store.disposeDashboard('d'); }
});

it('initializes newly added tables while preparing each existing live baseline only once', () => {
  const resolve = vi.spyOn(groups, 'resolvePivotParams'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const store = createTableExecutionStore({ source: () => undefined });
  try {
    store.syncDashboard(dashboard(16));
    const previous = Array.from({ length: 16 }, (_, i) => store.readView('d', `w${i}`));
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard(dashboard(32));
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: 32 });
    for (let i = 0; i < 32; i++) {
      const view = store.readView('d', `w${i}`);
      if (i < 16) expect(view).toBe(previous[i]);
      expect(view).toMatchObject({ status: 'pending', requested: { widgetId: `w${i}`, input: 0, model: 1, output: 1 } });
      expect(store.readGroupCandidates('d', `w${i}`)[0].entry.transportValue).toBe('A');
    }
  } finally { store.disposeDashboard('d'); }
});

it.each([false, true])('validates the next model without pruning empty overrides (invalid next: %s)', invalid => {
  const resolve = vi.spyOn(groups, 'resolvePivotParams'), validate = vi.spyOn(validation, 'validateTableModel'), derive = vi.spyOn(runtime, 'activeRuntimeKeys');
  const store = createTableExecutionStore({ source: () => undefined }), initial = dashboard(32);
  try {
    store.syncDashboard(initial);
    const before = initial.tabs[0].cards.map(card => store.readView('d', card.id));
    const nextModel = invalid ? { schemaVersion: 999 } : { ...analytical, categories: analytical.categories.map(category => ({ ...category, name: 'Place' })) };
    const next = { ...initial, tabs: initial.tabs.map(tab => ({ ...tab, cards: tab.cards.map(card => ({ ...card, tableDefinition: { ...card.tableDefinition!, analytical: nextModel } })) })) };
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard(next);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: invalid ? 0 : 32 });
    const changed = next.tabs[0].cards.map((card, i) => {
      const view = store.readView('d', card.id);
      expect(view.definition.analytical).toEqual(nextModel);
      expect(view.requested.model).toBe(before[i].requested.model + 1);
      expect(store.readGroupCandidates('d', card.id)).toHaveLength(invalid ? 0 : 1);
      return view;
    });
    // An undefined validated model is still a completed validation result.
    if (invalid) expect(resolve.mock.calls.every(([model]) => model === undefined)).toBe(true);
    resolve.mockClear(); validate.mockClear(); derive.mockClear();
    store.syncDashboard(next);
    expect({ resolves: resolve.mock.calls.length, validations: validate.mock.calls.length, runtimeKeys: derive.mock.calls.length }).toEqual({ resolves: 32, validations: 32, runtimeKeys: invalid ? 0 : 32 });
    next.tabs[0].cards.forEach((card, i) => expect(store.readView('d', card.id)).toBe(changed[i]));
  } finally { store.disposeDashboard('d'); }
});
