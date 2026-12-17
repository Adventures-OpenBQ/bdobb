// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from "vitest";
import { statementStyle } from "./policy";
import { setExpanded } from "../pivotConfig";
import { projectWindow, executionIndex, indexBlock, lineRoles, discoverHierarchy } from "./window";
import { fixture } from "../statementModel/compileFixtures";
import { statementTemplate } from "../statementModel/catalog";
import { statementOwnedIds } from "../statementModel/types";
import { createWorkerExecutor } from "../tableExecution/workerClient";
import { input, revision } from "../tableExecution/fixtures";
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

it("bulk edits preserve filtered identities", () => {
  const config = setExpanded({enabled:true, grouping:["region"], split:[], keyEncoding:"typed-v1",
    expanded:{filtered:false}},["a"],true).pivot;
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
    const request = {groupPath:[],offset:0,limit:100};
    const ordinary = await executor.rows(revision,request,signal);
    expect(ordinary).not.toHaveProperty("summaryOffsets");
    const root = await executor.rows(revision,request,signal,"headings");
    const base = {groups:new Map(), pages:new Set<string>(), roles:lineRoles(statement)};
    const tree = indexBlock(root,base);
    expect(root.summaryOffsets?.[0]).toContain(0);
    const fallback = indexBlock(ordinary,base);
    const discovered = await discoverHierarchy(fallback,root.siblingCount,1,100,async page=>{
      const metadata = await executor.rows(revision,page,signal,"headings");
      expect(metadata.selection).toBeUndefined();
      expect(metadata.rows[0].values).toEqual({});
      return metadata;
    });
    expect(discovered.groups.values().next().value?.summaries).toEqual(root.summaryOffsets![0]);
    const child = await executor.rows(revision,{groupPath:root.groups[0].path,offset:0,limit:100},signal);
    const window = executionIndex(root.siblingCount,tree,new Set(),statementStyle,true);
    expect(window.slot(1,[child])).toMatchObject({role:"total",rowId:child.rows[0].id});
  } finally { executor.dispose(); }
});

it("discovers 1,000 parents in one pass without reading leaf values or mutating the published tree", async () => {
  const groups = new Map();
  let visits = 0;
  for (let i=0; i<1000; i++) {
    const path = [String(i)];
    groups.set(JSON.stringify(path), {get path(){ visits++; return path; }, childCount:1, offset:i, summaries:[], summariesKnown:true});
  }
  const pages = new Set(Array.from({length:10},(_,i)=>JSON.stringify([[],i*100])));
  let reads = 0;
  const tree = await discoverHierarchy({groups,pages,roles:new Map()},1000,2,100,async ({groupPath,offset},positions)=>{
    expect(positions).toEqual([reads]);
    reads++;
    return {groupPath,offset,rows:[{id:"child",values:{}}],groups:[{path:[...groupPath,"child"],rowId:"child",childCount:1}],
      kind:"rows",revision,requestId:"test",diagnostics:[],completeness:input.completeness,siblingCount:1};
  });
  expect(reads).toBe(1000);
  expect(visits).toBeLessThan(5000);
  expect(tree.groups.size).toBe(2000);
  expect(groups.size).toBe(1000);
  expect(pages.size).toBe(10);
});
