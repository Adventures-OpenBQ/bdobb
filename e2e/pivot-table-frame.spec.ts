// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { seedApp, defaultSeed, read } from './fixtures';
const dashboard=JSON.parse(readFileSync('e2e/fixtures/pivot-drawer/dashboard.json','utf8'));
const csv=readFileSync('e2e/fixtures/pivot-drawer/fundamentals_q.csv','utf8');
// Keep Chromium's real scrollbar visible in visual evidence (headless hides it by default).
test.use({launchOptions:{ignoreDefaultArgs:['--hide-scrollbars']}});
const labelField='\x1egroup';
for(const theme of ['dark','light'])test(`real worker table frame in ${theme}`,async({page},testInfo)=>{
 const fixture=structuredClone(dashboard);const model=fixture.tabs[0].cards[0].tableDefinition.analytical;
 model.categories=model.categories.filter((c:{id:string})=>c.id!=='c_fq');
 model.formulas.find((f:{id:string})=>f.id==='f_var').ast.right.selectors[0].memberKey='["string","Absent budget"]';
 await page.setViewportSize({width:1440,height:1000});await seedApp(page,{...defaultSeed(),'dashboards/d1.json':JSON.stringify(fixture),'files/00000000-0000-0000-0000-000000000001.csv':csv,'settings.json':JSON.stringify({theme})});
 const card=page.locator('.widget-card');const table=card.locator('.table-execution-layout');const scroll=table.locator('.table-scroll');const footer=card.locator('.pivot-footer-strip');
 await expect(card.getByRole('button',{name:/^Expand /}).first()).toBeVisible();
 await card.evaluate(el=>{(el as HTMLElement).style.width='600px';});
 await expect(scroll).toHaveAttribute('data-overflow-right','');
 const geometry=()=>table.evaluate((el,labelField)=>{const find=(section:string)=>[...el.querySelectorAll<HTMLElement>(`${section} [data-field]`)].find(c=>c.dataset.field===labelField)!;const header=find('thead');const body=find('tbody');const total=find('tfoot');const gutter=el.querySelector<HTMLElement>('th[data-selection-gutter]')!;return {headerLeft:header.getBoundingClientRect().left,bodyLeft:body.getBoundingClientRect().left,totalLeft:total.getBoundingClientRect().left,gutterWidth:gutter.getBoundingClientRect().width,offset:parseFloat(header.style.left),bodyOffset:parseFloat(body.style.left),totalOffset:parseFloat(total.style.left),labelPinned:header.classList.contains('pin-left'),measurePinned:[...el.querySelectorAll('thead th[data-field]')].filter(c=>(c as HTMLElement).dataset.field!==labelField&&c.classList.contains('pin-left')).length};},labelField);
 const before=await geometry();expect(before.labelPinned).toBe(true);expect(before.measurePinned).toBe(0);expect(before.offset).toBeCloseTo(before.gutterWidth,1);expect(before.bodyOffset).toBe(before.offset);expect(before.totalOffset).toBe(before.offset);
 const count=await scroll.evaluate(el=>{const edge=el.getBoundingClientRect().left+el.clientLeft+el.clientWidth;return [...el.querySelectorAll('th[data-field]')].filter(c=>!c.classList.contains('pin-left')&&!c.classList.contains('pin-right')&&c.getBoundingClientRect().right>edge+1).length;});await expect(footer.getByRole('button',{name:`+${count} columns`,exact:true})).toBeVisible();
 for(const name of ['Filter rows','Pivot','Clear selection']) {
  await expect(footer.getByRole('button',{name,exact:true})).toBeVisible();
  await expect(card.getByRole('button',{name,exact:true})).toHaveCount(1);
 }
 await expect(footer.getByText('0 selected')).toBeVisible();
 const scrollbar=await scroll.evaluate(el=>({height:getComputedStyle(el,'::-webkit-scrollbar').height,thumb:getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor}));await testInfo.attach('scrollbar-style',{body:JSON.stringify(scrollbar),contentType:'application/json'});
 await card.screenshot({path:testInfo.outputPath('08-member-comparison.png')});
 await scroll.evaluate(el=>el.scrollLeft=el.scrollWidth-el.clientWidth);await expect(scroll).not.toHaveAttribute('data-overflow-right');await expect(footer.locator('.table-overflow-chip')).toBeDisabled();
 const after=await geometry();expect(after.headerLeft).toBeCloseTo(before.headerLeft,1);expect(after.bodyLeft).toBeCloseTo(before.bodyLeft,1);expect(after.totalLeft).toBeCloseTo(before.totalLeft,1);expect(await table.locator('.table-total-scroll').evaluate(el=>el.scrollLeft)).toBeCloseTo(await scroll.evaluate(el=>el.scrollLeft),1);
 await card.screenshot({path:testInfo.outputPath('08b-scrolled-right.png')});
 const errors=table.locator('tbody td.cell-error');await expect(errors.first()).toBeVisible();await expect(errors.first()).toContainText('⚠ #ERROR');for (const section of ['tbody', 'tfoot']) {
  const cell = table.locator(`${section} td.cell-error`).first();
  const title = await cell.getAttribute('title');
  expect(title).toMatch(/.+: .+/);
  const name = `Error: ${title!.slice(title!.indexOf(': ') + 2)}`;
  await expect(cell.getByRole('img', { name, exact: true })).toHaveCount(1);
  const snapshot = await cell.ariaSnapshot();
  expect(snapshot).toContain(`img "${name}"`);
  writeFileSync(testInfo.outputPath(`${section}-error-accessibility.txt`), snapshot);
  await testInfo.attach(`${section}-error-accessibility`, { body: snapshot, contentType: 'text/plain' });
 }await expect(errors.first()).toHaveAttribute('title',/.+: .+/);await expect(table.locator('tfoot td.cell-error').first()).toContainText('⚠ #ERROR');
 await testInfo.attach('frame-geometry',{body:JSON.stringify({theme,before,after,count,errors:await errors.evaluateAll(cells=>cells.map(cell=>({title:cell.getAttribute('title'),accessible:cell.querySelector('[aria-label]')?.getAttribute('aria-label')})))},null,2),contentType:'application/json'});
 await card.screenshot({path:testInfo.outputPath('09-comparison-error.png')});
 // The table is as wide as its columns (bdobb#10, user-approved 2026-10-09): a wider card
 // leaves overflow = column sizes minus the visible width, and the chip shows while it overflows.
 await card.evaluate(el=>{(el as HTMLElement).style.width='1400px';});await scroll.evaluate(el=>el.scrollLeft=0);
 const overflow=()=>scroll.evaluate(el=>{const t=el.querySelector<HTMLElement>('table.widget-table.sized')!;return {actual:el.scrollWidth-el.clientWidth,expected:Math.max(0,parseFloat(t.style.width)-el.clientWidth)};});
 await expect.poll(async()=>{const o=await overflow();return Math.abs(o.actual-o.expected);}).toBeLessThan(2);
 const {expected}=await overflow();
 if(expected>1){await expect(scroll).toHaveAttribute('data-overflow-right','');await expect(footer.locator('.table-overflow-chip')).toBeVisible();}
 else{await expect(scroll).not.toHaveAttribute('data-overflow-right');await expect(footer.locator('.table-overflow-chip')).toHaveCount(0);}
});

