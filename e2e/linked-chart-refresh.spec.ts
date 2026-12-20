// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from '@playwright/test';
import { MOCK_URL, defaultSeed, seedApp } from './fixtures';

for (const offTab of [false, true]) {
  test(`linked chart Refresh refetches only its backend source${offTab ? ' on another tab' : ''}`, async ({ page }, info) => {
    const calls: string[] = [];
    let fresh = false;
    let deliver!: () => void;
    const heldRefresh = new Promise<void>(resolve => { deliver = resolve; });
    const definition = { name: 'Prices', description: '', endpoint: 'carry_prices', type: 'table', category: 'Test', gridData: { w: 20, h: 8 }, refetchInterval: false, params: [{ paramName: 'symbol', type: 'text', value: 'AAPL' }], data: { table: { columnsDefs: [{ field: 'strike', cellDataType: 'number' }, { field: 'iv', cellDataType: 'number' }] } } };
    await page.route(`${MOCK_URL}/widgets.json`, async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), carry_prices: definition } });
    });
    await page.route(`${MOCK_URL}/carry_prices*`, async route => {
      const url = new URL(route.request().url());
      expect(route.request().method()).toBe('GET');
      expect([...url.searchParams.keys()]).toEqual(['symbol']);
      const symbol = url.searchParams.get('symbol')!;
      expect(['AAPL', 'MSFT']).toContain(symbol);
      calls.push(symbol);
      if (fresh && symbol === 'AAPL') await heldRefresh;
      await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: [{ strike: 1, iv: fresh && symbol === 'AAPL' ? 30 : 10 }, { strike: 2, iv: fresh && symbol === 'AAPL' ? 40 : 20 }] });
    });
    const source = { id: 'root', widgetId: 'carry_prices', backendId: 'b1', title: 'Selected source', params: { symbol: 'AAPL' }, layout: { x: 0, y: 0, w: 20, h: 8 } };
    const sibling = { ...source, id: 'sibling', title: 'Unrelated source', params: { symbol: 'MSFT' }, layout: { x: 20, y: 0, w: 20, h: 8 } };
    const chart = { id: 'chart', widgetId: 'linked_chart', backendId: 'builtin', title: 'Source chart', params: {}, linkedSource: { kind: 'widget', sourceWidgetId: 'root' }, linkedChart: { type: 'surface', category: 'strike', measures: ['iv'], display: 'grouped' }, layout: { x: 0, y: 8, w: 40, h: 12 } };
    const tabs = [{ id: 't1', name: 'Main', cards: offTab ? [chart, sibling] : [source, sibling, chart] }, ...(offTab ? [{ id: 't2', name: 'Source', cards: [source] }] : [])];
    await seedApp(page, { ...defaultSeed(), 'dashboards/d1.json': JSON.stringify({ id: 'd1', name: 'Main', tabs }) });
    const card = page.locator('.widget-card').filter({ has: page.locator('header').getByText('Source chart', { exact: true }) });
    const values = () => card.locator('.js-plotly-plot').evaluate(element => (element as unknown as { data: { y: number[] }[] }).data[0].y);
    await expect.poll(values).toEqual([10, 20]);
    await expect(page.locator('.widget-card').filter({ has: page.locator('header').getByText('Unrelated source', { exact: true }) }).getByRole('table')).toBeVisible();
    const selectedBefore = calls.filter(s => s === 'AAPL').length;
    const unrelatedBefore = calls.filter(s => s === 'MSFT').length;
    expect(selectedBefore).toBeGreaterThan(0);
    expect(unrelatedBefore).toBeGreaterThan(0);
    fresh = true;
    try {
      await card.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect.poll(() => calls.filter(s => s === 'AAPL').length).toBe(selectedBefore + 1);
      await expect(card.getByRole('status').filter({ hasText: /^Updating chart — showing completed data \(stale\)\.$/ })).toBeVisible();
      expect(await values()).toEqual([10, 20]);
    } finally { deliver(); }
    await expect.poll(values).toEqual([30, 40]);
    await expect(card.getByRole('status').filter({ hasText: /^Updating chart — showing completed data \(stale\)\.$/ })).toHaveCount(0);
    expect(calls.filter(s => s === 'MSFT')).toHaveLength(unrelatedBefore);
    await info.attach('backend-requests', { body: JSON.stringify({ selectedBefore, unrelatedBefore, calls }), contentType: 'application/json' });
    await info.attach('refreshed-source-chart', { body: await card.screenshot(), contentType: 'image/png' });
  });
}
