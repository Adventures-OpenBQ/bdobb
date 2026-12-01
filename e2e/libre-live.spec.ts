// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test, type Locator, type Page } from '@playwright/test';
import { seedLibreCard } from './fixtures/libre';

/**
 * The same card against a RUNNING Libre Terminal, which the recorded spec
 * (libre-statements.spec.ts) cannot stand in for: it shows when Libre's routes
 * or columns move. Opt-in, because it needs Libre and its providers:
 *
 *   LIBRE_DATA_URL  its data service, e.g. http://127.0.0.1:6900
 *   LIBRE_UI_URL    its own page, e.g. http://127.0.0.1:6950 (the comparison below)
 *
 * Libre must admit this page's origin: start it with
 * TERMINAL_EXTRA_ORIGINS="http://localhost:4173", or set LIBRE_GUARD_ORIGINS on
 * the libre-bdobb guard. Figures are live, so nothing here names a number.
 */
const dataUrl = process.env.LIBRE_DATA_URL, uiUrl = process.env.LIBRE_UI_URL;
const row = (card: Locator, label: string) => card.getByRole('row').filter({ has: card.page().getByRole('cell', { name: label, exact: true }) });
const percent = (text: string | null | undefined) => (text && /-?\d/.test(text) ? Number.parseFloat(text.replace(/,/g, '')) : undefined);

test.describe('against a running Libre Terminal', () => {
  test.skip(!dataUrl, 'Set LIBRE_DATA_URL to a running Libre Terminal data service.');
  test.setTimeout(180_000);

  for (const statement of ['income', 'balance', 'cash'] as const) test(`a live ${statement} card reads as a statement with fiscal years`, async ({ page }) => {
    await seedLibreCard(page, dataUrl!, statement, { symbol: 'AAPL' }, { view: 'statement' });
    const card = page.getByRole('article');
    await expect(card.getByRole('columnheader', { name: /^FY\d{4}$/ }).first()).toBeVisible({ timeout: 120_000 });
    await expect(card).not.toContainText('Fiscal labels as reported');
    // Every statement line Libre sends has a section. Yahoo's `tax_rate_for_calcs` is a rate it computes, not a
    // line of the statement, and is the one field left under Other.
    const unplaced = await card.evaluate((element) => {
      const rows = [...element.querySelectorAll('tbody tr')];
      const at = rows.findIndex((r) => r.classList.contains('statement-section') && /(^|\s)Other$/.test((r.textContent ?? '').trim()));
      if (at < 0) return [];
      const end = rows.findIndex((r, i) => i > at && r.classList.contains('statement-section'));
      return rows.slice(at + 1, end < 0 ? undefined : end).map((r) => r.querySelector('td.statement-label')?.textContent ?? '');
    });
    expect(unplaced.filter((label) => label !== 'Tax Rate For Calcs')).toEqual([]);
    await expect(card.getByRole('button', { name: 'Change on year', exact: true })).toBeVisible();
  });

  test('two symbols come back side by side from a backend that takes one at a time', async ({ page }) => {
    await seedLibreCard(page, dataUrl!, 'income', { symbol: 'AAPL,WMT' }, { view: 'statement' });
    const card = page.getByRole('article');
    await expect(card.getByRole('columnheader', { name: /^AAPL FY\d{4}$/ }).first()).toBeVisible({ timeout: 120_000 });
    await expect(card.getByRole('columnheader', { name: /^WMT FY\d{4}$/ }).first()).toBeVisible();
  });

  /** What Libre Terminal's own income statement shows in its newest column, per line, in one of its readings. */
  async function libreShows(page: Page, reading: string): Promise<{ header: string; lines: Map<string, number | undefined> }> {
    await page.getByRole('button', { name: reading, exact: true }).first().click();
    await page.waitForTimeout(1500);
    return page.evaluate(() => {
      const table = [...document.querySelectorAll('table')].find((t) => /total revenue/i.test(t.textContent ?? ''))!;
      const cells = (tr: Element) => [...tr.querySelectorAll('th,td')].map((c) => (c.textContent ?? '').trim());
      const rows = [...table.querySelectorAll('tr')].map(cells).filter((r) => r.length > 1);
      const number = (text: string) => (/-?\d/.test(text) ? Number.parseFloat(text.replace(/,/g, '')) : undefined);
      return { header: rows[0][1], lines: Object.fromEntries(rows.slice(1).map((r) => [r[0].toLowerCase(), number(r[1])])) };
    }).then((shown) => ({ header: shown.header, lines: new Map(Object.entries(shown.lines)) }));
  }

  test('the share and change readings agree with the figures Libre Terminal shows for the same company', async ({ page, context }) => {
    test.skip(!uiUrl, 'Set LIBRE_UI_URL to the same Libre Terminal\'s own page.');
    const libre = await context.newPage();
    await libre.setViewportSize({ width: 1600, height: 1400 });
    await libre.goto(uiUrl!, { waitUntil: 'domcontentloaded' });
    await libre.getByText('Company', { exact: true }).first().click();
    await libre.getByText('Financials').first().click();
    await expect(libre.getByText('Income statement').first()).toBeVisible({ timeout: 120_000 });
    await expect(libre.locator('table', { hasText: /total revenue/i }).first()).toBeVisible({ timeout: 120_000 });
    const theirShare = await libreShows(libre, '% of revenue');
    const theirChange = await libreShows(libre, 'YoY %');

    await seedLibreCard(page, dataUrl!, 'income', { symbol: 'AAPL' }, { view: 'statement' });
    const card = page.getByRole('article');
    // Compare the same fiscal year: both name their newest column, and the names must agree first.
    await expect(card.getByRole('columnheader', { name: theirShare.header, exact: true })).toBeVisible({ timeout: 120_000 });
    const ours = async (label: string) => percent(await row(card, label).getByRole('cell').nth(1).textContent());
    const compare = async (theirs: Map<string, number | undefined>, lines: string[]) => {
      for (const label of lines) {
        const shown = theirs.get(label.toLowerCase());
        expect(shown, `Libre Terminal shows ${label}`).toBeDefined();
        // Libre rounds to one place; allow that rounding and no more.
        expect(await ours(label), label).toBeCloseTo(shown!, 0.7);
      }
    };
    await card.getByRole('button', { name: '% of Total Revenue', exact: true }).click();
    await compare(theirShare.lines, ['Gross Profit', 'Operating Income', 'Net Income']);
    await card.getByRole('button', { name: 'Change on year', exact: true }).click();
    await compare(theirChange.lines, ['Total Revenue', 'Gross Profit', 'Net Income']);
  });
});
