// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test, type Locator, type Page } from '@playwright/test';
import { defaultSeed, memfs, read, seedApp, seedCards } from './fixtures';
import * as XLSX from 'xlsx';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pivotValueKey } from '../src/lib/pivotKeys';
import { fixture } from '../src/lib/statementModel/compileFixtures';

async function seedCash(page: Page, theme = 'dark'): Promise<void> {
  const seed = defaultSeed();
  seed['settings.json'] = JSON.stringify({ theme });
  const file = '11111111-1111-4111-8111-111111111111.csv';
  seed['files/' + file] = 'fiscal_year,fiscal_period,net_cash_from_operating_activities,capital_expenditure,acquisitions\n2026,Q3,12,-5,0\n2026,TTM,33,-18,7\n'
    + Array.from({ length: 14 }, (_, i) => [2025 - i, 'FY', i, -i, i + 1].join(',')).join('\n');
  seed['dashboards/d1.json'] = JSON.stringify({
    id: 'd1', name: 'Cash flow',
    tabs: [{ id: 't1', name: 'Statement', cards: [{
      id: 'cash', widgetId: 'local_table', backendId: 'builtin',
      params: { file, label: 'Cash flow' }, view: 'statement',
      layout: { x: 0, y: 0, w: 40, h: 22 }, tableDefinition: { table: {}, search: '' },
    }] }],
  });
  await seedApp(page, seed);
  await expect(page.getByRole('cell', { name: '-18', exact: true })).toBeVisible();
}

test('custom rules survive reload without losing reported values', async ({ page }) => {
  await seedCash(page);
  const card = page.getByRole('article');
  await card.hover();
  const presentation = card.getByRole('button', { name: 'Presentation', exact: true });
  await expect(presentation).toBeVisible();
  await presentation.click();
  await card.getByLabel('Horizontal lines').selectOption('none');
  await expect.poll(async () => JSON.parse(await read(page, 'dashboards/d1.json') ?? '{}')
    .tabs?.[0].cards[0].pivotPresentation?.statement?.lines).toBe('none');

  // The browser shim creates a fresh memfs on reload. Boot from the saved bytes
  // even if seedApp's init script runs after this one.
  const saved = await read(page, 'dashboards/d1.json');
  await page.addInitScript((dashboard) => {
    let files = window.__bdobbSeed;
    Object.defineProperty(window, '__bdobbSeed', {
      get: () => ({ ...files, 'dashboards/d1.json': dashboard }),
      set: value => { files = value; },
    });
  }, saved);
  await page.reload();
  const reported = card.getByRole('cell', { name: '-18', exact: true });
  await expect(reported).toBeVisible();
  await expect(reported).toHaveCSS('border-bottom-width', '0px');
});

const button = (card: Locator, name: string) => card.getByRole('button', { name, exact: true });
async function openPanel(card: Locator, pivot = false) {
  await card.hover();
  await button(card, pivot ? 'Pivot' : 'Presentation').click();
  if (pivot) await card.getByRole('tab', { name: 'Presentation' }).click();
  await expect(card.getByLabel('Horizontal lines')).toBeEnabled();
}

async function capture(page: Page, name: string) {
  const dir = test.info().outputPath('presentation');
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ animations: 'disabled', path: dir + '/' + name + '.png' });
  writeFileSync(dir + '/' + name + '.json', JSON.stringify({
    browser: page.context().browser()?.version(), project: test.info().project.name,
    viewport: page.viewportSize(), userAgent: await page.evaluate(() => navigator.userAgent),
    touch: await page.evaluate(() => navigator.maxTouchPoints),
    ax: await page.locator('body').ariaSnapshot(),
  }, null, 2));
}

