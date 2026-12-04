// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from "vitest";
import {normalizeMap} from "../src/normalize";
import {renderMapTable} from "../src/map-table";

test("globe retains the camera and complete accessible table in source order",()=>{
  const table={title:"Shipping",headers:["Rank","Port","Change"],rows:[[1,"<img src=x>",null],[2,"Port B",-0.5]]};
  const view={projection:"globe",center:[32,15],zoom:0.6};
  const map=normalizeMap({view,table,points:[{lon:32,lat:15,label:"Port A",details:"One\nTwo"}]});
  expect(map.view).toEqual(view);
  expect(map.table).toEqual(table);
  const node=renderMapTable(map.table!);
  expect(node.querySelector("caption")?.textContent).toBe("Shipping");
  expect([...node.querySelectorAll("th[scope=col]")].map(td=>td.textContent)).toEqual(table.headers);
  expect([...node.querySelectorAll<HTMLTableRowElement>("tbody tr")].map(tr=>Array.from(tr.cells,td=>td.textContent))).toEqual([["1","<img src=x>",""],["2","Port B","-0.5"]]);
  expect(node.querySelector("img")).toBeNull();
  expect(()=>normalizeMap({view,points:[],table:{headers:["Rank"],rows:[[1,2]]}})).toThrow(/table/);
});
