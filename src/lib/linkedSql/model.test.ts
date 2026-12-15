// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { validateGraph } from '../widgetData/graph';
import { acquisitionConfiguration, linkedSourceAncestry } from '../widgetData/sources';
import { cardSourceIdentity } from '../cardSourceIdentity';
import { isBackendTable, isWorkerTableProducer } from '../tableExecution/eligibility';
import { LINKED_CHART_ID, LINKED_METRIC_ID, LOCAL_TABLE_ID } from '../builtins';
import { parentIds, validateDefinition } from './model';
import { sqlCard, valuationDefinition } from './fixtures';

const definition = valuationDefinition;
const [lots, quotes, profiles] = definition.sources;

it('allEdges', () => {
  const caseDuplicate = { ...definition, sources: [lots, { ...quotes, alias: 'HOLDINGS' }] };
  expect(parentIds(sqlCard)).toEqual(['lots', 'quotes', 'profiles']);
  expect(() => validateGraph([{ id: 'x', sources: ['a', 'y'] }, { id: 'a' }, { id: 'y', source: 'x' }])).toThrow(/cycle/i);
  expect(() => validateDefinition(caseDuplicate, false)).toThrow(/alias/i);
});

it('rejects ambiguous bindings and accepts repair markers only locally', () => {
  expect(validateDefinition(definition, false)).toEqual(definition);
  for (const alias of ['a.b', '_internal', 'select', 'JOIN', 'Main', 'pg_catalog', 'information_schema', 'duckdb_tables', '2bad']) {
    expect(() => validateDefinition({ ...definition, sources: [{ ...lots, alias }] }, false)).toThrow(/alias/i);
  }
  for (const sources of [[], [lots, { ...lots, alias: 'another' }], [{ ...lots, missing: true }], [{ alias: 'a', sourceWidgetId: '' }]]) {
    expect(() => validateDefinition({ ...definition, sources }, true)).toThrow();
  }
  const broken = { ...definition, sources: [lots, { alias: 'prices', missing: true }] };
  expect(validateDefinition(broken, true)).toEqual(broken);
  expect(() => validateDefinition(broken, false)).toThrow();
  expect(() => validateDefinition({ ...definition, version: 2 }, true)).toThrow();
});

it('includes the SQL text and each edge in both identities', () => {
  for (const linkedSql of [{ ...definition, sql: 'SELECT * FROM prices' }, { ...definition, sources: [lots, quotes, { ...profiles, alias: 'firms' }] }]) {
    const changed = { ...sqlCard, linkedSql };
    expect(cardSourceIdentity(changed)).not.toBe(cardSourceIdentity(sqlCard));
    expect(acquisitionConfiguration(changed)).not.toEqual(acquisitionConfiguration(sqlCard));
  }
});

it('checks every branch for missing, non-table and cyclic parents', () => {
  const roots = ['lots', 'quotes', 'profiles'].map(id => ({ ...sqlCard, id, widgetId: LOCAL_TABLE_ID, linkedSql: undefined }));
  const dashboard = { id: 'd', name: 'd', tabs: [{ id: 't', name: 't', cards: [sqlCard, ...roots] }] };
  expect(isBackendTable(sqlCard)).toBe(false);
  expect(isWorkerTableProducer(sqlCard)).toBe(true);
  expect(linkedSourceAncestry(dashboard, 'child', sqlCard.id)).toEqual([sqlCard.id, 'lots', 'quotes', 'profiles']);
  expect(linkedSourceAncestry(dashboard, 'quotes', sqlCard.id)).toBeUndefined();
  for (const widgetId of [LINKED_CHART_ID, LINKED_METRIC_ID]) {
    roots[2].widgetId = widgetId;
    expect(linkedSourceAncestry(dashboard, 'child', sqlCard.id)).toBeUndefined();
  }
  dashboard.tabs[0].cards.pop();
  expect(linkedSourceAncestry(dashboard, 'child', sqlCard.id)).toBeUndefined();
});

it('refuses combined acquisition and self-links', () => {
  for (const card of [{ ...sqlCard, backendId: 'foreign' }, { ...sqlCard, id: 'profiles' },
    { ...sqlCard, linkedSource: { kind: 'widget' as const, sourceWidgetId: 'lots' } }]) {
    expect(() => parentIds(card)).toThrow();
    expect(isWorkerTableProducer(card)).toBe(false);
  }
});

it('rejects a linked chart without chart settings and duplicate dashboard identities', () => {
  const root = { ...sqlCard, linkedSql: undefined, widgetId: LOCAL_TABLE_ID, id: 'root' };
  const chart = { ...root, widgetId: LINKED_CHART_ID, id: 'chart', linkedSource: { kind: 'widget' as const, sourceWidgetId: 'root' } };
  const dashboard = { id: 'd', name: 'd', tabs: [{ id: 't', name: 't', cards: [root, chart] }] };
  expect(linkedSourceAncestry(dashboard, 'child', 'chart')).toBeUndefined();
  dashboard.tabs[0].cards.push({ ...root });
  expect(linkedSourceAncestry(dashboard, 'child', 'root')).toBeUndefined();
});

it.each(['ExClUdE', 'UnBoUnDeD', 'ExTrAcT'])('rejects DuckDB keyword %s as an alias', alias => {
  expect(() => validateDefinition({ ...definition, sources: [{ ...lots, alias }] }, false)).toThrow(/alias/i);
});

it('allows the default source binding despite its keyword status', () => {
  const draft = { version: 1, sources: [{ alias: 'source', sourceWidgetId: 'lots' }], sql: 'SELECT * FROM source.presented' };
  expect(validateDefinition(draft, false)).toEqual(draft);
});
