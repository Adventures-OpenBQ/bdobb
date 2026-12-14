// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect,it } from 'vitest';
import cases from '../test/fixtures/libreChartRecipes.json';
import { rowRecipeFigure } from './rowChart';
import { importApps,exportCompatibleApp } from './appsJson';
import { widget } from '../test/fixtures';
import { normalizeWidgets } from './widgetsJson';

it.each(cases)('retains the pinned Libre planner’s selected vectors and units: $id',c=>{
 const columns=normalizeWidgets({[c.widgetId]:{name:'Curve',type:'table',endpoint:'/owned',data:{table:{columnsDefs:c.columns}}}},'captured').widgets[0].table?.columns;
 const registry=[widget({id:c.widgetId,backendId:'captured',type:'table'})];
 const dashboard=importApps([c.app],registry).dashboards[0];
 const card=dashboard.tabs[0].cards[0];
 expect(card.rowChart).toEqual(c.recipe);
 const exported=exportCompatibleApp(dashboard);expect(exported.ok).toBe(true);if(!exported.ok)throw Error(exported.issue.message);
 const restored=importApps([exported.value],registry).dashboards[0].tabs[0].cards[0];
 expect(restored.rowChart).toEqual(c.recipe);
 const figure=rowRecipeFigure(c.rows,columns,restored.rowChart)!;expect(figure).not.toBeNull();
 expect(figure.data.map(trace=>({name:trace.name,x:trace.x,y:trace.y,yaxis:trace.yaxis??'y'}))).toEqual(c.expected.series);
 for(const [index,unit] of c.expected.units.entries())expect((figure.layout[index?'yaxis2':'yaxis'] as {ticksuffix?:string})?.ticksuffix??'').toBe(unit==='%'?'%':unit?' '+unit:'');
 expect((figure.layout.xaxis as {type:string}).type).toBe(c.expectedXType==='number'?'linear':c.expectedXType==='date'?'date':'category');
});
