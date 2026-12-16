// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it, vi } from 'vitest';
import { companies, holdings, prices, sqlCard, valuationDefinition } from './fixtures';
import { backendScope, tagBackendResult, commitReview, deriveAuthority, grant, onRevoke, requireAccess, revoke, revokeAll } from './trust';
import type { DashboardCard } from '../types';
import { LOCAL_TABLE_ID } from '../builtins';
import { createTableExecutionStore } from '../../stores/tableExecutionStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { createWorkerExecutor } from '../tableExecution/workerClient';
import { createWorkerHandler } from '../tableExecution/table.worker';
import type { ExecutionRequest } from '../tableExecution/types';
import { backend, widget } from '../../test/fixtures';
import { useBackendsStore } from '../../stores/backendsStore';
import { useWidgetRegistryStore } from '../../stores/widgetRegistryStore';

const inputs = [holdings, prices, companies];
const cards: DashboardCard[] = inputs.map(input => ({
  ...sqlCard, id: input.provenance.sourceWidgetId, widgetId: LOCAL_TABLE_ID,
  linkedSql: undefined, params: { file: input.provenance.sourceWidgetId },
}));
let denied = '';
const authority = () => deriveAuthority('d', sqlCard.id, valuationDefinition, false, cards, card => {
  const data = inputs.find(input => input.provenance.sourceWidgetId === card.id)!;
  return { columns: data.columns, complete: data.completeness.kind === 'complete',
    canRead: field => field !== denied };
});
afterEach(() => { denied = ''; revokeAll(); });

it('revokedHiddenField', async () => {
  const imported = authority(), viewer = { ...imported, viewer: true };
  expect(()=>grant(viewer)).toThrow();
  expect(()=>requireAccess(imported)).toThrow();
  grant(imported);
  const generation = requireAccess(viewer);
  const afterRevocation = { visibleRows: holdings.rows, descendantExports: prices.rows };
  const job = new AbortController();
  const stop = onRevoke('d', (_, generations) => {
    if (!generations.has(generation)) return;
    job.abort();
    afterRevocation.visibleRows = [];
    afterRevocation.descendantExports = [];
  });
  const preview = Promise.resolve().then(() => {
    if (requireAccess(authority()) === generation) afterRevocation.visibleRows = companies.rows;
  });
  denied = 'sector'; // not displayed by the holdings table
  expect(() => requireAccess(authority())).toThrow();
  expect(job.signal.aborted).toBe(true);
  denied = '';
  grant(authority());
  await preview;
  expect(afterRevocation.visibleRows).toEqual([]);
  expect(afterRevocation.descendantExports).toEqual([]);
  stop();
});

it('binds reviews to source identities, dashboard lifetime and SQL', () => {
  const a = authority();
  grant(a);
  const token = requireAccess(a);
  expect(() => requireAccess({ ...a, dashboardId: 'other' })).toThrow();
  expect(() => requireAccess({ ...a, definition: { ...a.definition, sql: 'select 1' } })).toThrow();
  expect(() => requireAccess({ ...a, upstreamIdentities: ['changed'] })).toThrow();
  expect(requireAccess(authority())).toBe(token);
  revoke('lots', 'd');
  expect(() => requireAccess(a)).toThrow();
  grant(a);
  expect(requireAccess(a)).not.toBe(token);
});


class WorkerBoundary {
  onmessage: ((e: MessageEvent) => void) | null = null;
  handler = createWorkerHandler(data => this.onmessage?.({ data } as MessageEvent));
  postMessage(data: ExecutionRequest) { void this.handler(data); }
  terminate() {}
}

