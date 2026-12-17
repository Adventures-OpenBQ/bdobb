// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it, vi } from "vitest";

vi.mock("../lib/dashboardsFile", async () => {
  const actual =
    await vi.importActual<typeof import("../lib/dashboardsFile")>("../lib/dashboardsFile");
  return { ...actual, saveDashboard: vi.fn(actual.saveDashboard) };
});
import { editCard } from "../lib/pivotPresentation/card";
import { statementStyle } from "../lib/pivotPresentation/policy";
import type { DashboardCard } from "../lib/types";
import { DOCKS_ID, saveDashboard } from "../lib/dashboardsFile";
import { widget } from "../test/fixtures";
import { useDashboardStore } from "./dashboardStore";

it("retains old defaults after the last fold is cleared", () => {
  const old = { view: "table", statement: { collapsed: ["cash"] } } as DashboardCard;
  const opened = editCard(old, { view: "statement" });
  const cleared = editCard(opened, { statement: undefined });
  const saved = JSON.parse(JSON.stringify(editCard(cleared, { view: undefined })));
  expect(editCard(saved, { view: "statement" }).pivotPresentation?.statement)
    .toMatchObject({ lines: "all", keepTotals: false });
  expect(editCard({} as DashboardCard, { view: "statement" }).pivotPresentation?.statement).toEqual(statementStyle);
  expect(old.statement?.collapsed).toEqual(["cash"]);
});

it("preserves legacy markers and independent overrides", () => {
  const old = { statement: { collapsed: [] } } as unknown as DashboardCard;
  const cleared = editCard(old, { statement: undefined, pivotPresentation: { pivot: statementStyle } });
  expect(cleared.pivotPresentation?.statement).toEqual({ ...statementStyle, lines: "all", keepTotals: false });
  expect(editCard(cleared, { pivotPresentation: { statement: statementStyle } }).pivotPresentation)
    .toEqual({ pivot: statementStyle, statement: statementStyle });
  expect(() => editCard(old, { pivotPresentation: { statement: { ...statementStyle, bold: 1 as never } } })).toThrow();
});

it("reports a rejected save and retains the prior card", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  await store().addCard(widget());
  const card = () => store().dashboards[0].tabs[0].cards[0];
  const prior = card();
  vi.mocked(saveDashboard).mockRejectedValueOnce(new Error("disk full"));
  await expect(store().patchPresentation(prior.id, { view: "statement" })).rejects.toThrow("disk full");
  expect(card()).toBe(prior);
});

it("serializes view and style edits without losing either context", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCard(widget()))!;
  await Promise.all([
    store().patchCardField(id, "view", "statement"),
    store().patchPresentation(id, { pivotPresentation: { pivot: statementStyle } }),
  ]);
  const saved = vi.mocked(saveDashboard).mock.lastCall?.[0].tabs[0].cards.find(c => c.id === id);
  expect(saved).toMatchObject({
    view: "statement", pivotPresentation: { statement: statementStyle, pivot: statementStyle },
  });
  expect(store().activeDashboard()?.tabs[0].cards.find(c => c.id === id)).toEqual(saved);
  await store().load();
  expect(store().activeDashboard()?.tabs[0].cards.find(c => c.id === id)?.pivotPresentation).toEqual(saved?.pivotPresentation);
});

it("applies both section toggles when the first save is delayed", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCard(widget()))!;
  let release!: () => void;
  vi.mocked(saveDashboard).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = store().patchPresentation(id, { toggleSection: "A" });
  await vi.waitFor(() => expect(release).toBeDefined());
  const second = store().patchPresentation(id, { toggleSection: "B" });
  release();
  await Promise.all([first, second]);
  const saved = vi.mocked(saveDashboard).mock.lastCall?.[0].tabs[0].cards.find(c => c.id === id);
  expect(saved?.statement?.collapsed).toEqual(["A", "B"]);
  expect(store().activeDashboard()?.tabs[0].cards.find(c => c.id === id)?.statement?.collapsed).toEqual(["A", "B"]);
});