for (const theme of ['dark', 'light']) test.describe(theme, () => {
  const narrow = theme === 'light';
  test.use({ hasTouch: narrow, viewport: narrow ? { width: 640, height: 900 } : { width: 1280, height: 800 } });
  test('legacy heading, line modes, disabled folds and preset reset', async ({ page }) => {
    await seedCash(page, theme);
    const card = page.getByRole('article');
    const action = button(card, 'Presentation');
    await expect(action).toBeVisible();
    expect(await action.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const heading = button(card, 'Investing');
    const caption = heading.locator('.statement-section-label');
    const scroll = card.locator('.statement-view .table-scroll');
    const table = card.locator('table.statement');
    const width = async (el: Locator) => el.evaluate(node => node.getBoundingClientRect().width);
    const x = () => caption.evaluate(node => node.getBoundingClientRect().x);
    expect(Math.abs(await width(heading) - await width(table))).toBeLessThan(3);
    const left = await x();
    expect(await scroll.evaluate(el => { el.scrollLeft = 150; return el.scrollLeft; })).toBeGreaterThan(0);
    expect(Math.abs(await x() - left)).toBeLessThan(2);
    await scroll.evaluate(el => el.scrollLeft = 0);
    const detail = table.locator('tr[data-role="detail"] + tr[data-role="detail"] td').first();
    const group = table.locator('td[data-role="group"]').first();
    await expect(detail).toHaveCSS('border-bottom-width', '1px');
    await capture(page, theme + '-legacy');
    if (narrow) await heading.tap();
    else await heading.click();
    const value = card.getByRole('cell', { name: '-18', exact: true });
    await expect(value).toHaveCount(0);
    await openPanel(card);
    const folding = card.getByRole('switch', { name: 'Collapsible sections' });
    await folding.click();
    await expect(folding).not.toBeChecked();
    await expect(button(card, 'Collapse all')).toBeDisabled();
    await capture(page, theme + '-controls');
    await button(card, 'Done').click();
    await expect(value).toBeVisible();
    await expect(heading).toHaveCount(0);
    await openPanel(card);
    const preset = card.getByRole('combobox', { name: 'Preset', exact: true });
    await expect(preset).toHaveValue('custom');
    await preset.selectOption('statement');
    await expect(folding).toBeChecked();
    await button(card, 'Done').click();
    await expect(value).toHaveCount(0);
    await card.getByRole('button', { name: /^Investing \(/ }).click();
    await expect(value).toBeVisible();
    for (const mode of ['sections', 'none', 'all']) {
      await openPanel(card);
      const lines = card.getByLabel('Horizontal lines');
      if (mode !== 'sections') await lines.selectOption(mode);
      await expect(lines).toHaveValue(mode);
      await button(card, 'Done').click();
      await expect(group).toHaveCSS('border-top-width', mode === 'none' ? '0px' : '1px');
      await expect(detail).toHaveCSS('border-top-width', mode === 'all' ? '1px' : '0px');
      await expect(detail).toHaveCSS('border-bottom-width', '0px');
      await expect(scroll).toHaveJSProperty('scrollLeft', 0);
      await expect(card.getByRole('columnheader', { name: 'FY2026-Q3' })).toBeInViewport({ ratio: 0.99 });
      await capture(page, theme + '-' + mode);
    }
  });
});

async function checkPlainReset(card: Locator) {
  const styles = () => card.locator('tbody tr').first().locator('td, th').evaluateAll(cells =>
    cells.map(cell => {
      const { textAlign, paddingLeft, borderTop, borderBottom, fontWeight } = getComputedStyle(cell);
      return [textAlign, paddingLeft, borderTop, borderBottom, fontWeight];
    }));
  const original = await styles();
  expect(original.length).toBeGreaterThan(1);
  await openPanel(card, true);
  const preset = card.getByRole('combobox', { name:'Preset' });
  await preset.selectOption('statement');
  await expect(card.getByLabel('Horizontal lines')).toHaveValue('sections');
  await preset.selectOption('plain');
  await expect(preset).toHaveValue('plain');
  await button(card, 'Done').click();
  await expect.poll(styles).toEqual(original);
}

test('Plain Pivot restores ordinary grouped cell styles', async ({ page }) => {
  const file = '22222222-2222-4222-8222-222222222222.csv';
  await seedCards(page, [{
    id:'sales', widgetId:'local_table', backendId:'builtin', params:{file,label:'Sales'},
    layout:{x:0,y:0,w:40,h:14}, tableDefinition:{table:{pivot:{
      enabled:true, grouping:['region'], split:[], aggregationFns:{revenue:'sum'}
    }}, search:''}
  }], { ['files/' + file]: 'region,revenue\nEast,13\nWest,37\n' });
  const card = page.getByRole('article');
  await expect(button(card, 'Expand East')).toBeVisible();
  await checkPlainReset(card);
});

test('template and Statement preserve company columns, errors and separate settings', async ({ page }) => {
  const { statement, ids } = fixture();
  statement.layout = 'lines-by-company';
  statement.bindings.shape = 'long';
  statement.bindings.mappings = [];
  statement.bindings.longFields = { itemFieldId: 'item', valueFieldId: 'amount' };
  statement.bindings.currencyFieldId = 'currency';
  statement.overrides.labels[ids.line('calculated_gross_profit')] = 'Profit';
  const file = '11111111-1111-4111-8111-111111111111.csv';
  const csv = 'symbol,period,date,year,start,end,item,amount,currency\n' +
    ['ACME', 'BETA'].flatMap(symbol => ['revenue', 'cost_of_revenue'].map((line, i) =>
      [symbol,'FY','2025-12-31',2025,'2025-01-01','2025-12-31',ids.line(line),i ? 60 : 100,
        i && symbol === 'BETA' ? 'EUR' : 'USD'].join(','))).join('\n');
  // Company columns belong to the Pivot grid. The Statement projection uses
  // period columns, so compare each company page of the very same model.
  const cards = ['both', 'ACME', 'BETA'].map((id, i) => ({
    id, widgetId: 'local_table', backendId: 'builtin', params: { file, label: id },
    layout: { x: 0, y: 12 * i, w: 40, h: 12 }, tableDefinition: {
      table: {}, search: '', analytical: i === 0 ? statement : {
        ...statement, layout: undefined, page: { categoryId: ids.company, memberKeys: [pivotValueKey(id)] },
      },
    },
  }));
  await seedCards(page, cards, { ['files/' + file]: csv });
  const articles = page.getByRole('article');
  const pivot = articles.first();
  await button(pivot, 'Expand Profit').click();
  await expect(pivot.getByRole('columnheader', { name: 'FY2025' })).toBeVisible();
  await expect(pivot.getByRole('columnheader', { name: /ACME|BETA/ })).toHaveText(['ACME', 'BETA']);
  const row = (card: Locator) => card.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Profit', exact: true }) });
  const error = /Mixed currency contexts/;
  await expect(row(pivot).getByRole('cell').nth(2)).toHaveText('40');
  await expect(row(pivot).getByRole('cell').nth(3)).toHaveAccessibleName(error);
  await capture(page, 'company-pivot');
  await checkPlainReset(pivot);
  for (const index of [1, 2]) {
    const card = articles.nth(index);
    await button(card, 'Expand Profit').click();
    await expect(card.getByRole('columnheader', { name: 'FY2025' })).toBeVisible();
    const expected = index === 1 ? '40' : error;
    await expect(row(card).getByRole('cell', { name: expected })).toBeVisible();
    await openPanel(card, true);
    await card.getByLabel('Horizontal lines').selectOption('none');
    await button(card, 'Done').click();
    const view = card.getByRole('combobox', { name: 'View', exact: true });
    await view.selectOption('statement');
    await expect(card.getByRole('columnheader', { name: 'FY2025' })).toBeVisible();
    if (index === 1) await expect(row(card).getByRole('cell', { name: '40' })).toBeVisible();
    else await expect(row(card).getByRole('cell', { name: '#ERROR' })).toHaveAttribute('title', error);
    await capture(page, 'company-statement-' + index);
    await openPanel(card);
    await expect(card.getByLabel('Horizontal lines')).toHaveValue('sections');
    await button(card, 'Done').click();
    await view.selectOption({ label: 'Table' });
    await openPanel(card, true);
    await expect(card.getByLabel('Horizontal lines')).toHaveValue('none');
    await button(card, 'Done').click();
  }
});

async function exportRows(page: Page, card: Locator, format: 'CSV' | 'JSON' | 'Excel') {
  const writes = () => page.evaluate(async () => {
    const path = '/src/test/memfs.ts';
    const fs: typeof import('../src/test/memfs') = await import(path);
    return fs.__writes().filter(name => name.startsWith('exports/'));
  });
  const before = (await writes()).length;
  await card.hover();
  await button(card, 'Card menu').click();
  await page.getByRole('menuitem', { name: 'Export ▸', exact: true }).click();
  await page.getByRole('menuitem', { name: format, exact: true }).click();
  await expect.poll(writes).toHaveLength(before + 1);
  const name = (await writes())[before];
  if (format === 'JSON') return JSON.parse((await memfs(page).read(name))!);
  const bytes = await page.evaluate(async file => {
    const path = '/src/test/memfs.ts';
    const fs: typeof import('../src/test/memfs') = await import(path);
    return [...await fs.readFile(file)];
  }, name);
  const book = XLSX.read(Buffer.from(bytes), { type: 'buffer' });
  return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
}

test('folded Statement exports still include the reported values without a backend refresh', async ({ page }) => {
  let requests = 0;
  await page.route('**/bigtable*', route => {
    requests++;
    return route.fulfill({ json: [
      { fiscal_year: 2026, fiscal_period: 'Q3', net_cash_from_operating_activities: 0, capital_expenditure: -5 },
      { fiscal_year: 2026, fiscal_period: 'TTM', net_cash_from_operating_activities: 33, capital_expenditure: -18 },
    ] });
  });
  await seedCards(page, [{ id: 'cash', widgetId: 'bigtable', backendId: 'b1', params: {}, layout: { x: 0, y: 0, w: 40, h: 22 } }]);
  const card = page.getByRole('article');
  await card.getByRole('combobox', { name: 'View', exact: true }).selectOption('statement');
  const value = card.getByRole('cell', { name: '-18', exact: true });
  await expect(value).toBeVisible();
  const count = requests;
  expect(count).toBeGreaterThan(0);
  const snapshot = async () => {
    const rows = [];
    for (const format of ['CSV', 'JSON', 'Excel'] as const) {
      const data = await exportRows(page, card, format);
      expect(data).toContainEqual(expect.objectContaining({ 'Line item': 'Capital Expenditure', 'FY2026-TTM': -18 }));
      expect(data).toContainEqual(expect.objectContaining({ 'FY2026-Q3': 0 }));
      rows.push(data);
    }
    return rows;
  };
  const before = await snapshot();
  await openPanel(card);
  await card.getByLabel('Horizontal lines').selectOption('none');
  await button(card, 'Done').click();
  await button(card, 'Investing').click();
  await expect(value).toHaveCount(0);
  expect(await snapshot()).toEqual(before);
  expect(requests).toBe(count);
});

test('styling keeps the selected source row and linked table values', async ({ page }) => {
  const file = '11111111-1111-4111-8111-111111111111.csv';
  const source = {
    id: 'sales', widgetId: 'local_table', backendId: 'builtin', params: { file, label: 'Sales' },
    layout: { x: 0, y: 0, w: 40, h: 14 }, tableDefinition: { table: {}, search: '' },
  };
  await seedCards(page, [source, {
    ...source, id: 'linked', title: 'Linked', params: {}, linkedSource: { kind: 'widget', sourceWidgetId: 'sales' },
    layout: { x: 0, y: 14, w: 40, h: 12 },
  }], { ['files/' + file]: 'region,revenue\nEast,13\nWest,37\n' });
  const root = page.getByRole('article').first();
  const linked = page.getByRole('article').last();
  const selected = root.getByRole('checkbox', { name: 'Select row 1' });
  await selected.click();
  await expect(selected).toBeChecked();
  // East is visible even before the selection reaches the linked worker.
  const rows = linked.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(linked.getByRole('cell', { name: 'East' })).toBeVisible();
  await expect(linked.getByRole('cell', { name: '13', exact: true })).toBeVisible();
  const before = await rows.allInnerTexts();
  await openPanel(root, true);
  await expect(root.getByRole('switch', { name: 'Collapsible sections' })).toBeDisabled();
  await root.getByRole('combobox', { name: 'Preset' }).selectOption('statement');
  await expect(root.getByLabel('Horizontal lines')).toHaveValue('sections');
  await button(root, 'Done').click();
  await expect(selected).toBeChecked();
  await expect.poll(() => rows.allInnerTexts()).toEqual(before);
});
