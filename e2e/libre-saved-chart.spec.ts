// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect,test } from '@playwright/test';
import { MOCK_URL,seedCards } from './fixtures';

const recipe={schemaVersion:1,kind:'libre-quick-chart',x:'expiration',ys:['price'],type:'line'};
const columns=[{field:'expiration',cellDataType:'text'},{field:'price',cellDataType:'number'},{field:'open_interest',cellDataType:'number'},{field:'ratio',cellDataType:'number',formatterFn:'normalizedPercent'},{field:'spread',cellDataType:'number',suffix:'bp'}];
const rows=[{expiration:'2027-01',price:22.6516,open_interest:200,ratio:.1,spread:5},{expiration:'2026-12',price:23.2551,open_interest:100,ratio:.234,spread:6}];
type Graph=HTMLElement & {data:Array<{x:unknown[];y:unknown[];type:string;mode?:string;yaxis?:string;offsetgroup?:string}>;_fullLayout:{paper_bgcolor:string;xaxis:{type:string};yaxis:{ticksuffix:string};yaxis2:{ticksuffix:string}}};
test.beforeEach(async({page})=>{
 await page.setViewportSize({width:1300,height:900});
 await page.route(MOCK_URL+'/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/widgets.json')return route.fulfill({json:{curve:{name:'Original Libre curve',type:'table',endpoint:'/owned-curve',data:{dataKey:'results',table:{columnsDefs:columns}}}}});
  if(path==='/owned-curve')return route.fulfill({json:{results:rows}});
  return route.continue();
 });
});
test('saved Libre selection draws its expiration axis and selected price in both themes',async({page},info)=>{
 await seedCards(page,[{id:'owned-curve',widgetId:'curve',backendId:'b1',params:{},view:'chart',rowChart:recipe,layout:{x:0,y:0,w:35,h:20}}]);
 const plot=page.locator('.widget-card .js-plotly-plot');
 await expect.poll(()=>plot.evaluate(e=>(e as Graph).data?.map(t=>({x:t.x,y:t.y,type:t.type,mode:t.mode})))).toEqual([{x:['2026-12','2027-01'],y:[23.2551,22.6516],type:'scatter',mode:'lines'}]);
 expect(await plot.evaluate(e=>(e as Graph)._fullLayout.xaxis.type)).toBe('category');
 for(const theme of ['dark','light'] as const){await page.emulateMedia({colorScheme:theme});await expect.poll(()=>plot.evaluate(e=>(e as Graph)._fullLayout.paper_bgcolor)).toBe(theme==='light'?'#ffffff':'#1e242e');await expect(plot.locator('.scatterlayer .js-line')).toHaveCount(1);await plot.screenshot({path:info.outputPath('curve-'+theme+'.png')});}
});
test('saved mixed-unit bars retain percentage scaling and separate offset groups',async({page},info)=>{
 await seedCards(page,[{id:'owned-bars',widgetId:'curve',backendId:'b1',params:{},view:'chart',rowChart:{...recipe,ys:['ratio','spread'],type:'bar'},layout:{x:0,y:0,w:35,h:20}}]);
 const plot=page.locator('.widget-card .js-plotly-plot');
 await expect.poll(()=>plot.evaluate(e=>(e as Graph).data?.map(t=>({y:t.y,type:t.type,offsetgroup:t.offsetgroup})))).toEqual([{y:[23.400000000000002,10],type:'bar',offsetgroup:'0'},{y:[6,5],type:'bar',offsetgroup:'1'}]);
 expect(await plot.evaluate(e=>[(e as Graph)._fullLayout.yaxis.ticksuffix,(e as Graph)._fullLayout.yaxis2.ticksuffix])).toEqual(['%',' bp']);
 await expect(plot.locator('.barlayer .point path')).toHaveCount(4);
 const overlap=await plot.evaluate(e=>{
  const legend=e.querySelector('.legend')!.getBoundingClientRect();
  return [...e.querySelectorAll('.y2tick text')].some(tick=>{const r=tick.getBoundingClientRect();return r.left<legend.right&&r.right>legend.left&&r.top<legend.bottom&&r.bottom>legend.top;});
 });
 expect(overlap).toBe(false);
 await plot.screenshot({path:info.outputPath('mixed-unit-bars.png')});
});