it("applies bulk edits after a pending toggle even if that heading is filtered out", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCard(widget()))!;
  let release!: () => void;
  vi.mocked(saveDashboard).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = store().patchPresentation(id, { toggleSection: "A" });
  await vi.waitFor(() => expect(release).toBeDefined());
  const second = store().patchPresentation(id, { foldSections: ["B", "C"], closed: true });
  release();
  await Promise.all([first, second]);
  const saved = () => vi.mocked(saveDashboard).mock.lastCall?.[0].tabs[0].cards.find(c => c.id === id);
  expect(saved()?.statement?.collapsed).toEqual(["A", "B", "C"]);
  await store().patchPresentation(id, { foldSections: ["B", "C"], closed: false });
  expect(saved()?.statement?.collapsed).toEqual(["A"]);
});

it("does not publish a legacy bulk fold when persistence fails", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCard(widget()))!;
  const prior = store().activeDashboard()?.tabs[0].cards.find(c => c.id === id);
  vi.mocked(saveDashboard).mockRejectedValueOnce(new Error("disk full"));
  const pivot = {enabled:true, grouping:["sector"], split:[]};
  await expect(store().patchPresentation(id, {foldPivot:["Tech"], pivot, closed:true})).rejects.toThrow("disk full");
  expect(store().activeDashboard()?.tabs[0].cards.find(c => c.id === id)).toBe(prior);
  await store().patchPresentation(id, {foldPivot:["Tech"], pivot, closed:true});
  const saved = vi.mocked(saveDashboard).mock.lastCall?.[0].tabs[0].cards.find(c => c.id === id);
  expect(saved?.table?.pivot?.expanded).toEqual({Tech:false});
  expect(store().activeDashboard()?.tabs[0].cards.find(c => c.id === id)).toEqual(saved);
});

it("rejects an individual Pivot fold without publishing and resolves rapid toggles against the saved card", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCard(widget()))!;
  const current = () => store().activeDashboard()?.tabs[0].cards.find(c => c.id === id);
  const prior = current();
  const pivot = {enabled:true, grouping:["sector"], split:[]};
  const toggle = (togglePivot: string) => store().patchPresentation(id, {togglePivot, pivot});
  vi.mocked(saveDashboard).mockRejectedValueOnce(new Error("disk full"));
  await expect(toggle("Tech")).rejects.toThrow("disk full");
  expect(current()).toBe(prior);
  await Promise.all([toggle("Tech"), toggle("Energy"), toggle("Tech")]);
  expect(current()?.table?.pivot?.expanded).toEqual({Energy:false});
});

it("clears only the Pivot override on explicit reset", () => {
  const card = { pivotPresentation: { pivot: statementStyle } } as DashboardCard;
  expect(editCard(card, {resetPivot:true})).not.toHaveProperty("pivotPresentation");
  const both = editCard(card, {pivotPresentation:{statement:statementStyle}});
  expect(editCard(both, {resetPivot:true}).pivotPresentation).toEqual({statement:statementStyle});
});

it("persists presentation view edits in the V8 docks and keeps them after reload", async () => {
  const store = useDashboardStore.getState;
  await store().load();
  const id = (await store().addCardTo(DOCKS_ID, "top", widget()))!;
  expect(id).toBeTruthy();
  await store().patchPresentation(id, { view: "statement", pivotPresentation: { statement: statementStyle } });
  const saved = () => store().docks.tabs.flatMap(t => t.cards).find(c => c.id === id);
  expect(saved()).toMatchObject({ view: "statement", pivotPresentation: { statement: statementStyle } });
  expect(store().dashboards.flatMap(d => d.tabs.flatMap(t => t.cards)).some(c => c.id === id)).toBe(false);
  await store().load();
  expect(saved()).toMatchObject({ view: "statement", pivotPresentation: { statement: statementStyle } });
});
