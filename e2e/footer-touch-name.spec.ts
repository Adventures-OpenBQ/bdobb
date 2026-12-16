// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from '@playwright/test';
import {readFileSync}from'node:fs';
import {seedApp,defaultSeed,read}from'./fixtures';
const fixture=JSON.parse(readFileSync('e2e/fixtures/pivot-drawer/dashboard.json','utf8'));
const csv=readFileSync('e2e/fixtures/pivot-drawer/fundamentals_q.csv','utf8');
test('touch configuration name and save retain 44px targets and native-size text',async({browser})=>{
 const context=await browser.newContext({hasTouch:true,viewport:{width:1194,height:834}});
 try{
  const page=await context.newPage();await seedApp(page,{...defaultSeed(),'dashboards/d1.json':JSON.stringify(fixture),'files/00000000-0000-0000-0000-000000000001.csv':csv});
  const card=page.locator('.widget-card');await expect(card.getByRole('button',{name:/^Expand /}).first()).toBeVisible();await card.getByRole('button',{name:'Pivot',exact:true}).click();await card.getByRole('tab',{name:'Saved',exact:true}).click();
  const name=card.getByRole('textbox',{name:'Configuration name',exact:true});const save=card.getByRole('button',{name:'Save name',exact:true});
  for(const target of [name,save])await expect.poll(async()=>(await target.boundingBox())?.height??0).toBeGreaterThanOrEqual(44);
  expect(await name.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  await name.fill('Touch morning');await save.click();await expect(card.locator('.pivot-footer-summary')).toHaveText('Touch morning');await expect.poll(async()=>JSON.parse((await read(page,'dashboards/d1.json'))!).tabs[0].cards[0].tableDefinition.table.configurationName).toBe('Touch morning');
 }finally{await context.close();}
});