test('Quote keeps selection, filter, Pivot and overflow together below the scrolling rows', async ({page}, testInfo) => {
 const fixture = structuredClone(dashboard);
 const quote = fixture.tabs[0].cards[0];
 quote.title = 'Quote';
 delete quote.tableDefinition.analytical;
 const rows = [
  'Symbol,Asset Type,Name,Exchange,Currency,Country,Sector,Industry',
  'AAPL,EQUITY,Apple Inc.,NMS,USD,US,Technology,Consumer Electronics',
  'MSFT,EQUITY,Microsoft Corporation,NMS,USD,US,Technology,Software',
 ].join('\n');
 await seedApp(page,{...defaultSeed(),'dashboards/d1.json':JSON.stringify(fixture),'files/00000000-0000-0000-0000-000000000001.csv':rows,'settings.json':JSON.stringify({theme:'light'})});
 const card = page.locator('.widget-card');
 await card.evaluate(el => Object.assign((el as HTMLElement).style, {width:'660px',height:'410px'}));
 const footer = card.locator('.pivot-footer-strip');
 const scroll = card.locator('.table-scroll');
 const more = footer.locator('.table-overflow-chip');
 const filter = footer.getByRole('button',{name:'Filter rows'});
 const toggle = footer.getByRole('button',{name:'Pivot',exact:true});
 const nav = footer.getByRole('group',{name:'Column navigation'});
 const start = nav.getByRole('button',{name:'First column'});
 const previous = nav.getByRole('button',{name:'Previous column'});
 const next = nav.getByRole('button',{name:'Next column'});
 const end = nav.getByRole('button',{name:'Last column'});
 await expect(footer.getByText('Pivot off')).toBeVisible();
 await expect(footer.locator('[aria-label="Filter rows"] + .table-column-nav')).toBeVisible();
 await expect(start).toBeDisabled();
 await expect(previous).toBeDisabled();
 await expect(more).toBeVisible();
 const bounds = await footer.boundingBox();
 expect(bounds!.height).toBeLessThanOrEqual(22);
 expect(bounds!.y).toBeGreaterThanOrEqual((await scroll.boundingBox())!.y + (await scroll.boundingBox())!.height - 1);
 await expect(footer).toBeInViewport();
 await expect(footer.locator('button button')).toHaveCount(0);
 await expect(footer.getByText('Edit')).toHaveCount(0);
 await expect(footer.locator('.pivot-toggle:last-child')).toBeVisible();
 await card.screenshot({path:testInfo.outputPath('quote.png')});
 await card.evaluate(el => { (el as HTMLElement).style.width='326px'; });
 const clear = footer.getByRole('button',{name:'Clear selection'});
 await expect(clear).toHaveAttribute('title','Clear selection');
 await expect(clear.locator('svg')).toBeVisible();
 await expect(clear).toBeDisabled();
 await expect(footer.getByRole('button',{name:/^\+\d+ columns$/})).toBeVisible();
 expect(await footer.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
 await card.screenshot({path:testInfo.outputPath('quote-narrow.png')});
 await card.evaluate(el => { (el as HTMLElement).style.width='660px'; });
 const first = card.getByRole('checkbox',{name:'Select row 1',exact:true});
 await first.click();
 await expect(first).toBeChecked();
 await expect(footer.getByText('1 selected')).toBeVisible();
 const position = () => scroll.evaluate(el => el.scrollLeft);
 const width = await scroll.locator('th[data-field]').first().evaluate(el => el.getBoundingClientRect().width);
 await next.click();
 await expect.poll(position).toBeCloseTo(width,0);
 await expect(more).toContainText('+3');
 await previous.click();
 await expect.poll(position).toBe(0);
 await end.click();
 await expect.poll(()=>scroll.evaluate(el=>el.scrollWidth-el.clientWidth-el.scrollLeft)).toBeLessThanOrEqual(1);
 await expect(next).toBeDisabled();
 await expect(end).toBeDisabled();
 await expect(previous).toBeEnabled();
 await start.click();
 await expect.poll(position).toBe(0);
 await expect(footer.getByText('1 selected')).toBeVisible();
 await more.click();
 await expect.poll(()=>scroll.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
 await clear.click();
 await expect(footer.getByText('0 selected')).toBeVisible();
 await filter.click();
 await expect(scroll.locator('.filter-row')).toBeVisible();
 await filter.click();
 await expect(scroll.locator('.filter-row')).toBeHidden();
 await scroll.evaluate(el => { el.scrollLeft=0; });
 await expect(more).toBeVisible();
 await expect(toggle).toHaveAttribute('aria-expanded','false');
 await toggle.click();
 await expect(card.locator('.pivot-drawer')).toBeVisible();
 await card.getByRole('tab',{name:'Saved',exact:true}).click();
 const name = card.getByRole('textbox',{name:'Configuration name'});
 await name.fill('  Morning watchlist  ');
 await card.getByRole('button',{name:'Save name'}).click();
 const storedName = async () => JSON.parse((await read(page,'dashboards/d1.json'))!).tabs[0].cards[0].tableDefinition.table.configurationName;
 await expect.poll(storedName).toBe('Morning watchlist');
 await expect(footer.locator('.pivot-footer-summary')).toHaveText('Morning watchlist');
 await toggle.click();
 await expect(card.locator('.pivot-drawer')).toBeHidden();
 await card.screenshot({path:testInfo.outputPath('quote-named.png')});
 // Reloading the same page would reapply the original in-memory fixture.
 const reopened = await page.context().newPage();
 await seedApp(reopened, {...defaultSeed(),'dashboards/d1.json':(await read(page,'dashboards/d1.json'))!,'files/00000000-0000-0000-0000-000000000001.csv':rows});
 const savedFooter = reopened.locator('.pivot-footer-strip');
 await expect(savedFooter.locator('.pivot-footer-summary')).toHaveText('Morning watchlist');
 await savedFooter.getByRole('button',{name:'Pivot',exact:true}).click();
 await reopened.getByRole('tab',{name:'Saved',exact:true}).click();
 const savedInput = reopened.getByRole('textbox',{name:'Configuration name'});
 await expect(savedInput).toHaveValue('Morning watchlist');
 await savedInput.fill('');
 await reopened.getByRole('button',{name:'Save name'}).click();
 await expect(savedFooter.locator('.pivot-footer-summary')).toHaveText('Pivot off');
 await expect.poll(async()=>JSON.parse((await read(reopened,'dashboards/d1.json'))!).tabs[0].cards[0].tableDefinition.table.configurationName).toBeUndefined();
 await reopened.close();
});