it('purges active executors, ordinary descendants and stale views on a live ACL change', async () => {
  let changed = () => {};
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: card => ({ acquire: async () => ({ kind: 'dataset',
      dataset: structuredClone(inputs.find(data => data.provenance.sourceWidgetId === card.id) ?? holdings) }) }),
    sqlAccess: {
      canRead: (_, card, field) => card.id !== 'lots' || field !== denied,
      subscribe: listener => { changed = listener; return () => {}; },
    },
  });
  // Stage an existing table and its ordinary child before reviewing a draft for that ID.
  const target = { ...cards[0], id: sqlCard.id };
  const child = { ...target, id: 'child', linkedSource: { kind: 'widget' as const, sourceWidgetId: target.id } };
  const release = store.acquireDashboard({ id: 'd', name: 'QA', tabs: [{ id: 't', name: 'T', cards: [
    { ...cards[0], table: { hidden: ['sector'] } }, ...cards.slice(1), target, child,
  ] }] });
  await store.settled('d');
  expect(store.readView('d', 'child').status).toBe('ready');
  store.grantSql('d', target.id, valuationDefinition);
  const live = () => store.sqlAuthority('d', target.id, valuationDefinition);
  commitReview(live());
  const token = requireAccess(live());
  store.refresh('d', 'lots');
  await store.settled('d');
  expect(requireAccess(live())).toBe(token);
  store.refresh('d', target.id);
  expect(store.readView('d', target.id).stale).toBe(true);
  denied = 'sector';
  changed();
  await store.settled('d');
  for (const id of [target.id, 'child']) {
    expect(store.readView('d', id)).toMatchObject({ status: 'blocked', stale: false, ready: undefined, active: undefined });
    expect(store.readExecutor('d', id)).toBeUndefined();
  }
  expect(store.readView('d', 'quotes').status).toBe('ready');
  denied = '';
  expect(() => requireAccess(live())).toThrow();
  store.grantSql('d', target.id, valuationDefinition);
  useWorkspaceStore.getState().signOut('qa');
  expect(() => requireAccess(live())).toThrow();
  release();
});


it('accepts complete backend inputs only within their authorized session', async () => {
  const previous = useWidgetRegistryStore.getState().widgets;
  const card = { ...cards[0], backendId: 'b1', widgetId: 'positions', params: {} };
  useWidgetRegistryStore.setState({ widgets: [{ id: card.widgetId, backendId: card.backendId, type: 'table', name: 'Positions', endpoint: '', params: [] } as never] });
  const store = createTableExecutionStore({
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
  });
  try {
    store.syncDashboard({ id: 'd', name: 'QA', tabs: [{ id: 't', name: 'T', cards: [card] }] });
    const definition = { ...valuationDefinition, sources: [valuationDefinition.sources[0]], sql: 'select * from holdings' };
    const review = () => store.grantSql('d', sqlCard.id, definition);
    const rows = holdings.rows.map(r => r.values);
    store.setBackendRows(store.beginBackendRequest('d', card), rows);
    store.ensureTable('d', card.id);
    await store.settled('d');
    expect(review).toThrow();
    const requestSession = backendScope(card.backendId);
    const snapshot = { rows, completeness: 'complete', receipt: { date: '2026-12-15' } };
    store.setBackendRows(store.beginBackendRequest('d', card), snapshot);
    await store.settled('d');
    expect(review).toThrow();
    const response = structuredClone(snapshot);
    tagBackendResult(response, requestSession);
    const ticket = store.beginBackendRequest('d', card, undefined, undefined, requestSession);
    store.setBackendRows(ticket, response);
    await store.settled('d');
    expect(review).not.toThrow();
    useWorkspaceStore.getState().signOut('qa');
    expect(review).toThrow();
    const late = structuredClone(snapshot);
    tagBackendResult(late, requestSession);
    store.setBackendRows(ticket, late);
    await store.settled('d');
    expect(review).toThrow();
    const fresh = structuredClone(snapshot);
    tagBackendResult(fresh, backendScope(card.backendId));
    store.setBackendRows(store.beginBackendRequest('d', card), fresh);
    await store.settled('d');
    expect(review).not.toThrow();
  } finally {
    store.disposeDashboard('d');
    useWidgetRegistryStore.setState({ widgets: previous });
  }
});

