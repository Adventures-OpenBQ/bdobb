// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from '@playwright/test';
import { read } from './fixtures';
import { openLibreCard, type LibreRequest } from './fixtures/libre';

// Libre Terminal's statement widgets on a card, end to end, against its recorded answers (fixtures/libre.ts).
// The development build mounts twice, so a seeded card's first request can be sent twice (see linked-kpi.spec.ts).
// What is asked, and in what order, is the claim here; a repeat of the request before it is not.
const asked = (requests: LibreRequest[]) => requests.map((r) => `${r.statement} ${r.symbol} ${r.period} ${r.provider}`).filter((r, i, all) => r !== all[i - 1]);
const row = (card: import('@playwright/test').Locator, label: string) => card.getByRole('row').filter({ has: card.page().getByRole('cell', { name: label, exact: true }) });

test('an income card reads as a statement: fiscal years, sections and bold totals from one request', async ({ page }) => {
  const requests = await openLibreCard(page, 'income', { symbol: 'AAPL' }, { view: 'statement' });
  const card = page.getByRole('article');
  // Apple's year ends in September; the backend has no year-end lookup, so the rows' own closing month names it.
  await expect(card.getByRole('columnheader', { name: 'FY2026', exact: true })).toBeVisible();
  await expect(card.getByRole('columnheader', { name: 'FY2023', exact: true })).toBeVisible();
  await expect(card).not.toContainText('Fiscal labels as reported');
  await expect(card.getByRole('button', { name: /Per share/ })).toBeVisible();
  await expect(card.locator('td.statement-label strong', { hasText: /^Total Revenue$/ })).toBeVisible();
  await expect(card.locator('td.statement-label strong', { hasText: /^Cost Of Revenue$/ })).toHaveCount(0);
  await expect(card.getByRole('cell', { name: 'Cost Of Revenue', exact: true })).toBeVisible();
  expect(asked(requests)).toEqual(['income AAPL annual yfinance']);
});

