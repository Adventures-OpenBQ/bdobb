// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { dashboardSeed, seedApp } from './fixtures';
import { card, enableSql } from './fixtures/linked-sql';

const sql = readFileSync('examples/sector-heatmap.sql', 'utf8');
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

test('sector heatmap uses adjacent month ends on a ten-year daily snapshot', async ({ page }, info) => {
  const file = '165b9df9-78ed-494c-9962-0db598168bfa.csv';
  const base = { backendId: 'builtin', params: {}, layout: { x: 0, y: 0, w: 40, h: 14 } };
  const source = { ...base, id: 'history', title: 'Daily prices', widgetId: 'local_table', params: { file },
    layout: { ...base.layout, w: 12 } };
  const result = { ...base, id: 'returns', title: 'Monthly matrix', widgetId: 'linked_table',
    layout: { ...base.layout, x: 12, w: 28 },
    linkedSql: { version: 1, sources: [{ alias: 'prices', sourceWidgetId: 'history' }], sql } };
  const chart = { ...base, id: 'grid', title: 'Monthly sector returns (%) · Synthetic example', widgetId: 'linked_chart',
    layout: { ...base.layout, y: 14, h: 22 },
    linkedSource: { kind: 'widget', sourceWidgetId: 'returns' },
    linkedChart: { type: 'heatmap', display: 'grouped', category: 'Sector', pageField: 'Year', measures: months, heatmapPercent: true } };
  const seed = dashboardSeed([source, result, chart]);
  seed['backends.json'] = '[]';
  const lines = ['symbol,date,adjusted_close'];
  for (const [i, symbol] of 'XLB XLC XLE XLF XLI XLK XLP XLRE XLU XLV XLY'.split(' ').entries()) {
    for (let yr = 2016; yr <= 2025; yr++) for (let mo = 1; mo <= 12; mo++) {
      if (symbol === 'XLC' && yr === 2025 && mo === 2) continue;
      for (let day = 1; day <= 21; day++) {
        const cycle = mo > 4 && i !== 5 ? Math.round(4 * Math.sin(mo * (i + 1))) : 0;
        const px = day < 21 ? 90 : yr < 2025 ? 100 : 100 + (i - 5) * Math.min(mo, 4) + cycle;
        lines.push([symbol, [yr, String(mo).padStart(2, '0'), String(day).padStart(2, '0')].join('-'), px].join(','));
      }
    }
  }
  expect(lines.length - 1).toBe(27699);
  seed['files/' + file] = lines.join('\n');
  await page.setViewportSize({ width: 1600, height: 1300 });
  await seedApp(page, seed);
  await expect(card(page, 'Daily prices')).toContainText('XLB');
  const table = card(page, 'Monthly matrix');
  await enableSql(table);
  await table.getByRole('button', { name: 'Hide parameters' }).click();
  await expect(table.getByRole('cell', { name: 'Technology', exact: true }).first()).toBeVisible({ timeout: 15000 });
  const year = card(page, chart.title).getByLabel('Page member', { exact: true });
  await expect(year).toBeVisible({timeout: 3000});
  await expect(year.locator('option')).toHaveText(Array.from({length:10}, (_,i) => String(2016+i)));
  const plot = card(page, chart.title).locator('.js-plotly-plot');
  await expect(plot).toBeVisible();
  const trace = await plot.evaluate(el => {
    const { data, layout } = el as unknown as {
      data: { type: string; z: (number|null)[][]; hovertext: string[][] }[];
      layout: { xaxis: { ticktext: string[] }; yaxis: { ticktext: string[] } };
    };
    return { type: data[0].type, x: layout.xaxis.ticktext, y: layout.yaxis.ticktext,
      z: data[0].z, hover: data[0].hovertext };
  });
  expect(trace.type).toBe('heatmap');
  expect(trace.x).toEqual(months);
  expect(trace.y).toHaveLength(11);
  expect(trace.hover[trace.y.indexOf('Materials')][0]).toContain('-5.00%');
  expect(trace.z[trace.y.indexOf('Materials')].slice(0, 2)).toEqual([-5, -5.26]);
  expect(trace.z[trace.y.indexOf('Technology')]).toEqual(Array(12).fill(0));
  expect(trace.z[trace.y.indexOf('Consumer discretionary')][0]).toBe(5);
  expect(trace.z[trace.y.indexOf('Communication services')].slice(0, 4)).toEqual([-4, null, null, -4.55]);
  await expect(plot.locator('.hm image')).toBeVisible();
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });
  await card(page, chart.title).screenshot({ path: info.outputPath('sector-grid.png') });
  writeFileSync(info.outputPath('dashboard.ax.txt'), await page.locator('body').ariaSnapshot());
  writeFileSync(info.outputPath('result.json'), JSON.stringify({ browser: page.context().browser()?.version(),
    viewport: page.viewportSize(), inputRows: lines.length - 1, trace }));

  const revision = await card(page, chart.title).locator('.linked-chart-renderer').getAttribute('data-delivered-revision');
  const grid = card(page, chart.title).locator('.linked-chart-plot');
  await grid.hover();
  await grid.click();
  await expect(grid).toBeFocused();
  await page.mouse.wheel(0, -120);
  await expect(year.locator('option:checked')).toHaveText('2024');
  const firstCell = () => plot.evaluate(el => (el as unknown as {data: {z:number[][]}[]}).data[0].z[0][0]);
  await expect.poll(firstCell).toBe(0);
  await year.selectOption({label:'2016'});
  await expect.poll(firstCell).toBeNull();
  await year.selectOption({label:'2025'});
  await expect.poll(firstCell).toBe(-4);
  await expect(card(page, chart.title).locator('.linked-chart-renderer')).toHaveAttribute('data-delivered-revision', revision!);
});
