// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTableExecutionStore } from './tableExecutionStore';
import { createTableProvider } from '../lib/tableExecution/rust/providerFactory';
import { providerHandler } from '../test/tableProviderBoundary';
import { input } from '../lib/tableExecution/fixtures';
import type { ExecutionRequest } from '../lib/tableExecution/types';
import type { Dashboard, DashboardCard } from '../lib/types';

const card = (id: string, source?: string): DashboardCard => ({
  id, widgetId: 'local_table', backendId: 'builtin', params: { file: id, label: 'Data' },
  layout: { x: 0, y: 0, w: 1, h: 1 },
  ...(source ? { linkedSource: { kind: 'widget', sourceWidgetId: source } as const } : {}),
});
const cards = () => [card('root'), card('a', 'root'), card('b', 'root'), card('leaf', 'a')];
const dashboard = (value: DashboardCard[]) => ({ id: 'd', tabs: [{ id: 'tab', name: 'Tab', cards: value }] } as Dashboard);

describe.each(['typescript', 'rust'] as const)('%s source equality', engine => {
  beforeEach(() => { vi.stubEnv('DEV', true); vi.stubEnv('VITE_TABLE_ENGINE', engine); });
  afterEach(() => vi.unstubAllEnvs());

  function setup(initial: DashboardCard[], gate?: Promise<void>) {
    const requests: ExecutionRequest[] = [], acquisitions: AbortSignal[] = [];
    const store = createTableExecutionStore({
      executor: id => createTableProvider(id, engine, { workerFactory: () => {
        const worker = {
          onmessage: null as ((event: MessageEvent) => void) | null,
          onerror: null, onmessageerror: null,
          postMessage(request: ExecutionRequest) { requests.push(request); void handle(request); },
          terminate() {},
        };
        const handle = providerHandler(engine, data => worker.onmessage?.({ data } as MessageEvent));
        return worker as unknown as Worker;
      } }),
      source: source => ({ acquire: async signal => {
        acquisitions.push(signal);
        await gate;
        const dataset = structuredClone(input);
        for (const row of dataset.rows) row.values.region = source.params.file;
        return { kind: 'dataset', dataset };
      } }),
    });
    store.syncDashboard(dashboard(initial));
    for (const value of initial) store.ensureTable('d', value.id);
    const counts = () => ({
      acquisitions: acquisitions.length,
      registrations: requests.filter(request => request.kind === 'registerInput').length,
      calculations: requests.filter(request => request.kind === 'applyModel').length,
      transfers: requests.filter(request => request.kind === 'presented').length,
    });
    return { store, requests, acquisitions, counts };
  }

  it.each(['params', 'linkedSource'] as const)('retains the settled graph when only %s key order changes', async field => {
    const initial = cards(), { store, requests, acquisitions, counts } = setup(initial);
    try {
      await store.settled('d');
      expect(counts()).toEqual({ acquisitions: 1, registrations: 4, calculations: 4, transfers: 3 });
      const views = initial.map(value => store.readView('d', value.id));
      const reordered = structuredClone(initial);
      if (field === 'params') reordered[0].params = { label: 'Data', file: 'root' };
      else reordered[1].linkedSource = { sourceWidgetId: 'root', kind: 'widget' };
      expect(store.sourceMatches('d', 'leaf', reordered)).toBe(true);
      requests.length = 0; acquisitions.length = 0;
      store.syncDashboard(dashboard(reordered));
      await store.settled('d');
      expect(counts()).toEqual({ acquisitions: 0, registrations: 0, calculations: 0, transfers: 0 });
      initial.forEach((value, index) => expect(store.readView('d', value.id)).toBe(views[index]));
      const rows = await store.readExecutor('d', 'leaf')!.rows(views[3].active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
      expect(rows.rows.map(row => row.values.region)).toEqual(['root', 'root', 'root']);
    } finally { store.disposeDashboard('d'); }
  });

  it('keeps one pending acquisition alive for equivalent source params', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const initial = cards(), { store, acquisitions, counts } = setup(initial, gate);
    try {
      await vi.waitFor(() => expect(acquisitions).toHaveLength(1));
      const signal = acquisitions[0], requested = store.readView('d', 'root').requested;
      const reordered = structuredClone(initial);
      reordered[0].params = { label: 'Data', file: 'root' };
      store.syncDashboard(dashboard(reordered));
      expect(signal.aborted).toBe(false);
      expect(store.readView('d', 'root').requested).toEqual(requested);
      release(); await store.settled('d');
      expect(counts()).toEqual({ acquisitions: 1, registrations: 4, calculations: 4, transfers: 3 });
      expect(store.readView('d', 'leaf').status).toBe('ready');
    } finally { release(); await store.settled('d'); store.disposeDashboard('d'); }
  });

  it.each(['value', 'addition', 'removal', 'backend'] as const)('reacquires for a real source %s change and explicit Refresh after an equivalent sync', async change => {
    const initial = cards(), { store, requests, acquisitions, counts } = setup(initial);
    try {
      await store.settled('d');
      const next = structuredClone(initial);
      next[0].params = { label: 'Data', file: 'root' };
      store.syncDashboard(dashboard(next)); await store.settled('d');
      const previous = store.readView('d', 'leaf').active!;
      if (change === 'value') next[0].params.file = 'changed';
      else if (change === 'addition') next[0].params.symbol = 'ABC';
      else if (change === 'removal') delete next[0].params.label;
      else next[0].backendId = 'other';
      expect(store.sourceMatches('d', 'leaf', next)).toBe(false);
      requests.length = 0; acquisitions.length = 0;
      store.syncDashboard(dashboard(next)); await store.settled('d');
      expect(counts()).toEqual({ acquisitions: 1, registrations: 4, calculations: 4, transfers: 3 });
      const view = store.readView('d', 'leaf');
      expect(view.active!.input).toBeGreaterThan(previous.input);
      const rows = await store.readExecutor('d', 'leaf')!.rows(view.active!, { groupPath: [], offset: 0, limit: 10 }, new AbortController().signal);
      expect(rows.rows.map(row => row.values.region)).toEqual(change === 'value' ? ['changed', 'changed', 'changed'] : ['root', 'root', 'root']);
      requests.length = 0; acquisitions.length = 0;
      store.refresh('d', 'leaf'); await store.settled('d');
      expect(counts()).toEqual({ acquisitions: 1, registrations: 4, calculations: 4, transfers: 3 });
    } finally { store.disposeDashboard('d'); }
  });
});
