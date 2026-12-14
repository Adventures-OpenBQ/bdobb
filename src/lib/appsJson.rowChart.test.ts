// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import {expect,it} from 'vitest';
import {exportApp,exportCompatibleApp,importApps} from './appsJson';
import {card,widget} from '../test/fixtures';

const recipe={schemaVersion:1 as const,kind:'libre-quick-chart' as const,x:'expiration',ys:['price'],type:'line' as const};
const registry=[widget({id:'curve',backendId:'captured',type:'table'})];
const sourceCard={...card({id:'curve-card',widgetId:'curve',backendId:'captured',params:{},view:'chart',title:'VIX futures curve',table:{columnOrder:['expiration','price']}}),rowChart:recipe};
const dashboard={id:'owned-curve',name:'Owned curve',tabs:[{id:'curves',name:'Curves',cards:[sourceCard]}]};

it('retains the explicit original expiration/price recipe on import',()=>{
 const raw=[{name:'Curve',tabs:{curves:{name:'Curves',layout:[{i:'curve',x:0,y:0,w:20,h:16,state:{params:{},chartView:{enabled:true,chartType:'line',bdobbRecipe:recipe}}}]}}}];
 const result=importApps(raw,registry);
 expect(result.dashboards[0].tabs[0].cards[0]).toMatchObject({view:'chart',rowChart:recipe});
});
it('roundtrips explicit chart selections through ordinary app export',()=>{
 const app=exportApp(dashboard);
 expect(app.tabs.curves.layout[0].state?.chartView).toMatchObject({enabled:true,bdobbRecipe:recipe});
 expect(importApps([app],registry).dashboards[0].tabs[0].cards[0]).toMatchObject({rowChart:recipe});
});
it('preserves the source chart and existing title/table overlays in compatible export',()=>{
 const result=exportCompatibleApp(dashboard);
 expect(result.ok).toBe(true);if(!result.ok)throw Error(result.issue.message);
 const restored=importApps([result.value],registry).dashboards[0].tabs[0].cards[0];
 expect(restored).toMatchObject({rowChart:recipe,title:'VIX futures curve',table:{columnOrder:['expiration','price']}});
});

it('roundtrips dormant recipes without parameters or chart view',()=>{
 const dormant={...sourceCard,view:'table' as const,params:{}};
 const d={...dashboard,tabs:[{...dashboard.tabs[0],cards:[dormant]}]};
 const app=exportApp(d);
 expect(app.tabs.curves.layout[0].state).toMatchObject({params:{},chartView:{enabled:false,bdobbRecipe:recipe}});
 expect(importApps([app],registry).dashboards[0].tabs[0].cards[0]).toMatchObject({rowChart:recipe});
});
it('keeps different selections on duplicate widget instances',()=>{
 const second={...sourceCard,id:'second',rowChart:{...recipe,x:'date',ys:['close']}};
 const d={...dashboard,tabs:[{...dashboard.tabs[0],cards:[sourceCard,second]}]};
 const result=exportCompatibleApp(d);expect(result.ok).toBe(true);if(!result.ok)throw Error(result.issue.message);
 const cards=importApps([result.value],registry).dashboards[0].tabs[0].cards;
 expect(cards).toHaveLength(2);expect(cards[0]).toMatchObject({rowChart:recipe});expect(cards[1]).toMatchObject({rowChart:second.rowChart});
});
it.each([
 {profile:'v4',extra:{calendar:{mode:'paged' as const,cursor:'2026-10-06'}}},
 {profile:'v5',extra:{view:'statement' as const,statement:{collapsed:['Investing']}}},
 {profile:'v8',extra:{pinned:'top' as const}},
])('preserves the $profile overlay beside the projected source recipe',({profile,extra})=>{
 const other=card({id:'other',widgetId:'other',backendId:'captured',...extra});
 const d={...dashboard,tabs:[...dashboard.tabs,{id:'other-tab',name:'Other',cards:[other]}]};
 const result=exportCompatibleApp(d);expect(result.ok).toBe(true);if(!result.ok)throw Error(result.issue.message);
 expect(result.value.extensions?.bdobb?.profile).toBe(profile);
 const restored=importApps([result.value],[...registry,widget({id:'other',backendId:'captured'})]).dashboards[0];
 expect(restored.tabs[0].cards[0]).toMatchObject({rowChart:recipe});expect(restored.tabs[1].cards[0]).toMatchObject(extra);
});
it('refuses invalid recipes before removing projected state and retains unrelated refusals',()=>{
 for(const rowChart of [{...recipe,ys:['price','price']},{...recipe,schemaVersion:2},{...recipe,type:'callback()'},{...recipe,callback:'invoke()'}]){
  const d={...dashboard,tabs:[{...dashboard.tabs[0],cards:[{...sourceCard,rowChart}]}]};
  expect(exportCompatibleApp(d as typeof dashboard).ok).toBe(false);
 }
 const d={...dashboard,tabs:[{...dashboard.tabs[0],cards:[{...sourceCard,futureUnsupportedState:true}]}]};
 expect(exportCompatibleApp(d).ok).toBe(false);
});
it('refuses malformed or unknown imported recipe markers',()=>{
 for(const bdobbRecipe of [{...recipe,x:''},{...recipe,ys:[]},{...recipe,schemaVersion:2},{...recipe,unknown:true}]){
  const app={name:'Invalid',tabs:{curves:{name:'Curves',layout:[{i:'curve',state:{params:{},chartView:{enabled:true,chartType:'line',bdobbRecipe}}}]}}};
  expect(()=>importApps([app],registry)).toThrow(/saved chart selection/);
 }
});
it('does not reinterpret legacy chartType strings without an explicit source marker',()=>{
 const app={name:'Legacy',tabs:{curves:{name:'Curves',layout:[{i:'curve',state:{params:{},chartView:{enabled:true,chartType:'line'}}}]}}};
 expect(importApps([app],registry).dashboards[0].tabs[0].cards[0]).not.toHaveProperty('rowChart');
});
it('does not silently discard a recipe in workspace-native export',async()=>{
 const {toWorkspace}=await import('./workspaceDashboards');
 expect(()=>toWorkspace(dashboard,'dashboard')).toThrow(/outside the v3 profile/);
});

it('preserves the main Temporal overlay beside a saved Libre chart',async()=>{
 const {fixed}=await import('./temporal/fixtures');
 const linked=card({id:'query-card',widgetId:'query',backendId:'exact-original',queryBinding:fixed});
 const mixed={...dashboard,tabs:[...dashboard.tabs,{id:'query-tab',name:'Query',cards:[linked]}]};
 const exported=exportCompatibleApp(mixed);expect(exported.ok).toBe(true);if(!exported.ok)throw Error(exported.issue.message);
 const restored=importApps(JSON.parse(JSON.stringify([exported.value])),[...registry,widget({id:'query',backendId:'different-service'})]).dashboards[0];
 expect(restored.tabs[0].cards[0].rowChart).toEqual(recipe);
 expect(restored.tabs[1].cards[0].queryBinding).toEqual(fixed);
 expect(restored.tabs[1].cards[0].backendId).toBe('exact-original');
});
