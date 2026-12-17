// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test, type Locator } from '@playwright/test';
import {
  card, openParameters, openSqlEditor, fillSql, sqlText, closeSqlEditor, enableSql, revokeSql, dropFile, capture,
  exerciseValuation, exportLots, origin, preparePortfolio, runtimePath,
} from './fixtures/linked-sql';
import { dashboardSeed, openRail, read, seedApp } from './fixtures';

test('portfolioWorkflow', async ({ page }) => {
  // Several serialized queries and cold reload/GC cycles share this scenario budget.
  test.setTimeout(90_000);
  const calls = await preparePortfolio(page);
  expect(await exerciseValuation(page)).toEqual([78, 50, 20]);

  const exported = await exportLots(page);
  expect(exported).toEqual([{
    lot_id: 'A1',
    symbol: 'A',
    sector: 'Tech',
    quantity: 2,
    trade_date: '2026-12-15',
    close: 10,
    market_value: 20,
  }]);
  const exportedLotIds = exported.map((row) => row.lot_id);
  await page.getByRole('tab', { name: 'Summary' }).click();
  const chain = card(page, 'Portfolio total');
  await enableSql(chain);
  await chain.getByRole('button', { name: 'Hide parameters' }).click();
  const sum = chain.getByRole('cell', { name: '20', exact: true });
  await expect(sum).toBeVisible();
  const chainedTotal = Number(await sum.innerText());
  const footer = chain.locator('.pivot-footer-strip');
  for (const name of ['Filter rows', 'Pivot']) {
    await expect(footer.getByRole('button', { name, exact: true })).toBeVisible();
    await expect(chain.getByRole('button', { name, exact: true })).toHaveCount(1);
  }
  await chain.getByRole('button', { name: 'Card menu' }).click();
  await page.getByRole('menuitem', { name: 'Create linked metric', exact: true }).click();
  const metric = card(page, 'Linked metric');
  await expect(metric.getByText('SQL result', { exact: true })).toBeVisible();
  await expect(metric.getByText('portfolio', { exact: true })).toBeVisible();
  await expect(metric.locator('.metric-value')).toHaveText('20');
  await expect(metric.locator('.pivot-footer-strip')).toHaveCount(0);
  await expect(metric.getByRole('button', { name: /^(Filter rows|Pivot)$/ })).toHaveCount(0);
  await expect(sum).toBeVisible();
  await capture(page, 'summary');
  await revokeSql(chain);
  await expect(sum).toHaveCount(0);
  await expect(metric.locator('.metric-value')).toHaveCount(0);
  await expect(metric).toContainText(/unavailable|review required/i);
  const extraProviderCalls = calls.length;
  expect(chainedTotal).toBe(20);
  expect(exportedLotIds).toEqual(['A1']);
  expect(extraProviderCalls).toBe(0);
});

test('viewer cannot review or run stored SQL', async ({ page }) => {
  await preparePortfolio(page, '/?viewer=d1');
  await expect(card(page, 'Valuation').getByRole('alert')).toContainText(/review required|access unavailable/);
  await expect(page.getByText('Enable locally')).toHaveCount(0);
  await expect(card(page, 'Valuation').getByRole('button', { name: 'Show parameters' })).toHaveCount(0);
});

test('missing engine capability disables editing', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(WebAssembly, 'Exception'));
  await preparePortfolio(page);
  await expect(await openParameters(card(page, 'Valuation'))).toContainText('Local SQL is unavailable');
});

test('missing SQL asset leaves ordinary table and link usable', async ({ page }) => {
  let blocked = 0;
  await page.route(/duckdb-eh\.wasm$/, (route) => {
    blocked++;
    return route.abort();
  });
  await preparePortfolio(page);
  await enableSql(card(page, 'Valuation'));
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect(card(page, 'Valuation').getByRole('alert')).toContainText(/SQL|isolat/, { timeout: 15000 });
  await page.getByRole('tab', { name: 'Market' }).click();
  const quotes = card(page, 'quotes');
  await quotes.getByRole('button', { name: 'Filter rows' }).click();
  await quotes.getByLabel('Filter symbol').fill('B');
  await expect(card(page, 'Ordinary').getByRole('cell', { name: 'B', exact: true })).toBeVisible();
  await expect(card(page, 'Ordinary').getByRole('cell', { name: 'A', exact: true })).toHaveCount(0);
});

