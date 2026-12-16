// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from '@playwright/test';
import { defaultSeed, read, seedApp } from './fixtures';

test('Pivot folds offscreen groups and keeps the keyboard heading anchored', async ({page}) => {
  const seed = defaultSeed();
  const file = '22222222-2222-4222-8222-222222222222.csv';
  seed['files/' + file] = 'region,revenue\n' + Array.from({length:350}, (_,i) => 'Region' + String(i).padStart(3,'0') + ',' + (i+1)).join('\n');
  seed['dashboards/d1.json'] = JSON.stringify({
    id:'d1', name:'Regions', tabs:[{id:'t1', name:'Sales', cards:[{
      id:'sales', widgetId:'local_table', backendId:'builtin', params:{file,label:'Sales'},
      layout:{x:0,y:0,w:40,h:22}, tableDefinition:{table:{pivot:{
        enabled:true, grouping:['region'], split:[], aggregationFns:{revenue:'sum'}
      }}, search:''}
    }]}]
  });
  await seedApp(page, seed);
  const card = page.getByRole('article');
  const button = (name:string) => card.getByRole('button',{name,exact:true});
  await expect(button('Expand Region000')).toBeVisible();
  async function openPanel() {
    await card.hover();
    await button('Pivot').click();
    await card.getByRole('tab',{name:'Presentation'}).click();
  }
  await openPanel();
  await card.getByRole('combobox',{name:'Preset'}).selectOption('statement');
  const lines = card.getByLabel('Horizontal lines');
  await expect(lines).toHaveValue('sections');
  await lines.selectOption('none');
  await expect(lines).toHaveValue('none');
  await lines.selectOption('all');
  await expect(lines).toHaveValue('all');
  await expect.poll(async () => JSON.parse(await read(page,'dashboards/d1.json') ?? '{}').tabs[0].cards[0].pivotPresentation?.pivot?.lines).toBe('all');
  await button('Expand all').click();
  await button('Done').click();
  const scroller = card.locator('.table-scroll').first();
  await scroller.evaluate(el => el.scrollTop = 0);
  await expect(button('Collapse Region000')).toBeVisible();
  await scroller.evaluate(el => el.scrollTop = el.scrollHeight);
  await expect(button('Collapse Region349')).toBeVisible();
  const heading = button('Collapse Region346');
  await heading.evaluate(el => el.scrollIntoView({block:'end'}));
  await heading.focus();
  // The virtual window may still contain placeholder rows after scroll/focus.
  // Their late measurements moved scrollTop by 7px in the original WebKit trace.
  // Establish the baseline only after the current window and geometry settle.
  let y = 0;
  await expect.poll(async () => heading.evaluate(async el => {
    const box = el.closest('.table-scroll')!;
    const measure = () => JSON.stringify([el.getBoundingClientRect().top, box.scrollTop, box.scrollHeight]);
    const before = measure();
    for (let frame = 0; frame < 4; frame++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const settled = measure();
    return { stable: before === settled && ![...box.querySelectorAll('td')].some(cell => cell.textContent === 'Loading rows…'), y: el.getBoundingClientRect().top };
  }).then(sample => { y = sample.y; return sample.stable; })).toBe(true);
  await page.keyboard.press('Enter');
  const folded = button('Expand Region346');
  await expect(folded).toBeFocused();
  expect(Math.abs(await folded.evaluate(el => el.getBoundingClientRect().top) - y)).toBeLessThan(2);
  await openPanel();
  await button('Collapse all').click();
  await button('Done').click();
  await scroller.evaluate(el => el.scrollTop = 0);
  await expect(button('Expand Region000')).toBeVisible();
});
