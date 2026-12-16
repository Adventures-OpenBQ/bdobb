// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {exportCompatibleApp,importApps} from './appsJson';
import {DOCKS_ID,makeDefaultDocks,storedDashboard,readStoredDashboard} from './dashboardsFile';
import {BUILTIN_WIDGETS,LOCAL_TABLE_ID} from './builtins';
import {sqlCard,holdings,prices,companies} from './linkedSql/fixtures';
import {statementStyle} from './pivotPresentation/policy';
import {card} from '../test/fixtures';
import type {Dashboard} from './types';
it('round trips V8 News and pins together with SQL sources and presentation overlays',()=>{
 const news={feeds:[{url:'https://wire.example/feed',name:'Wire',tab:'Wires'}],highlights:['fed'],tabOrder:['Wires']};
 const roots=[holdings,prices,companies].map(input=>({...sqlCard,id:input.provenance.sourceWidgetId,widgetId:LOCAL_TABLE_ID,linkedSql:undefined,params:{}}));
 const d:Dashboard={id:'d',name:'Combined V8',tabs:[{id:'calc',name:'Results',cards:[{...sqlCard,pinned:'top',compactRows:true,pivotPresentation:{pivot:statementStyle}},card({id:'news',widgetId:'news',backendId:'builtin',news,pinned:'bottom'})]},{id:'data',name:'Data',cards:roots}]};
 const exported=exportCompatibleApp(d);expect(exported.ok).toBe(true);if(!exported.ok)throw Error(exported.issue.message);
 expect(exported.value.extensions?.bdobb).toMatchObject({profile:'v8',base:{profile:'v4'}});
 expect(exported.value.extensions?.bdobbPresentation).toBeDefined();
 const result=importApps(JSON.parse(JSON.stringify([exported.value])),BUILTIN_WIDGETS);expect(result.v8Skipped??[]).toEqual([]);
 const next=result.dashboards[0];const [sql,wire]=next.tabs[0].cards;
 expect(sql).toMatchObject({pinned:'top',compactRows:true,pivotPresentation:{pivot:statementStyle}});
 expect(sql.linkedSql?.sources.map(s=>'sourceWidgetId'in s?s.sourceWidgetId:undefined)).toEqual(next.tabs[1].cards.map(c=>c.id));
 expect(wire).toMatchObject({pinned:'bottom',news});expect(readStoredDashboard(storedDashboard(next))).toMatchObject({tabs:[{cards:[{pinned:'top',compactRows:true,pivotPresentation:{pivot:statementStyle}},{pinned:'bottom',news}]},{}]});
});

it.each([true,false])('restores presentation before V8 extracts the docks (docks first=%s)',docksFirst=>{
 const docks=makeDefaultDocks();docks.tabs[0].cards=[card({id:'locked',widgetId:'cash',view:'statement',pivotPresentation:{statement:{...statementStyle,indent:false}}})];
 const ordinary:Dashboard={id:'plain',name:'Ordinary',tabs:[{id:'t',name:'Main',cards:[card({id:'regular',widgetId:'cash',view:'statement',pivotPresentation:{statement:{...statementStyle,bold:false}}})]}]};
 const items=(docksFirst?[docks,ordinary]:[ordinary,docks]).map(d=>{const r=exportCompatibleApp(d);if(!r.ok)throw Error(r.issue.message);return r.value;});
 const result=importApps(JSON.parse(JSON.stringify(items)),[]);expect(result.dashboards).toHaveLength(1);expect(result.dashboards[0].name).toBe('Ordinary');expect(result.dashboards[0].tabs[0].cards[0].pivotPresentation?.statement).toEqual({...statementStyle,bold:false});
 expect(result.docks?.id).toBe(DOCKS_ID);expect(result.docks?.tabs[0].cards[0].pivotPresentation?.statement).toEqual({...statementStyle,indent:false});
});
