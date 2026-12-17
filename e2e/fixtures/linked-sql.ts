// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, type Page, type Locator, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { companies, holdings, prices, sqlCard, valuationSql } from '../../src/lib/linkedSql/fixtures';
import { dashboardSeed, isDiscoveryRequest, memfs, seedApp } from '../fixtures';

export const card = (page: Page, name: string) => page.locator('.widget-card').filter({ has: page.locator('.card-title', { hasText: name }) });
const plot = (page: Page, name: string) => card(page, name).locator('.js-plotly-plot');

export async function openParameters(widget: Locator) {
  const show = widget.getByRole('button', { name: 'Show parameters', exact: true });
  if (await show.isVisible()) await show.click();
  const panel = widget.getByRole('region', { name: 'Parameters', exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

// The Parameters panel shows a summary; SQL review happens in the dialog.
export async function openSqlEditor(widget: Locator): Promise<Locator> {
  const panel = await openParameters(widget);
  await panel.getByRole('button', { name: 'Edit SQL…', exact: true }).click();
  const dialog = widget.page().getByRole('dialog', { name: 'Linked SQL table' });
  await expect(dialog).toBeVisible();
  // Focus opens on the editor (spec: Keyboard).
  await expect(dialog.locator('.cm-content[aria-label="SQL"]')).toBeFocused();
  return dialog;
}

// Waits for CodeMirror, not the disabled textarea shown while it loads.
const sqlContent = (dialog: Locator) => dialog.locator('.cm-content[aria-label="SQL"]');

export async function fillSql(dialog: Locator, text: string) {
  await sqlContent(dialog).click();
  await dialog.page().keyboard.press('ControlOrMeta+A');
  await dialog.page().keyboard.insertText(text);
}

// Vite serves the optimized dependency with a version query. Importing the
// bare path again would load a second copy of the module, so take the exact
// URL from the editor module Vite served. (Resource timing keeps only 250
// entries, which a long page such as the yfinance app fills first.)
export async function sqlText(dialog: Locator): Promise<string> {
  return sqlContent(dialog).evaluate(async (content) => {
    const source = await (await fetch('/src/components/SqlCodeEditor.tsx')).text();
    const url = /["']([^"']*\/@codemirror_view\.js[^"']*)["']/.exec(source)?.[1];
    if (!url) throw Error('SqlCodeEditor.tsx does not import @codemirror/view');
    const { EditorView } = await import(url) as typeof import('@codemirror/view');
    return EditorView.findFromDOM(content.closest('.cm-editor') as HTMLElement)!.state.doc.toString();
  });
}

export async function closeSqlEditor(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}

// Approves the saved query in the dialog's Local review strip.
export async function enableSql(widget: Locator) {
  const dialog = await openSqlEditor(widget);
  const review = dialog.getByRole('region', { name: 'Local review' });
  await review.getByRole('button', { name: 'Enable locally', exact: true }).click();
  await expect(review).toContainText('Enabled locally');
  await closeSqlEditor(dialog);
}

export async function revokeSql(widget: Locator) {
  const dialog = await openSqlEditor(widget);
  await dialog.getByRole('button', { name: 'Revoke access', exact: true }).click();
  await closeSqlEditor(dialog);
}

export async function dropFile(page: Page, filename: string, text: string) {
  const transfer = await page.evaluateHandle(([name, body]) => {
    const data = new DataTransfer();
    data.items.add(new File([body], name, { type: 'application/json' }));
    return data;
  }, [filename, text]);
  await page.locator('main.dashboard-area').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
}

export const origin = 'http://127.0.0.1:17928';
const datasets = new Map([['lots', holdings], ['quotes', prices], ['profiles', companies]]);
const layout = (x: number, y: number, w = 20, h = 13) => ({ x, y, w, h });
const source = (id: string, x: number) => ({
  id,
  title: id,
  widgetId: id,
  backendId: 'fixture',
  params: {},
  layout: layout(x, 0),
});
const valuation = { ...sqlCard, title: 'Valuation', layout: layout(0, 13, 40) };
const linked = { backendId: 'builtin', params: {}, linkedSource: { kind: 'widget', sourceWidgetId: 'valuation' } };
const chart = {
  ...linked,
  id: 'chart',
  title: 'Market values',
  widgetId: 'linked_chart',
  linkedChart: { type: 'column', category: 'lot_id', measures: ['market_value'], display: 'grouped' },
  layout: layout(20, 0),
};
const pivot = {
  ...linked,
  id: 'pivot',
  title: 'By sector',
  widgetId: 'linked_table',
  table: { pivot: { enabled: true, grouping: ['sector'], split: [], aggregationFns: { market_value: 'sum' } } },
  layout: layout(0, 26, 24),
};
const chain = {
  ...valuation,
  id: 'chain',
  title: 'Portfolio total',
  linkedSql: {
    version: 1,
    sources: [{ alias: 'lots', sourceWidgetId: 'valuation' }, { alias: 'companies', sourceWidgetId: 'profiles' }],
    sql: 'SELECT sum(market_value) AS portfolio FROM lots JOIN companies USING (symbol)',
  },
  layout: layout(0, 13),
};
const ordinary = {
  ...linked,
  id: 'copy',
  title: 'Ordinary',
  widgetId: 'linked_table',
  linkedSource: { kind: 'widget', sourceWidgetId: 'quotes' },
  layout: layout(20, 13),
};
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
export async function preparePortfolio(page: Page, path = '/', empty = false) {
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
  await page.setViewportSize({ width: 1700, height: 1350 });
  const calls: string[] = [];
  await page.route(origin + '/**', async (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.slice(1);
    if (!isDiscoveryRequest(url.href)) calls.push(id);
    const json = id === 'widgets.json'
      ? Object.fromEntries(
        [...datasets.keys()].map(
          (key) => [key, {
            name: key,
            type: 'table',
            description: 'Synthetic fixture',
            endpoint: '/' + key,
            params: [],
            refetchInterval: false,
          }],
        ),
      )
      : datasets.has(id)
      ? {
        rows: datasets.get(id)!.rows.map((r) => r.values),
        completeness: 'complete',
        receipt: { as_of: '2026-12-15' },
      }
      : {};
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json });
  });
  const seed = dashboardSeed([], {
    tabs: [{ id: 't1', name: 'Market', cards: [source('quotes', 0), source('profiles', 20), ordinary] }, {
      id: 't3',
      name: 'Summary',
      cards: [chain],
    }, { id: 't2', name: 'Portfolio', cards: [source('lots', 0), valuation, chart, pivot] }],
  });
  seed['backends.json'] = JSON.stringify([{
    id: 'fixture',
    name: 'Synthetic',
    baseUrl: origin,
    authLocation: 'header',
    validateWidgets: false,
  }]);
  if (empty) seed['dashboards/d1.json'] = dashboardSeed([], { name: 'Blank' })['dashboards/d1.json'];
  await seedApp(page, seed, path);
  if (empty) return calls;
  await expect(card(page, 'Ordinary')).toContainText('2026');
  await expect(card(page, 'profiles')).toContainText('Tech');
  // The V5 development shell can mount the initial market tab twice during
  // discovery. Isolate that traffic before opening any linked SQL card.
  for (const id of ['profiles', 'quotes']) {
    const count = calls.filter(call => call === id).length;
    expect([1, 2]).toContain(count);
  }
  expect([...new Set(calls)].sort()).toEqual(['profiles', 'quotes']);
  calls.length = 0;
  await tab(page, 'Portfolio').click();
  await expect(card(page, 'lots')).toContainText('A1');
  expect(calls).toEqual(['lots']);
  calls.length = 0;
  return calls;
}
// Vite can serve the application module with a hot-update timestamp. Loading
// its bare path again would inspect an unrelated, empty store.
export async function runtimePath(page: Page) {
  return page.evaluate(() => {
    const path = '/src/stores/tableExecutionStore.ts';
    return performance.getEntriesByType('resource').reverse().find(e => new URL(e.name).pathname === path)?.name ?? path;
  });
}
export async function capture(page: Page, name: string) {
  const revisions = await page.evaluate(async (path) => {
    const store = (await import(path))
      .tableExecutionStore as import('../../src/stores/tableExecutionStore').TableExecutionStore;
    return ['valuation', 'chart', 'pivot', 'chain'].map((id) => {
      const { status, active, sqlRevisions } = store.readView('d1', id);
      return { id, status, active, sqlRevisions };
    });
  }, await runtimePath(page));
  await writeFile(
    test.info().outputPath(name + '.json'),
    JSON.stringify({ browser: page.context().browser()?.version(), viewport: page.viewportSize(), revisions }),
  );
  await page.screenshot({ path: test.info().outputPath(name + '.png') });
  await writeFile(test.info().outputPath(name + '.ax.txt'), await page.locator('body').ariaSnapshot());
}
export async function exerciseValuation(page: Page): Promise<number[]> {
  const lots = card(page, 'lots'), value = card(page, 'Valuation');
  await lots.getByRole('checkbox', { name: 'Select all rows' }).click();
  await expect(lots.getByRole('checkbox', { name: 'Select all rows' })).toBeChecked();
  const editor = await openSqlEditor(value);
  await fillSql(editor, valuationSql.replace('p.close AS', 'p.removed_close AS'));
  await editor.getByText('Enable locally').click();
  await editor.getByText('Preview', { exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('Check field names');
  await fillSql(editor, valuationSql + '\n');
  await editor.getByText('Enable locally').click();
  await editor.getByText('Preview', { exact: true }).click();
  await expect(editor).toContainText('Preview · 3 rows', { timeout: 10000 });
  await capture(page, 'editor');
  await editor.getByText('Apply', { exact: true }).click();
  await expect(editor).toBeHidden();
  await value.getByRole('button', { name: 'Hide parameters' }).click();
  const totals: number[] = [];
  for (const values of [[20, 30, 28], [20, 30], [20]]) {
    if (values.length === 2) await lots.getByRole('row', { name: /B1 B 4 Energy/ }).getByRole('checkbox').click();
    if (values.length === 1) {
      await lots.getByRole('button', { name: 'Filter rows' }).click();
      await lots.getByLabel(/Filter lot_id/i).fill('A1');
    }
    await expect.poll(() =>
      plot(page, 'Market values').evaluateAll((nodes) =>
        nodes.flatMap((el) => (el as unknown as { data: { y: number[] }[] }).data.map((t) => t.y))
      ), { timeout: 15_000 }
    ).toEqual([values]);
    await expect(plot(page, 'Market values').locator('.xtick text')).toHaveText(
      ['A1', 'A2', 'B1'].slice(0, values.length),
    );
    await expect(value.getByRole('row', { name: /^Select row / })).toHaveCount(values.length);
    for (
      const [i, row] of [
        'A1 A Tech 2 2026-12-15 10 20',
        'A2 A Tech 3 2026-12-15 10 30',
        'B1 B Energy 4 2026-12-15 7 28',
      ].slice(0, values.length).entries()
    ) {
      await expect(value.getByRole('row', { name: 'Select row ' + (i + 1) + ' ' + row, exact: true }))
        .toBeVisible();
    }
    const total = card(page, 'By sector').getByRole('cell', { name: 'market_value total' });
    await expect(total).toHaveText(String(values.reduce((a, b) => a + b)));
    const sector = card(page, 'By sector');
    const marketValue = await sector.getByRole('columnheader', { name: 'market_value', exact: true })
      .evaluate((header) => (header as HTMLTableCellElement).cellIndex);
    const tech = sector.getByRole('row', { name: /Expand Tech/ });
    const energy = sector.getByRole('row', { name: /Expand Energy/ });
    await expect(tech.getByRole('cell').nth(marketValue)).toHaveText(values.length === 1 ? '20' : '50');
    await expect(energy).toHaveCount(values.length === 3 ? 1 : 0);
    if (values.length === 3) await expect(energy.getByRole('cell').nth(marketValue)).toHaveText('28');
    totals.push(Number(await total.innerText()));
    await capture(page, 'valuation-' + values.length);
  }
  return totals;
}
export async function exportLots(page: Page) {
  await card(page, 'Valuation').getByRole('button', { name: 'Card menu' }).click();
  await page.getByRole('menuitem', { name: 'Export ▸', exact: true }).click();
  await page.getByRole('menuitem', { name: 'JSON', exact: true }).click();
  const fs = memfs(page);
  await expect.poll(() => fs.list()).toContainEqual(expect.stringMatching(/^exports\//));
  return JSON.parse((await fs.read((await fs.list()).find((p) => p.startsWith('exports/'))!))!) as {
    lot_id: string;
  }[];
}
