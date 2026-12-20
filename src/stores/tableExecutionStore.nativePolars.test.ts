// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it, vi } from 'vitest';
import { createTableExecutionStore } from './tableExecutionStore';
import { createWorkerHandler } from '../lib/tableExecution/table.worker';
import { input } from '../lib/tableExecution/fixtures';
import type { DashboardCard } from '../lib/types';

it('isolates same-ID native pivots, invalidates only their own sources and releases each worker', async () => {
  const native = vi.fn(async () => new Int32Array([2, 30, 0, 0, 1, 1, 90, 0, 2]).buffer);
  const live = new Set<Boundary>();
  class Boundary {
    onmessage?: (event: MessageEvent) => void;
    handler;
    constructor(_: URL, options: WorkerOptions) {
      live.add(this);
      this.handler = createWorkerHandler(data => this.onmessage?.({ data } as MessageEvent), {
        nativeAggregate: options.name === 'bdobb-native-polars' ? native : undefined,
      });
    }
    addEventListener() {}
    postMessage(data: unknown) { void this.handler(data); }
    terminate() { live.delete(this); }
  }
  vi.stubGlobal('Worker', Boundary);
  const root: DashboardCard = { id: 'root', widgetId: 'local_table', backendId: 'builtin', params: { file: 'source' }, layout: { x: 0, y: 0, w: 1, h: 1 } };
  const child: DashboardCard = { ...root, id: 'child', linkedSource: { kind: 'widget', sourceWidgetId: 'root' },
    table: { pivot: { enabled: true, grouping: ['region'], split: [], aggregationFns: { revenue: 'sum' } } } };
  const store = createTableExecutionStore({
    engine: 'polars',
    source: () => ({ acquire: async () => ({ kind: 'dataset', dataset: structuredClone(input) }) }),
  });
  const acquire = (id: string) => store.acquireDashboard({ id, name: id, tabs: [{ id: 't', name: 't', cards: [root, child] }] });
  const a = acquire('a'), b = acquire('b');
  try {
    await Promise.all([store.settled('a'), store.settled('b')]);
    expect(native).toHaveBeenCalledTimes(2);
    const previous = store.readView('b', 'child');
    const revision = store.readView('a', 'child').active!;
    expect(previous.status).toBe('ready');
    store.refresh('a', 'root');
    await store.settled('a');
    expect(store.readView('a', 'child').active?.output).toBe(revision.output + 1);
    expect(store.readView('b', 'child')).toBe(previous);
    expect(native).toHaveBeenCalledTimes(3);
    expect(live.size).toBe(4);
    a();
    await Promise.resolve();
    expect(live.size).toBe(2);
    expect(store.readView('b', 'child').status).toBe('ready');
    b();
    await Promise.resolve();
    expect(live.size).toBe(0);
  } finally {
    a(); b();
    vi.unstubAllGlobals();
  }
});

it('keeps full source rows out of linked workers across a filter and a no-op', async () => {
  const core = await import('@tauri-apps/api/core');
  const registrations: number[] = [];
  class Boundary {
    onmessage?: (event: MessageEvent) => void;
    handler = createWorkerHandler((data) => this.onmessage?.({ data } as MessageEvent));
    postMessage(data: { kind: string; input: { rows: unknown[] } }) {
      if (data.kind === 'registerInput') registrations.push(data.input.rows.length);
      void this.handler(data);
    }
    terminate() {}
  }
  const calls: string[] = [];
  const invoke = vi.mocked(core.invoke).mockImplementation(async (_cmd, args) => {
    const r = (args as { request: { op: string; filter?: { min: string } } }).request;
    calls.push(r.op);
    const row = ['r0', ['10', 'A'], 1],
      b = ['r2', ['90', 'B'], 1];
    switch (r.op) {
      case 'begin':
        return 'handle';
      case 'append':
      case 'finish':
        return 3;
      case 'count':
        return r.filter ? 1 : 3;
      case 'page':
        return [row];
      case 'aggregate':
        return r.filter
          ? { cells: [b], totals: [b] }
          : { cells: [['r0', ['30', 'A'], 2], b], totals: [['r0', ['120', 'A'], 3]] };
    }
  });
  vi.stubGlobal('Worker', Boundary);
  vi.stubEnv('VITE_NATIVE_ROWS', '1');
  const root: DashboardCard = {
    id: 'root',
    widgetId: 'local_table',
    backendId: 'builtin',
    params: { file: 'source' },
    layout: { x: 0, y: 0, w: 1, h: 1 },
  };
  const child: DashboardCard = {
    ...root,
    id: 'child',
    linkedSource: { kind: 'widget', sourceWidgetId: 'root' },
    table: {
      pivot: {
        enabled: true,
        grouping: ['region'],
        split: [],
        aggregationFns: { revenue: 'sum' },
        keyEncoding: 'typed-v1',
        expanded: {},
      },
    },
  };
  const dataset = {
    ...input,
    columns: input.columns.slice(0, 2),
    rows: input.rows.map(({ id, values: { region, revenue } }) => ({ id, values: { region, revenue } })),
  };
  const store = createTableExecutionStore({
    engine: 'polars',
    source: () => ({ acquire: async () => ({ kind: 'dataset', dataset }) }),
  });
  const release = store.acquireDashboard({
    id: 'd',
    name: 'd',
    tabs: [{ id: 't', name: 't', cards: [root, child] }],
  });
  try {
    await store.settled('d');
    for (const cut of [false, true, true, false]) {
      store.updateDefinition(
        'd',
        'root',
        { search: '', table: cut ? { columnFilters: [{ id: 'revenue', value: { min: 50 } }] } : {} },
        { kind: 'none' },
      );
      await store.settled('d');
      const view = store.readView('d', 'child');
      expect(view.status, view.error).toBe('ready');
      expect(view.ready!.topLevelCount).toBe(cut ? 1 : 2);
      const totals = await store.readExecutor('d', 'child')!.totals(view.active!, new AbortController().signal);
      expect(totals.values.revenue).toBe(cut ? 90 : 120);
    }
    expect(registrations).toEqual([1, 2, 1, 2]);
    expect(calls.filter((op) => op === 'aggregate')).toHaveLength(3);
    release();
    await Promise.resolve();
    expect(calls.at(-1)).toBe('release');
  } finally {
    release();
    invoke.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
vi.mock('@tauri-apps/api/core', { spy: true });
