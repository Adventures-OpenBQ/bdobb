// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { dashboardSeed, seedApp, type SeedCard } from '../fixtures';

/**
 * A stand-in for Libre Terminal's data service, answering from recordings.
 *
 * The statement rows are the files under src/lib/statementModel/fixtures/libre,
 * each one request's answer, unedited. The widget entries are what Libre
 * Terminal 1.2.0 served in /widgets.json for its three Yahoo Finance statement
 * widgets on 2026-11-30, with their column declarations left out (the Statement
 * view reads the rows). The service's behaviour is as observed on that release:
 *
 *   - one symbol per request: a list, or a symbol it does not know, gets
 *     HTTP 200 with no rows;
 *   - no fiscal-year-end lookup: that route is a 404.
 */
export const libreOrigin = 'http://127.0.0.1:17941';
export const libreBackendId = 'libre';
export type LibreStatement = 'income' | 'balance' | 'cash';
export const libreWidgetId = (statement: LibreStatement) => `equity_fundamental_${statement}_yfinance_obb`;
const route = (statement: LibreStatement) => `/api/v1/equity/fundamental/${statement}`;

const NAMES: Record<LibreStatement, [name: string, description: string]> = {
  income: ['Income', 'Get the income statement for a given company.'],
  balance: ['Balance', 'Get the balance sheet for a given company.'],
  cash: ['Cash', 'Get the cash flow statement for a given company.'],
};

function widgets() {
  const text = (paramName: string, label: string, description: string, optional: boolean) =>
    ({ label, description, optional, type: 'text', value: null, show: true, paramName });
  return Object.fromEntries((Object.keys(NAMES) as LibreStatement[]).map((statement) => [libreWidgetId(statement), {
    name: NAMES[statement][0], description: NAMES[statement][1], category: 'Equity', subCategory: 'Fundamental Analysis', type: 'table',
    widgetId: libreWidgetId(statement), source: ['yFinance'], endpoint: route(statement), runButton: false, gridData: { w: 40, h: 15 },
    params: [
      text('symbol', 'Symbol', 'Symbol to get data for.', false),
      // The cash flow widget declares no limit.
      ...(statement === 'cash' ? [] : [{ label: 'Limit', description: 'The number of data entries to return.', optional: true, type: 'number', value: null, show: true, paramName: 'limit' }]),
      { ...text('period', 'Period', 'Time period of the data to return.', true), value: 'annual', options: [{ label: 'annual', value: 'annual' }, { label: 'quarter', value: 'quarter' }] },
      { paramName: 'provider', value: 'yfinance', show: false },
    ],
    data: { dataKey: 'results', table: { showAll: true, enableFormulas: true, enableAdvanced: true } },
  }]));
}

const recordings = fileURLToPath(new URL('../../src/lib/statementModel/fixtures/libre/', import.meta.url));
function recorded(symbol: string, statement: LibreStatement, period: string): unknown[] {
  if (!/^[A-Z]+$/.test(symbol) || !['annual', 'quarter'].includes(period)) return [];
  try {
    return (JSON.parse(readFileSync(`${recordings}${symbol.toLowerCase()}-yfinance-${statement}-${period}.json`, 'utf8')) as { rows: unknown[] }).rows;
  } catch {
    return [];
  }
}

export type LibreRequest = { statement: LibreStatement; symbol: string; period: string; provider: string | null; limit: string | null };

/** Routes the stand-in on `page` and returns the statement requests it has answered, in order. */
export async function serveLibre(page: Page): Promise<LibreRequest[]> {
  const requests: LibreRequest[] = [];
  await page.route(libreOrigin + '/**', async (request) => {
    const url = new URL(request.request().url());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/widgets.json') return request.fulfill({ headers, json: widgets() });
    const statement = (Object.keys(NAMES) as LibreStatement[]).find((s) => url.pathname === route(s));
    if (statement) {
      const symbol = url.searchParams.get('symbol') ?? '', period = url.searchParams.get('period') ?? 'annual';
      const limit = url.searchParams.get('limit');
      requests.push({ statement, symbol, period, provider: url.searchParams.get('provider'), limit });
      const rows = recorded(symbol, statement, period);
      return request.fulfill({ headers, json: { results: limit ? rows.slice(0, Number(limit)) : rows, provider: 'yfinance', warnings: null, chart: null, extra: {} } });
    }
    if (url.pathname === '/' || url.pathname === '/apps.json') return request.fulfill({ headers, json: url.pathname === '/' ? {} : [] });
    return request.fulfill({ status: 404, headers, json: { detail: 'Not Found' } });
  });
  return requests;
}

/** One statement card on a connection to `baseUrl`, seeded and opened. */
export async function seedLibreCard(page: Page, baseUrl: string, statement: LibreStatement, params: Record<string, string>, card: SeedCard = {}): Promise<void> {
  const seed = dashboardSeed([{ id: 'statement', widgetId: libreWidgetId(statement), backendId: libreBackendId,
    params: { period: 'annual', provider: 'yfinance', ...params }, layout: { x: 0, y: 0, w: 48, h: 30 }, ...card }]);
  seed['backends.json'] = JSON.stringify([{ id: libreBackendId, name: 'Libre Terminal', baseUrl, authLocation: 'header', validateWidgets: false }]);
  await seedApp(page, seed);
}

/** The same card over the recorded stand-in; returns the statement requests it answers. */
export async function openLibreCard(page: Page, statement: LibreStatement, params: Record<string, string>, card: SeedCard = {}): Promise<LibreRequest[]> {
  const requests = await serveLibre(page);
  await seedLibreCard(page, libreOrigin, statement, params, card);
  return requests;
}
