// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {test,expect} from '@playwright/test';
import {dashboardSeed,seedApp} from './fixtures';
import {enableSql,runtimePath} from './fixtures/linked-sql';
import {writeFile} from 'node:fs/promises';
test('last pivot group deselection publishes zero SQL rows and Clear selection restores the join',async({page},info)=>{
 await page.setViewportSize({width:1600,height:1250});
 const pivot={enabled:true,grouping:['sector'],split:[],expanded:{},aggregationFns:{quantity:'sum'}};
 const cards=[{id:'groups',widgetId:'local_table',backendId:'builtin',title:'Grouped holdings',params:{file:'11111111-1111-4111-8111-111111111111.csv'},layout:{x:0,y:0,w:20,h:16},table:{pivot},tableDefinition:{table:{pivot},search:''}},
 {id:'lookup',widgetId:'local_table',backendId:'builtin',title:'Lookup',params:{file:'22222222-2222-4222-8222-222222222222.csv'},layout:{x:20,y:0,w:20,h:10}},
 {id:'join',widgetId:'linked_table',backendId:'builtin',title:'Joined groups',params:{},layout:{x:0,y:16,w:40,h:15},linkedSql:{version:1,sources:[{alias:'grouped',sourceWidgetId:'groups'},{alias:'lookup',sourceWidgetId:'lookup'}],sql:'SELECT g.quantity AS quantity, l.multiplier FROM grouped.presented AS g JOIN lookup AS l ON g.quantity = l.quantity ORDER BY g.quantity'}}];
 const seed=dashboardSeed(cards);seed['files/11111111-1111-4111-8111-111111111111.csv']='sector,quantity\nTech,2\nTech,3\nEnergy,4\n';seed['files/22222222-2222-4222-8222-222222222222.csv']='quantity,multiplier\n5,10\n4,20\n';await seedApp(page,seed);
 const source=page.locator('.widget-card').filter({has:page.locator('.card-title',{hasText:'Grouped holdings'})});
 const joined=page.locator('.widget-card').filter({has:page.locator('.card-title',{hasText:'Joined groups'})});
 await expect(source.getByRole('button',{name:'Expand Tech',exact:true})).toBeVisible();
 await enableSql(joined);const hide=joined.getByRole('button',{name:'Hide parameters'});if(await hide.isVisible())await hide.click();
 const rows=joined.getByRole('row',{name:/^Select row /});await expect(rows).toHaveCount(2);
 const checkbox=source.getByRole('row',{name:/Expand Tech/}).getByRole('checkbox');await checkbox.click();await expect(checkbox).toBeChecked();await expect(rows).toHaveCount(1);await expect(joined.getByRole('cell',{name:'10',exact:true})).toBeVisible();
 await checkbox.click();await expect(checkbox).not.toBeChecked();await expect(rows).toHaveCount(0);
 const path=await runtimePath(page);const state=()=>page.evaluate(async p=>{const v=(await import(p)).tableExecutionStore.readView('d1','join');return {status:v.status,stale:v.stale,error:v.error??null};},path);
 await expect.poll(async()=>{const s=await state();return [s.stale,s.error];}).toEqual([false,null]);await expect(joined).not.toContainText(/SQL_QUERY|Showing previous|stale result/i);
 await page.screenshot({path:info.outputPath('empty.png')});await writeFile(info.outputPath('empty.ax.txt'),await page.locator('body').ariaSnapshot());await writeFile(info.outputPath('empty-state.json'),JSON.stringify(await state()));
 await source.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(rows).toHaveCount(2);await expect(joined.getByRole('cell',{name:'10',exact:true})).toBeVisible();await expect(joined.getByRole('cell',{name:'20',exact:true})).toBeVisible();await expect.poll(async()=>{const s=await state();return [s.stale,s.error];}).toEqual([false,null]);
 await page.screenshot({path:info.outputPath('restored.png')});await writeFile(info.outputPath('restored.ax.txt'),await page.locator('body').ariaSnapshot());
});
