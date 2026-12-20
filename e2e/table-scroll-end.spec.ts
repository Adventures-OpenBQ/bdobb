// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from '@playwright/test';
import { seedCards } from './fixtures';

test('a mixed-height virtual table reaches the last row and stays at the requested edge', async ({ page }) => {
  await seedCards(page, []);
  await page.locator('.dashboard-grid').waitFor();
  await page.evaluate(() => {
    const csv = ['Item,Quantity', ...Array.from({length: 3000}, (_, i) => 'Item-' + i + ',1')].join('\n');
    const transfer = new DataTransfer();
    transfer.items.add(new File([csv], 'mixed-grid.csv', {type: 'text/plain'}));
    const area = document.querySelector('main.dashboard-area')!;
    for (const type of ['dragover', 'drop']) {
      area.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: transfer}));
    }
  });
  const box = page.locator('.widget-card').filter({hasText: 'mixed-grid.csv'}).locator('.table-scroll').first();
  await expect(box.getByText('Item-0', {exact:true})).toBeVisible();
  const extent = await box.evaluate(el => el.scrollHeight);
  const larger = await page.addStyleTag({content: '.table-scroll tr[data-row-id] td {font-size:20px!important;line-height:34px!important}'});
  await expect.poll(() => box.evaluate(el => el.scrollHeight)).toBeGreaterThan(extent * 1.3);
  await larger.evaluate(el => { el.parentNode?.removeChild(el); });
  await expect.poll(() => box.evaluate(el => el.scrollHeight)).toBe(extent);
  const mixed = await page.addStyleTag({content: '.table-scroll tr[data-row-id]:nth-child(3n) td {font-size:20px!important;line-height:34px!important}'});
  await expect.poll(() => box.evaluate(el => new Set(Array.from(el.querySelectorAll('tr[data-row-id]'), row => row.getBoundingClientRect().height)).size)).toBe(2);
  await box.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(box.getByText('Item-2999', {exact:true})).toBeInViewport({ratio: 1});
  await expect.poll(() => box.evaluate(el => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop))).toBeLessThanOrEqual(1);
  // Leave the bottom before a subsequent resize. Do not snap back to the end.
  await box.evaluate(el => { el.scrollTop -= 600; });
  await expect(box.getByText('Item-2999', {exact:true})).not.toBeInViewport();
  await mixed.evaluate(el => { el.parentNode?.removeChild(el); });
  await expect.poll(() => box.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeGreaterThan(1);
  await box.evaluate(el => { el.scrollTop = 0; });
  await expect(box.getByText('Item-0', {exact:true})).toBeInViewport();
  await expect.poll(() => box.evaluate(el => el.scrollTop)).toBe(0);
});