test('workspace reimport requires review', async ({ page, context }) => {
  await preparePortfolio(page);
  await enableSql(card(page, 'Valuation'));
  await expect(card(page, 'Valuation').getByRole('columnheader', { name: /market_value/ })).toBeVisible();
  await openRail(page);
  await page.locator('nav.left-rail').getByRole('button', { name: 'Main', exact: true }).click({
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Save…' }).click();
  let warning = '';
  page.once('dialog', async (dialog) => {
    warning = dialog.message();
    await dialog.accept();
  });
  await page.getByRole('menuitem', { name: 'BDOBB Workspace', exact: true }).click();
  const path = 'exports/Main.apps.json';
  await expect.poll(() => read(page, path)).toBeDefined();
  expect(warning).toContain('SQL text and literal values');
  const saved = (await read(page, path))!;
  expect(saved).toContain('holdings.selected');
  expect(saved).not.toMatch(/sqlRevisions|sqlCompletedAt|A1|trusted/);
  const fresh = await context.newPage();
  await preparePortfolio(fresh, '/', true);
  await dropFile(fresh, 'review.apps.json', saved);
  await fresh.getByRole('tab', { name: 'Portfolio', exact: true }).click();
  const value = card(fresh, 'Valuation');
  await expect(card(fresh, 'lots')).toContainText('A1');
  await expect(value.getByRole('alert')).toContainText('review required');
  const dialog = await openSqlEditor(value);
  await expect(dialog.getByRole('button', { name: 'Preview', exact: true })).toBeDisabled();
  expect(await sqlText(dialog)).toMatch(/holdings.selected/);
  await fresh.screenshot({ path: test.info().outputPath('import.png') });
  await dialog.getByRole('button', { name: 'Enable locally', exact: true }).click();
  await closeSqlEditor(dialog);
  await expect(value.getByRole('columnheader', { name: /market_value/ })).toBeVisible();
  await fresh.close();
});

test('local snapshots reopen without providers and repeated refresh releases SQL workers', async ({ page, baseURL, browserName }) => {
  // Several serialized queries and cold reload/GC cycles share this scenario budget.
  test.setTimeout(90_000);
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  const requests: string[] = [];
  await page.route(/^https?:/, (route) => {
    if (new URL(route.request().url()).origin === new URL(baseURL!).origin) return route.continue();
    requests.push(route.request().url());
    return route.abort();
  });
  const file = '11111111-1111-4111-8111-111111111111.csv';
  const src = {
    id: 'local',
    title: 'Local',
    widgetId: 'local_table',
    backendId: 'builtin',
    params: { file },
    layout: { x: 0, y: 0, w: 20, h: 16 },
  };
  const result = {
    ...src,
    id: 'total',
    title: 'Total',
    widgetId: 'linked_table',
    params: {},
    layout: { ...src.layout, x: 20 },
    linkedSql: {
      version: 1,
      sources: [{ alias: 'items', sourceWidgetId: 'local' }],
      sql: 'SELECT sum(amount) AS amount FROM items',
    },
  };
  const seed = dashboardSeed([src, result]);
  seed['backends.json'] = '[]';
  seed['files/' + file] = 'amount\n20\n30\n28\n';
  await seedApp(page, seed);
  const total = card(page, 'Total');
  const sum = total.getByRole('cell', { name: '78', exact: true });
  const enable = async () => {
    await expect(card(page, 'Local')).toContainText('20');
    await enableSql(total);
    await total.getByRole('button', { name: 'Hide parameters' }).click();
    await expect(sum).toBeVisible();
  };
  await enable();
  await page.reload();
  await expect(total.getByRole('alert')).toContainText(/review required|access unavailable/);
  await enable();
  // CDP heap collection is Chromium-only; lifecycle and offline checks run on every browser.
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
  const storePath = await runtimePath(page);
  const revision = () =>
    page.evaluate(async (path) => {
      const store = (await import(path))
        .tableExecutionStore as import('../src/stores/tableExecutionStore').TableExecutionStore;
      const view = store.readView('d1', 'total');
      return view.status === 'ready' ? view.active?.output : undefined;
    }, storePath);
  let workers = 0;
  page.on('worker', (worker) => {
    if (worker.url().includes('sql.worker')) workers++;
  });
  const sizes: number[] = [];
  for (let i = 0; i < 5; i++) {
    const before = await revision();
    expect(before).toBeDefined();
    await total.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect.poll(revision).toBeGreaterThan(before!);
    await expect(sum).toBeVisible();
    await expect.poll(() => page.workers().filter((w) => w.url().includes('sql.worker')).length).toBe(0);
    if (cdp) {
      await cdp.send('HeapProfiler.collectGarbage');
      sizes.push((await cdp.send('Runtime.getHeapUsage')).usedSize);
    }
    console.log({ revision: await revision(), heapBytes: sizes.at(-1) });
  }
  expect(workers).toBe(5);
  if (cdp) expect(sizes.at(-1)! - sizes[0]).toBeLessThan(16 * 1024 * 1024);
  expect(requests).toEqual([]);
});

test('schema change blocks publication until the query is repaired', async ({ page }) => {
  await preparePortfolio(page);
  const value = card(page, 'Valuation');
  await card(page, 'lots').getByRole('checkbox', { name: 'Select all rows' }).click();
  await enableSql(value);
  // The docked Parameters panel can leave no viewport for virtual rows.
  await value.getByRole('button', { name: 'Hide parameters' }).click();
  await expect(value.getByRole('cell', { name: 'A1', exact: true })).toBeVisible();
  const storePath = await runtimePath(page);
  const publication = () => page.evaluate(async (path) => {
    const store = (await import(path))
      .tableExecutionStore as import('../src/stores/tableExecutionStore').TableExecutionStore;
    const { active, stale, sqlRevisions } = store.readView('d1', 'valuation');
    return { active, stale, sqlRevisions };
  }, storePath);
  const before = await publication();
  expect(before.active).toBeDefined();
  await page.route(
    origin + '/lots*',
    (route) =>
      route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          rows: [{ lot_id: 'A1', symbol: 'A', units: 6, sector: 'Tech' }],
          completeness: 'complete',
          receipt: { as_of: '2026-12-15' },
        },
      }),
  );
  await card(page, 'lots').getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(card(page, 'lots').getByRole('columnheader', { name: 'units' })).toBeVisible();
  await expect(value).toContainText(/SQL_QUERY|field names/);
  const dialog = await openSqlEditor(value);
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Check field names');
  expect(await publication()).toEqual({ ...before, stale: true });
  await fillSql(dialog, (await sqlText(dialog)).replaceAll('h.quantity', 'h.units'));
  await dialog.getByRole('button', { name: 'Enable locally', exact: true }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await value.getByRole('button', { name: 'Hide parameters' }).click();
  await expect(value.getByRole('row', { name: 'Select row 1 A1 A Tech 6 2026-12-15 10 60', exact: true }))
    .toBeVisible();
  const repaired = await publication();
  expect(repaired.stale).toBe(false);
  expect(repaired.active!.output).toBeGreaterThan(before.active!.output);
  expect(repaired.sqlRevisions).not.toEqual(before.sqlRevisions);
});