it('retires superseded draft reviews and transitive consumers only upon commit', () => {
  const a = authority();
  const draft = { ...a, definition: { ...valuationDefinition, sql: 'select * from prices' } };
  const child = { ...a, cardId: 'child', dependencies: ['valuation'] };
  grant(a);
  grant(child);
  grant(draft);
  const token = requireAccess(draft);
  expect(requireAccess(a)).toBeGreaterThan(0);
  commitReview(draft);
  expect(requireAccess(draft)).toBe(token);
  expect(() => requireAccess(a)).toThrow();
  expect(() => requireAccess(child)).toThrow();
});

it('isolates draft-only loss from the published generation and its consumers', () => {
  const draft = authority();
  const applied = deriveAuthority('d', sqlCard.id, {
    ...valuationDefinition, sql: 'select * from holdings', sources: [valuationDefinition.sources[0]],
  }, false, cards, () => ({ complete: true, columns: holdings.columns, canRead: () => true }));
  grant(applied);
  commitReview(applied);
  const child = { ...applied, cardId: 'consumer', dependencies: ['valuation'] };
  grant(child);
  const published = requireAccess(applied), downstream = requireAccess(child);
  expect(() => requireAccess({ ...draft, canReadAll: false })).toThrow();
  expect(requireAccess(applied)).toBe(published);
  grant(draft);
  const preview = requireAccess(draft);
  const purged: string[] = [], cancelled: number[] = [];
  const stop = onRevoke('d', (ids, tokens) => {
    purged.push(...ids);
    cancelled.push(...tokens);
  });
  try {
    revoke('quotes', 'd');
    expect(cancelled).toEqual([preview]);
    expect(purged).toEqual([]);
    expect(() => requireAccess(draft)).toThrow();
    expect(requireAccess(applied)).toBe(published);
    expect(requireAccess(child)).toBe(downstream);
    const independent = deriveAuthority('d', sqlCard.id, {
      ...valuationDefinition, sql: 'select * from prices', sources: [valuationDefinition.sources[1]],
    }, false, cards, () => ({ complete: true, columns: prices.columns, canRead: () => true }));
    grant(independent);
    const independentToken = requireAccess(independent);
    revoke('lots', 'd');
    expect(requireAccess(independent)).toBe(independentToken);
    expect(purged).toContain('valuation');
    expect(() => requireAccess(child)).toThrow();
  } finally { stop(); }
});

it('invalidates all dashboards before sign-out notifications and isolates a failing listener', () => {
  const first = authority(), other = { ...first, dashboardId: 'other' };
  grant(first);
  grant(other);
  const seen: string[] = [];
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stops = [
    onRevoke('d', () => {
      try { requireAccess(other); seen.push('still trusted'); } catch { seen.push('invalidated'); }
      throw new Error('private detail');
    }),
    onRevoke('d', () => seen.push('same')),
    onRevoke('other', () => seen.push('other')),
  ];
  try {
    useWorkspaceStore.getState().signOut('qa');
    expect(seen).toEqual(['invalidated', 'same', 'other']);
    expect(report).toHaveBeenCalledWith('SQL_REVOCATION_LISTENER_FAILED');
    expect(() => requireAccess(first)).toThrow();
    expect(() => requireAccess(other)).toThrow();
  } finally {
    for (const stop of stops) stop();
    report.mockRestore();
  }
});