test('the readings and the line filter work over the recorded figures', async ({ page }) => {
  await openLibreCard(page, 'income', { symbol: 'AAPL' }, { view: 'statement' });
  const card = page.getByRole('article');
  const readings = card.getByRole('group', { name: 'Reading' });
  await expect(readings.getByRole('button', { name: 'Reported', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await readings.getByRole('button', { name: '% of Total Revenue', exact: true }).click();
  await expect(row(card, 'Total Revenue').getByRole('cell').nth(1)).toHaveText('100 %');
  // Apple, fiscal 2026: gross profit 233,602 of revenue 478,834.
  await expect(row(card, 'Gross Profit').getByRole('cell').nth(1)).toHaveText(/^48\.\d+ %$/);
  await readings.getByRole('button', { name: 'Change on year', exact: true }).click();
  // 478,834 against 416,161 the year before.
  await expect(row(card, 'Total Revenue').getByRole('cell').nth(1)).toHaveText(/^15\.\d+ %$/);
  await expect(row(card, 'Total Revenue').getByRole('cell').last()).toHaveText('—');
  await readings.getByRole('button', { name: 'Reported', exact: true }).click();
  await card.getByRole('searchbox', { name: 'Filter lines' }).fill('revenue');
  await expect(card.getByRole('status').filter({ hasText: /^\d+ of \d+ lines$/ })).toBeVisible();
  await expect(card.getByRole('cell', { name: 'Total Revenue', exact: true })).toBeVisible();
  await expect(card.getByRole('cell', { name: 'Gross Profit', exact: true })).toHaveCount(0);
});

test('several symbols are asked one at a time, each keeps its own fiscal year, and a missing one is named', async ({ page }) => {
  const requests = await openLibreCard(page, 'income', { symbol: 'AAPL,WMT,NOPE' }, { view: 'statement' });
  const card = page.getByRole('article');
  // Apple's fiscal 2026 ended in September 2026; Walmart's ended in January 2026.
  await expect(card.getByRole('columnheader', { name: 'AAPL FY2026', exact: true })).toBeVisible();
  await expect(card.getByRole('columnheader', { name: 'WMT FY2026', exact: true })).toBeVisible();
  await expect(card.getByRole('columnheader', { name: /^NOPE/ })).toHaveCount(0);
  // The whole list first, which this backend answers with nothing; then each symbol.
  expect(asked(requests)).toEqual(['AAPL,WMT,NOPE', 'AAPL', 'WMT', 'NOPE'].map((symbol) => `income ${symbol} annual yfinance`));
  await expect(page.getByText(/No statement for NOPE/).first()).toBeAttached();
});

test('a quarterly card learns the year end from one annual request and labels fiscal quarters', async ({ page }) => {
  const requests = await openLibreCard(page, 'income', { symbol: 'WMT', period: 'quarter' }, { view: 'statement' });
  const card = page.getByRole('article');
  // Walmart's year ends in January: the quarter ended October 2026 is the third of fiscal 2027.
  await expect(card.getByRole('columnheader', { name: 'FY2027-Q3', exact: true })).toBeVisible();
  await expect(card).not.toContainText('Fiscal labels as reported');
  expect(asked(requests).sort()).toEqual(['income WMT annual yfinance', 'income WMT quarter yfinance']);
});

test('a balance sheet offers its share of total assets and a cash flow statement offers none', async ({ page }) => {
  await openLibreCard(page, 'balance', { symbol: 'AAPL' }, { view: 'statement' });
  await expect(page.getByRole('article').getByRole('button', { name: '% of Total Assets', exact: true })).toBeVisible();
  await openLibreCard(page, 'cash', { symbol: 'AAPL' }, { view: 'statement' });
  const card = page.getByRole('article');
  await expect(card.getByRole('button', { name: 'Change on year', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: /^% of/ })).toHaveCount(0);
});

test('the Statement panel opens bound on template 1.1.0, shows the card\'s lines, previews and saves', async ({ page }) => {
  await openLibreCard(page, 'income', { symbol: 'WMT' });
  const card = page.getByRole('article');
  await expect(card.getByRole('columnheader', { name: 'Reporting currency mn' })).toBeVisible();
  await card.getByRole('combobox', { name: 'View', exact: true }).selectOption('table');
  await expect(card.getByRole('columnheader', { name: /total_revenue/i })).toBeVisible();
  await card.getByRole('button', { name: 'Pivot', exact: true }).click();
  await card.getByRole('tab', { name: 'Saved', exact: true }).click();
  await card.getByRole('button', { name: 'Statement template', exact: true }).click();
  await expect(card.getByText('income · 1.1.0')).toBeVisible();
  await expect(card.getByLabel('Company', { exact: true })).toHaveValue('symbol');
  await expect(card.getByLabel('Fiscal year', { exact: true })).toHaveValue('fiscal_year');
  await expect(card.getByLabel('Source total_revenue', { exact: true })).toHaveValue('total_revenue');
  await expect(card.getByLabel('Proposal')).toContainText(/\d+ columns are lines of this statement/);
  // The card's lines, not the vocabulary's two hundred: the rest wait behind each section's button.
  const sources = await card.getByRole('combobox', { name: /^Source (?!shape$)/ }).count();
  expect(sources).toBeGreaterThan(20);
  expect(sources).toBeLessThan(80);
  await expect(card.getByRole('button', { name: /^Show \d+ unmapped lines?$/ }).first()).toBeVisible();
  await card.getByRole('button', { name: 'Calculate preview', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Apply Statement model', exact: true })).toBeEnabled();
  await expect(card.getByRole('region', { name: 'Calculated Statement preview' })).toContainText(/Calculated preview · \d+ of \d+ rows/);
  await card.getByRole('button', { name: 'Apply Statement model', exact: true }).click();
  await expect.poll(async () => JSON.parse(await read(page, 'dashboards/d1.json') ?? '{}').tabs?.[0].cards[0].tableDefinition?.analytical?.template?.version).toBe('1.1.0');
});
