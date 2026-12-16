// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, expect, it } from 'vitest';
import { saveDashboard, loadDashboard } from '../dashboardsFile';
import { card as makeCard } from '../../test/fixtures';
import { statementStyle } from "../pivotPresentation/policy";
import { __reset, __seed, __read } from '../../test/memfs';
import { __resetJsonStoreForTests } from '../jsonStore';
import type { Dashboard, DashboardCard } from '../types';
beforeEach(() => { __reset(); __resetJsonStoreForTests(); });
it('reopens saved Statement folds alongside the existing worker definition', async () => {
  const card = { id: 'c', widgetId: 'local_table', backendId: 'builtin', params: { file: 'cash.csv' }, layout: { x: 0, y: 0, w: 10, h: 10 }, view: 'statement', statement: { collapsed: ['Investing'] }, tableDefinition: { table: {}, search: '' } } as unknown as DashboardCard;
  const dashboard: Dashboard = { id: 'd', name: 'Cash flow', tabs: [{ id: 't', name: 'Statement', cards: [card] }] };
  await saveDashboard(dashboard);
  expect((await loadDashboard('d'))?.tabs[0].cards[0]).toMatchObject({ view: 'statement', statement: { collapsed: ['Investing'] }, tableDefinition: { table: {}, search: '' } });
});

it('drops malformed local styles independently on read and write', async () => {
  const card = {id:'c',widgetId:'local_table',backendId:'builtin',params:{},layout:{x:0,y:0,w:1,h:1},
    pivotPresentation:{statement:statementStyle,pivot:{bold:true},unknown:statementStyle}};
  const dashboard = {id:'d',name:'D',tabs:[{id:'t',name:'T',cards:[card]}]};
  __seed('dashboards/d.json', JSON.stringify(dashboard));
  expect((await loadDashboard('d'))?.tabs[0].cards[0].pivotPresentation).toEqual({statement:statementStyle});
  await saveDashboard(dashboard as unknown as Dashboard);
  expect(JSON.parse(__read('dashboards/d.json')!).tabs[0].cards[0].pivotPresentation).toEqual({statement:statementStyle});
  expect((await loadDashboard('d'))?.tabs[0].cards[0].pivotPresentation).toEqual({statement:statementStyle});
});

it('preserves each card’s compact row setting when saving and reopening a dashboard', async () => {
  const cards = [
    makeCard({ id: 'matrix', compactRows: true }),
    makeCard({ id: 'prices', compactRows: false }),
    makeCard({ id: 'default' }),
  ];
  await saveDashboard({ id: 'sectors', name: 'Sectors', tabs: [{ id: 't', name: 'Returns', cards }] });
  const reopened = await loadDashboard('sectors');
  expect(reopened?.tabs[0].cards.map(card => card.compactRows)).toEqual([true, false, undefined]);
});