const query = `SELECT h.lot_id, h.symbol, c.sector, h.quantity,
       p.close, h.quantity * p.close AS market_value
FROM holdings.selected AS h
LEFT JOIN companies AS c ON c.symbol = h.symbol
LEFT JOIN prices.filtered AS p ON p.symbol = h.symbol
  AND p.trade_date = '2026-12-15'
ORDER BY h.lot_id`;

// Help screenshots in both themes, with no hover and no theme transition.
const shoot = async (dialog: Locator, name: string) => {
  await dialog.page().mouse.move(0, 0);
  for (const theme of ['dark', 'light']) {
    await dialog.page().evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await dialog.locator('.bd-dialog').screenshot({
      path: test.info().outputPath(`${name}-${theme}.png`),
      animations: 'disabled',
    });
  }
  await dialog.page().evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
};

test('an editor can reopen, check, preview and apply a linked query', async ({ page }) => {
  await preparePortfolio(page);
  await card(page, 'lots').getByRole('checkbox', { name: 'Select all rows' }).click();
  const table = card(page, 'Valuation');
  const dialog = await openSqlEditor(table);
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  await fillSql(dialog, query.replace('p.close,', 'p.unknown,'));
  await button('Enable locally').click();
  await button('Check SQL').click();
  await expect(dialog.getByRole('alert')).toContainText('Check field names');
  await fillSql(dialog, query);
  await expect(button('Check SQL')).toBeDisabled();
  await button('Enable locally').click();
  await button('Check SQL').click();
  await expect(dialog).toContainText('SQL check passed. Output columns: 6');
  const description = dialog.getByRole('table', { name: 'DESCRIBE result' });
  await expect(description.getByRole('row', { name: 'symbol VARCHAR' })).toBeVisible();
  await expect(description.getByRole('row', { name: 'market_value DOUBLE' })).toBeVisible();
  await shoot(dialog, 'linked-sql-describe');
  await button('Preview').click();
  await expect(dialog).toContainText('Preview · 3 rows');
  await expect(dialog.getByRole('cell', { name: '28', exact: true })).toBeVisible();
  await shoot(dialog, 'linked-sql-editor');
  await button('Apply').click();
  await expect(dialog).toBeHidden();
  const summary = (await openParameters(table)).getByRole('region', { name: 'Linked SQL', exact: true });
  await expect(summary.locator('pre')).toHaveText(query.split('\n').slice(0, 3).join('\n') + '\n…');
  await expect(summary).toContainText('Enabled locally');
  const reopened = await openSqlEditor(table);
  expect(await sqlText(reopened)).toBe(query);
});