it.each(['credential', 'url', 'remove'] as const)('expires off-tab SQL, previews and descendants on backend %s changes', async change => {
  const previous = useBackendsStore.getState(), registry = useWidgetRegistryStore.getState();
  const provider = backend({ headerName: 'X-Test', headerValue: 'synthetic-A' });
  const remote = { ...cards[0], backendId: provider.id, widgetId: 'positions', params: {} };
  const query = { version: 1 as const, sources: [{ alias: 'items', sourceWidgetId: remote.id }], sql: 'SELECT * FROM items' };
  const target = { ...sqlCard, linkedSql: query };
  const child = { ...sqlCard, id: 'child', linkedSql: undefined, linkedSource: { kind: 'widget' as const, sourceWidgetId: target.id } };
  const widgets = [widget({ id: remote.widgetId, backendId: remote.backendId, type: 'table', params: [] })];
  useBackendsStore.setState({ backends: [provider], refresh: async () => {} });
  useWidgetRegistryStore.setState({ widgets });
  const store = createTableExecutionStore({
    sqlExecutor: { async run() { return structuredClone(holdings); } },
    executor: id => createWorkerExecutor(id, () => new WorkerBoundary() as unknown as Worker),
    source: card => card.id === cards[1].id ? { acquire: async () => ({ kind: 'dataset', dataset: structuredClone(prices) }) } : undefined,
  });
  const snapshot = () => ({ rows: holdings.rows.map(r => r.values), completeness: 'complete', receipt: { as_of: '2026-12-15' } });
  const deliver = (request: ReturnType<typeof backendScope>) => {
    const response = snapshot();
    tagBackendResult(response, request);
    store.setBackendRows(store.beginBackendRequest('d', remote, undefined, undefined, request), response);
  };
  try {
    store.acquireDashboard({ id: 'd', name: 'QA', tabs: [
      { id: 't', name: 'Report', cards: [target, child, cards[1]] },
      { id: 'u', name: 'Off tab', cards: [remote] },
    ] });
    const old = backendScope(provider.id);
    deliver(old);
    await store.settled('d');
    const approve = () => store.grantSql('d', target.id, query);
    approve();
    store.ensureTable('d', target.id);
    await store.settled('d');
    expect(store.readView('d', child.id).status).toBe('ready');
    const preview = await store.prepareSql('d', target.id, query, true, new AbortController().signal);
    const auth = store.sqlAuthority('d', target.id, query);
    expect(JSON.stringify(auth)).not.toContain('synthetic-A');
    const token = requireAccess(auth);
    await useBackendsStore.getState().updateBackend(provider.id, { name: 'Renamed', askOnStartup: true, headerValue: undefined });
    expect(requireAccess(store.sqlAuthority('d', target.id, query))).toBe(token);
    expect(preview.isCurrent()).toBe(true);
    const output = store.readExecutor('d', target.id)!;
    const revision = store.readView('d', target.id).active!;
    if (change === 'credential') await useBackendsStore.getState().setCredential(provider.id, 'X-Test', 'synthetic-B', false);
    if (change === 'url') await useBackendsStore.getState().updateBackend(provider.id, { baseUrl: 'https://next.invalid' });
    if (change === 'remove') await useBackendsStore.getState().removeBackend(provider.id);
    expect(preview.isCurrent()).toBe(false);
    preview.dispose();
    expect(() => requireAccess(auth)).toThrow();
    for (const id of [remote.id, target.id, child.id]) {
      expect(store.readView('d', id).active).toBeUndefined();
      expect(store.readExecutor('d', id)).toBeUndefined();
    }
    await expect(output.rows(revision, { offset: 0, limit: 1, groupPath: [] }, new AbortController().signal)).rejects.toThrow();
    expect(store.readView('d', cards[1].id).status).toBe('ready');
    useBackendsStore.setState({ backends: [provider] });
    useWidgetRegistryStore.setState({ widgets });
    deliver(old);
    await store.settled('d');
    expect(approve).toThrow();
    expect(store.readView('d', remote.id).active).toBeUndefined();
    deliver(backendScope(provider.id));
    await store.settled('d');
    expect(store.readView('d', remote.id).status).toBe('ready');
    expect(() => requireAccess(store.sqlAuthority('d', target.id, query))).toThrow();
    expect(approve).not.toThrow();
  } finally {
    store.disposeDashboard('d');
    useBackendsStore.setState(previous);
    useWidgetRegistryStore.setState(registry);
  }
});
