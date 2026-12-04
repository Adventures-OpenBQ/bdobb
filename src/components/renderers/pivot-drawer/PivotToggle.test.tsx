// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PivotToggle } from './PivotToggle';
import { tableExecutionStore, type ViewState } from '../../../stores/tableExecutionStore';
import { clearDrawerDashboard, getDrawerState } from '../../../stores/pivotDrawerStore';
import * as validation from '../../../lib/tableModel/validation';
import type { TableModelV1 } from '../../../lib/tableModel/types';
import type { TableDefinition } from '../../../lib/tableExecution/types';

const model = (enabled: boolean): TableModelV1 => ({ schemaVersion: 1, enabled, params: { promotePage: false, filters: [] }, categories: [], measures: [], formulas: [], layout: { rows: [], columns: [], values: [] }, checklists: [], resultFilters: [], subtotals: { grandTotal: false, groups: false } });
const legacy = (enabled: boolean): TableDefinition['table'] => ({ pivot: { enabled, grouping: [], split: [], aggregationFns: {} } });
afterEach(() => { cleanup(); clearDrawerDashboard('toggle-model'); vi.restoreAllMocks(); });
function fixture(raw: unknown = model(true), table: TableDefinition['table'] = {}) {
 const revision = { widgetId: 'w', input: 1, model: 1, output: 1 };
 let view: ViewState = { status: 'ready', requested: revision, active: revision, definition: { table, search: '', analytical: raw }, selection: { kind: 'none' }, stale: false };
 const listeners = new Set<() => void>();
 vi.spyOn(tableExecutionStore, 'readView').mockImplementation(() => view);
 vi.spyOn(tableExecutionStore, 'subscribeView').mockImplementation((_d, _w, listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; });
 return {
  revisionOnly: () => { const next = { ...revision, output: 2 }; view = { ...view, active: next, requested: next }; listeners.forEach(listener => listener()); },
  replace: (analytical: unknown, table: TableDefinition['table'] = {}) => { view = { ...view, status: 'updating', stale: true, requested: { ...view.requested, model: view.requested.model + 1, output: view.requested.output + 1 }, definition: { ...view.definition, analytical, table } }; listeners.forEach(listener => listener()); },
  active: () => view.active,
 };
}
const button = () => screen.getByRole('button', { name: 'Pivot' });
it('reuses validation through real button clicks, parent renders and revision-only publication', () => {
 const state = fixture(), validate = vi.spyOn(validation, 'validateTableModel');
 const { rerender } = render(<PivotToggle dashboardId="toggle-model" widgetId="w" />);
 expect(button()).toHaveAttribute('data-pivot', 'on');
 fireEvent.click(button()); expect(button()).toHaveAttribute('aria-expanded', 'true');
 expect(getDrawerState('toggle-model', 'w').open).toBe(true);
 fireEvent.click(button()); expect(button()).toHaveAttribute('aria-expanded', 'false');
 rerender(<PivotToggle dashboardId="toggle-model" widgetId="w" />);
 rerender(<PivotToggle dashboardId="toggle-model" widgetId="w" />);
 act(() => state.revisionOnly());
 expect(button()).toHaveAttribute('data-pivot', 'on');
 expect(validate).toHaveBeenCalledTimes(1);
});
it('updates colour from pending intent while the active result stays old and recovers from invalid intent', () => {
 const state = fixture(model(false)); render(<PivotToggle dashboardId="toggle-model" widgetId="w" />);
 expect(button()).toHaveAttribute('data-pivot', 'off'); const active = state.active();
 act(() => state.replace(model(true)));
 expect(state.active()).toBe(active); expect(button()).toHaveAttribute('data-pivot', 'on');
 act(() => state.replace({ schemaVersion: 999, enabled: true }, legacy(true)));
 expect(button()).toHaveAttribute('data-pivot', 'off');
 act(() => state.replace(model(true))); expect(button()).toHaveAttribute('data-pivot', 'on');
 act(() => state.replace(model(false))); expect(button()).toHaveAttribute('data-pivot', 'off');
});
it('keeps legacy Pivot fallback live while analytical intent stays undefined', () => {
 const state = fixture(undefined); act(() => state.replace(undefined, legacy(true)));
 render(<PivotToggle dashboardId="toggle-model" widgetId="w" />); expect(button()).toHaveAttribute('data-pivot', 'on');
 act(() => state.replace(undefined, legacy(false)));
 expect(button()).toHaveAttribute('data-pivot', 'off');
});