test('Escape closes completion before the dialog', async ({ page }) => {
  await preparePortfolio(page);
  const dialog = await openSqlEditor(card(page, 'Valuation'));
  await fillSql(dialog, 'SELECT * FROM ');
  await page.keyboard.type('holdings.');
  const list = page.locator('.cm-tooltip-autocomplete');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('theme switch keeps the editor and its undo history', async ({ page }) => {
  await preparePortfolio(page);
  const dialog = await openSqlEditor(card(page, 'Valuation'));
  const before = await sqlText(dialog);
  const editor = dialog.locator('.cm-editor');
  const background = () => editor.evaluate((el) => getComputedStyle(el).backgroundColor);
  await fillSql(dialog, 'SELECT 1 AS one');
  expect(await sqlText(dialog)).toBe('SELECT 1 AS one');
  const first = await background();
  // Mark the view so a rebuilt editor would show up as a missing mark.
  await editor.evaluate((el) => { el.dataset.probe = 'same'; });
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  });
  await expect.poll(background).not.toBe(first);
  await expect(dialog.locator('.cm-editor[data-probe="same"]')).toHaveCount(1);
  await dialog.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(() => sqlText(dialog)).toBe(before);
});

test('CodeMirror loads only when the SQL dialog opens', async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', (request) => {
    if (/codemirror|SqlCodeEditor/i.test(new URL(request.url()).pathname)) loaded.push(request.url());
  });
  await preparePortfolio(page);
  const panel = await openParameters(card(page, 'Valuation'));
  await expect(panel.getByRole('region', { name: 'Linked SQL', exact: true })).toBeVisible();
  expect(loaded).toEqual([]);
  await panel.getByRole('button', { name: 'Edit SQL…', exact: true }).click();
  await expect(page.locator('.cm-content[aria-label="SQL"]')).toBeVisible();
  expect(loaded.length).toBeGreaterThan(0);
});
