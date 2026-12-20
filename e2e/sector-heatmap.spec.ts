// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { dashboardSeed, memfs, openRail, seedApp } from './fixtures';
import { card, closeSqlEditor, enableSql, openSqlEditor, origin, runtimePath, sqlText } from './fixtures/linked-sql';

const sql = readFileSync('examples/sector-heatmap.sql', 'utf8');
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

test('yfinance catalog app synchronizes the monthly pivot and heatmap on adjacent month ends', async ({ page }, info) => {
  test.setTimeout(60000);
  const apps = JSON.parse(readFileSync('docs/examples/v5.0.0-yfinance-sector-returns.apps.json','utf8'));
  const widget = 'openbq_sector_prices';
  const chart = card(page, 'Monthly sector returns');
  const seed = dashboardSeed([]);
  seed['backends.json'] = JSON.stringify([{id:'api',name:'V5',baseUrl:origin,authLocation:'header',validateWidgets:false}]);
  const results: { symbol: string; date: string; adjusted_close: number }[] = [];
  for (const [i, symbol] of 'XLB XLC XLE XLF XLI XLK XLP XLRE XLU XLV XLY'.split(' ').entries()) {
    for (let yr = 2016; yr <= 2025; yr++) for (let mo = 1; mo <= 12; mo++) {
      if (symbol === 'XLC' && yr === 2025 && mo === 2) continue;
      for (let day = 1; day <= 21; day++) {
        const cycle = mo > 4 && i !== 5 ? Math.round(4 * Math.sin(mo * (i + 1))) : 0;
        const px = day < 21 ? 90 : yr < 2025 ? 100 : 100 + (i - 5) * Math.min(mo, 4) + cycle;
        const date = [yr, String(mo).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
        results.push({symbol, date, adjusted_close: px});
      }
    }
  }
  expect(results).toHaveLength(27699);
  const endpoint = '/api/v1/openbq/sector-prices';
  let requests = 0;
  await page.context().route(origin+'/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === endpoint) requests++;
    const json = url.pathname === '/widgets.json' ? {[widget]:{
      name:'Daily prices',type:'table',endpoint,params:[],
    }} : url.pathname === '/apps.json' ? apps : url.pathname === endpoint
      ? {rows:results,completeness:'complete',receipt:{interval:'1d'}} : {};
    await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json});
  });
  await page.setViewportSize({width:1280,height:720});
  await seedApp(page, seed);
  await openRail(page);
  await page.locator('nav.left-rail').getByRole('button',{name:'Apps'}).click();
  await page.getByRole('button',{name:'Open yfinance sector returns'}).click();
  await expect(card(page,'Daily prices')).toContainText('XLB');
  expect(requests).toBeGreaterThan(0);
  const table = card(page, 'Sector returns SQL');
  const matrix = card(page, 'Monthly matrix (%)');
  await expect(table).toContainText('review required');
  // Delay the real matrix's first row delivery beyond Playwright's default
  // expectation window; retain the executor object and all actual row values.
  const matrixId = await matrix.getAttribute('data-card-id');
  expect(matrixId).toBeTruthy();
  await page.evaluate(async ({path, matrixId}) => {
    const {tableExecutionStore: store} = await import(path) as typeof import('../src/stores/tableExecutionStore');
    const read = store.readExecutor.bind(store);
    const wrapped = new WeakSet<object>();
    let delayed = false;
    store.readExecutor = (dashboardId, widgetId) => {
      const executor = read(dashboardId, widgetId);
      if (executor && widgetId === matrixId && !wrapped.has(executor)) {
        wrapped.add(executor);
        const rows = executor.rows.bind(executor);
        executor.rows = async (...args) => {
          if (!delayed) {
            delayed = true;
            document.documentElement.dataset.qaMatrixRows = 'held';
            await new Promise<void>((resolve, reject) => {
              let timer: ReturnType<typeof setTimeout> | undefined;
              const signal = args[2];
              const close = () => {
                if (timer) clearTimeout(timer);
                document.removeEventListener('qa-deliver-matrix-rows', release);
                signal?.removeEventListener('abort', abort);
              };
              const release = () => { timer = setTimeout(() => { close(); resolve(); }, 6000); };
              const abort = () => { close(); reject(new DOMException('Aborted', 'AbortError')); };
              document.addEventListener('qa-deliver-matrix-rows', release, {once:true});
              signal?.addEventListener('abort', abort, {once:true});
              if (signal?.aborted) abort();
            });
          }
          return rows(...args);
        };
      }
      return executor;
    };
  }, {path:await runtimePath(page), matrixId});
  const dialog = await openSqlEditor(table);
  expect(await sqlText(dialog)).toBe(sql);
  await dialog.getByRole('region', { name: 'Local review' }).getByRole('button', { name: 'Enable locally', exact: true }).click();
  await closeSqlEditor(dialog);
  await table.getByRole('button', { name: 'Hide parameters' }).click();
  await expect(table.getByRole('cell', { name: 'Technology', exact: true }).first()).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.qaMatrixRows), {timeout:15000}).toBe('held');
  await page.evaluate(() => document.dispatchEvent(new Event('qa-deliver-matrix-rows')));
  // Rows can still be queued after the source card has completed. Keep the
  // real delivered-value assertion bounded beyond the controlled six-second read.
  await expect(matrix).toContainText('Communication services', {timeout:15000});
  const initialRequests = requests;
  const year = chart.getByLabel('Page member', { exact: true });
  await expect(year).toBeVisible({timeout: 3000});
  await expect(year.locator('option')).toHaveText(Array.from({length:10}, (_,i) => String(2016+i)));
  const plot = chart.locator('.js-plotly-plot');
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
  // Enabling SQL scrolls to the source cards below the synchronized pair.
  await page.locator('.dashboard-scroll').evaluate(el => { el.scrollTop = 0; });
  const checkFit = async (target = page) => {
    const chart = card(target, 'Monthly sector returns');
    const matrix = card(target, 'Monthly matrix (%)');
    await expect(chart).toBeInViewport({ ratio: 1 });
    await expect(matrix).toBeInViewport({ ratio: 1 });
    await expect(matrix.locator('.table-scroll > table')).toBeInViewport({ ratio: 1 });
  };
  await checkFit();
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });
  await chart.screenshot({ path: info.outputPath('sector-grid.png') });
  writeFileSync(info.outputPath('dashboard.ax.txt'), await page.locator('body').ariaSnapshot());
  writeFileSync(info.outputPath('result.json'), JSON.stringify({ browser: page.context().browser()?.version(),
    viewport: page.viewportSize(), inputRows: results.length, trace }));

  const top = await chart.boundingBox();
  const bottom = await matrix.boundingBox();
  if (!top || !bottom) throw Error('Missing sector example cards');
  await page.screenshot({path:info.outputPath('synchronized.png'),clip:{
    ...top, height: bottom.y + bottom.height - top.y,
  }});
  const checkMatrix = async (selected:string) => {
    await expect(matrix).toContainText(selected);
    const values = await plot.evaluate(el => (el as unknown as {data:{z:(number|null)[][]}[]}).data[0].z);
    await expect.poll(() => matrix.locator('tbody tr').filter({has:page.locator('td[data-field]')}).evaluateAll(rows =>
      rows.map(row => Array.from(row.querySelectorAll<HTMLTableCellElement>('td[data-field]')).map((cell,i) => {
        const text = cell.innerText.trim();
        if (!i) return text.replace('▸','').trim();
        return text === '—' || !text ? null : Number(text);
      })))).toEqual(trace.y.map((sector,i)=>[sector,...values[i]]));
  };
  await expect(matrix.getByRole('columnheader')).toHaveText(['', 'Sector', ...months]);
  await checkMatrix('2025');
  const revision = await chart.locator('.linked-chart-renderer').getAttribute('data-delivered-revision');
  const grid = chart.locator('.linked-chart-plot');
  await grid.hover();
  await grid.click();
  await expect(grid).toBeFocused();
  await page.mouse.wheel(0, -120);
  await expect(year.locator('option:checked')).toHaveText('2024');
  const firstCell = () => plot.evaluate(el => (el as unknown as {data: {z:number[][]}[]}).data[0].z[0][0]);
  await expect.poll(firstCell).toBe(0);
  await checkMatrix('2024');
  await checkFit();
  const fs = memfs(page);
  const path = (await fs.list()).find(key => key.startsWith('dashboards/') && key !== 'dashboards/d1.json');
  expect(path).toBeDefined();
  await expect.poll(async () => JSON.parse((await fs.read(path!))!).groups[0].value).toBe('2024');
  const saved = (await fs.read(path!))!;
  await year.selectOption({label:'2016'});
  await expect.poll(firstCell).toBeNull();
  await checkMatrix('2016');
  await year.selectOption({label:'2025'});
  await expect.poll(firstCell).toBe(-4);
  await checkMatrix('2025');
  expect(requests).toBe(initialRequests);
  await expect(chart.locator('.linked-chart-renderer')).toHaveAttribute('data-delivered-revision', revision!);

  // The saved year and compact rows travel with the dashboard. Execution permission does not.
  const reopened = await page.context().newPage();
  await reopened.setViewportSize(page.viewportSize()!);
  await seedApp(reopened, {'settings.json':'{}', 'backends.json':seed['backends.json'], [path!]:saved});
  const query = card(reopened, 'Sector returns SQL');
  await expect(query).toContainText('review required');
  // Cold reopen has its own executor delivery. Hold the first real matrix read
  // until the assertion begins, so a source-ready status cannot mask the race.
  const reopenedMatrix = card(reopened, 'Monthly matrix (%)');
  const reopenedMatrixId = await reopenedMatrix.getAttribute('data-card-id');
  await reopened.evaluate(async ({path, id}) => {
    const {tableExecutionStore: store} = await import(path) as typeof import('../src/stores/tableExecutionStore');
    const read = store.readExecutor.bind(store);
    const wrapped = new WeakSet<object>();
    let delayed = false;
    store.readExecutor = (dashboardId, widgetId) => {
      const executor = read(dashboardId, widgetId);
      if (executor && widgetId === id && !wrapped.has(executor)) {
        wrapped.add(executor);
        const rows = executor.rows.bind(executor);
        executor.rows = async (...args) => {
          if (!delayed) {
            delayed = true;
            document.documentElement.dataset.qaReopenedMatrixRows = 'held';
            await new Promise<void>(resolve => document.addEventListener('qa-deliver-reopened-matrix',
              () => setTimeout(resolve, 6000), {once:true}));
          }
          return rows(...args);
        };
      }
      return executor;
    };
  }, {path:await runtimePath(reopened), id:reopenedMatrixId});
  await enableSql(query);
  await query.getByRole('button', { name: 'Hide parameters' }).click();
  await expect.poll(() => reopened.evaluate(() => document.documentElement.dataset.qaReopenedMatrixRows),
    {timeout:15000}).toBe('held');
  await reopened.evaluate(() => document.dispatchEvent(new Event('qa-deliver-reopened-matrix')));
  await expect(card(reopened, 'Monthly matrix (%)')).toContainText('2024');
  // A reopened source can be ready before its dependent matrix delivers rows.
  await expect(reopenedMatrix.getByRole('button', { name: 'Expand Technology', exact: true }))
    .toBeVisible({timeout:15000});
  await expect(card(reopened, 'Monthly sector returns').getByLabel('Page member', {exact:true})
    .locator('option:checked')).toHaveText('2024');
  await reopened.locator('.dashboard-scroll').evaluate(el => { el.scrollTop = 0; });
  await checkFit(reopened);
  await reopened.close();
});
