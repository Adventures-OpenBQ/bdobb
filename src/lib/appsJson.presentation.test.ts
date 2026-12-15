// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from "vitest";
import type { Dashboard } from "./types";
import { makeDefaultDocks } from "./dashboardsFile";
import { card } from "../test/fixtures";
import devApps from "../test/fixtures/dev-v5.7/parameters-and-pivot.apps.json";
import { exportApp, exportCompatibleApp, importApps } from "./appsJson";
import { statementStyle } from "./pivotPresentation/policy";

it("round trips repeated widget instances", () => {
  const d = {id:"d",name:"Two",tabs:[{id:"t",name:"T",cards:["a","b"].map((id,i)=>({
    id,widgetId:"cash",backendId:"demo",params:{},layout:{x:0,y:i*4,w:6,h:4},
    pivotPresentation:{pivot:{...statementStyle,indent:i===0}}
  }))}]} as Dashboard
  const result = exportCompatibleApp(d)
  expect(result.ok).toBe(true)
  if (!result.ok) throw Error("export failed")
  const cards = importApps([result.value],[]).dashboards[0].tabs[0].cards
  expect(cards.map(c=>c.pivotPresentation?.pivot?.indent)).toEqual([true,false])
})

function compatible(d: Dashboard) {
  const result = exportCompatibleApp(d);
  if (!result.ok) throw Error(result.issue.message);
  return JSON.parse(JSON.stringify(result.value));
}

function fixture(pin: boolean): Dashboard {
  const cash = card({ id: "statement", widgetId: "cash", view: "statement",
    statement: { collapsed: ["Investing"] }, ...(pin && { pinned: "top" }) });
  return { id: "d", name: "Statements", tabs: [{ id: "one", name: "One", cards: [cash] }] };
}

it.each([false, true])("preserves the frozen base and strict export with pin=%s", pin => {
  const d = fixture(pin);
  const base = compatible(d);
  expect(base.extensions.bdobb.profile).toBe(pin ? "v8" : "v5");
  expect(base.extensions).not.toHaveProperty("bdobbPresentation");
  const strict = exportApp(d);
  const settings = { pivot: statementStyle, statement: { ...statementStyle, bold: false } };
  d.tabs[0].cards[0].pivotPresentation = settings;
  expect(exportApp(d)).toEqual(strict);
  const styled = compatible(d);
  const { bdobbPresentation, ...extensions } = styled.extensions;
  expect(bdobbPresentation).toEqual({ schemaVersion: 1, cards: [{ tab: "one", index: 0, settings }] });
  expect({ ...styled, extensions }).toEqual(base);
  const [old, current] = importApps([base, styled], []).dashboards;
  expect(old.tabs[0].cards[0]).not.toHaveProperty("pivotPresentation");
  expect(current.tabs[0].cards[0]).toMatchObject({ pivotPresentation: settings,
    statement: { collapsed: ["Investing"] }, ...(pin && { pinned: "top" }) });
});

it("rejects malformed, duplicate and dangling settings", () => {
  const d = fixture(false);
  const item = d.tabs[0].cards[0];
  item.pivotPresentation = { pivot: { ...statementStyle, indent: 1 as never } };
  expect(exportCompatibleApp(d).ok).toBe(false);
  item.pivotPresentation = { pivot: statementStyle };
  const app = compatible(d);
  const overlay = app.extensions.bdobbPresentation;
  const [slot] = overlay.cards;
  for (const cards of [[slot, slot], [{ ...slot, index: 1 }], [{ ...slot, tab: "missing" }],
    [{ ...slot, settings: { pivot: { ...statementStyle, bold: 1 } } }], [{ ...slot, extra: true }]]) {
    overlay.cards = cards;
    expect(() => importApps([app], [])).toThrow(/presentation/i);
  }
});

it("keeps legacy pivotView statements free of new overrides", () => {
  const tab = importApps(devApps, []).dashboards[0].tabs.find(t => t.name === "Statements")!;
  expect(tab.cards.map(c => [c.view, c.pivotPresentation])).toEqual(Array(3).fill(["statement", undefined]));
});

it("attaches presentation to the right dashboard after a docks app", () => {
  const docks = makeDefaultDocks();
  docks.tabs[0].cards.push(card({id:"quote", widgetId:"quote"}));
  const dashboard = fixture(false);
  dashboard.tabs[0].cards[0].pivotPresentation = {pivot:statementStyle};
  const result = importApps([compatible(docks), compatible(dashboard)], []);
  expect(result.docks?.tabs[0].cards[0]).not.toHaveProperty("pivotPresentation");
  expect(result.dashboards[0].tabs[0].cards[0].pivotPresentation).toEqual({pivot:statementStyle});
});
