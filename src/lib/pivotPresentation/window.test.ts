// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from "vitest";
import { statementStyle } from "./policy";
import { setExpanded } from "../pivotConfig";
import { projectWindow, executionIndex, indexBlock, lineRoles, nextDiscovery, projectLegacy } from "./window";
import { fixture } from "../statementModel/compileFixtures";
import { statementTemplate } from "../statementModel/catalog";
import { statementOwnedIds } from "../statementModel/types";
import { createWorkerExecutor } from "../tableExecution/workerClient";
import { revision } from "../tableExecution/fixtures";
import { Boundary } from "../../test/tableWorkerBoundary";


it("locates retained rows outside the loaded block", () => {
  const g = {path:["a"],offset:0,childCount:800,summaries:[300,799]}
  const w = projectWindow([g],2,new Set([JSON.stringify(g.path)]),statementStyle)
  expect(w.count).toBe(4)
  expect(w.locate(2)).toEqual({groupPath:["a"],offset:799})
  expect(w.locate(3)).toEqual({groupPath:[],offset:1})
})


it("retains nested choices and hides descendant summaries when a parent closes", () => {
  const groups = [{path:["a"],offset:0,childCount:2,summaries:[]},
    {path:["a","b"],offset:1,childCount:3,summaries:[2]}];
  const closed = new Set(groups.map(g=>JSON.stringify(g.path)));
  expect(projectWindow(groups,2,closed,statementStyle).count).toBe(2);
  closed.delete('["a"]');
  const reopened = projectWindow(groups,2,closed,statementStyle);
  expect(reopened.count).toBe(5);
  expect(reopened.locate(3)).toEqual({groupPath:["a","b"],offset:2});
  expect(projectWindow(groups,2,closed,{...statementStyle,collapsible:false}).count).toBe(7);
});

it("bulk edits preserve filtered identities and aggregate headings", () => {
  const config = setExpanded({enabled:true, grouping:["region"], split:[], keyEncoding:"typed-v1",
    expanded:{filtered:false}},["a"],true).pivot;
  const heading = {kind:"group" as const,depth:0,path:"a",label:"A",count:1,expandable:true,open:true};
  const full = {ok:true as const, rows:[{amount:0},{amount:1}], columns:[], meta:[heading,{kind:"leaf" as const,depth:1}]};
  expect(projectLegacy(full,config,true).rows).toEqual([{amount:0}]);
  expect(setExpanded(config,["a"],false).pivot.expanded).toEqual({filtered:false});
});

it("delivers pinned summary offsets through the worker and discovers missing provider hints", async () => {
  const {statement,source} = fixture();
  statement.template = statementTemplate("income","1.1.0")!;
  const ids = statementOwnedIds(statement.template);
  statement.bindings.mappings = [{sourceFieldId:"revenue",lineId:ids.line("total_revenue")},
    {sourceFieldId:"cost_of_revenue",lineId:ids.line("cost_of_revenue")}];
  const executor = createWorkerExecutor(revision.widgetId, () => new Boundary() as unknown as Worker);
  const signal = new AbortController().signal;
  try {
    await executor.registerInput(source,revision.input,signal);
    await executor.applyModel({table:{},search:"",analytical:statement},{kind:"none"},revision,signal);
    const root = await executor.rows(revision,{groupPath:[],offset:0,limit:100},signal);
    const base = {groups:new Map(), pages:new Set<string>(), roles:lineRoles(statement)};
    const intent = {closed:true, exceptions:new Set<string>()};
    const tree = indexBlock(root,base);
    expect(root.summaryOffsets?.[0]).toContain(0);
    const fallback = indexBlock({...root,summaryOffsets:undefined},base);
    const page = nextDiscovery(fallback,root.siblingCount,1,intent,statementStyle,100)!;
    expect(page).toEqual({groupPath:root.groups[0].path,offset:0,limit:100});
    const child = await executor.rows(revision,page,signal);
    expect(indexBlock(child,fallback).groups.values().next().value?.summaries).toEqual(root.summaryOffsets![0]);
    const window = executionIndex([child],root.siblingCount,tree,intent,statementStyle);
    expect(window.slot(1)).toMatchObject({role:"total",rowId:child.rows[0].id});
  } finally { executor.dispose(); }
});

it("skips unloaded grandchildren below a collapsed ancestor during bulk discovery", () => {
  const root = {path:["a"],childCount:1,offset:0,summaries:[],summariesKnown:true};
  const child = {...root,path:["a","b"],childCount:200};
  const groups = new Map([root,child].map(group => [JSON.stringify(group.path),group]));
  const pages = new Set(['[[],0]', '[["a"],0]']);
  const hierarchy = {groups,pages,roles:new Map()};
  const folds = {closed:false,exceptions:new Set(['["a"]'])};
  expect(nextDiscovery(hierarchy,1,3,folds,statementStyle,100)).toBeUndefined();
  folds.exceptions.clear();
  expect(nextDiscovery(hierarchy,1,3,folds,statementStyle,100)).toEqual({groupPath:child.path,offset:0,limit:100});
});
