// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, it } from "vitest";
import { __read, __reset, __seed } from "../test/memfs";
import { __resetJsonStoreForTests } from "../lib/jsonStore";
import { __resetLoggerForTests } from "../lib/logger";
import { MAX_CONFIG_BYTES, MAX_STATE_BYTES } from "../lib/plugins/limits";
import { persistedCard } from "../lib/widgetData/persistence";
import { card, widget } from "../test/fixtures";
import { useDashboardStore } from "./dashboardStore";

const store = () => useDashboardStore.getState();
const cardOf = (id: string) => store().activeDashboard()!.tabs[0].cards.find((c) => c.id === id)!;
const fileOf = () => JSON.parse(__read(`dashboards/${store().activeId}.json`) ?? "{}");
const storedCard = (id: string) => fileOf().tabs[0].cards.find((c: { id: string }) => c.id === id);

async function loadWithCard(): Promise<string> {
  await store().load();
  return (await store().addCard(widget({ id: "fig", name: "Fig" }))) as string;
}
async function reload() {
  useDashboardStore.setState({ dashboards: [], activeId: null, activeTabId: null });
  __resetJsonStoreForTests();
  await store().load();
}

beforeEach(() => {
  __reset();
  __resetLoggerForTests();
  __resetJsonStoreForTests();
  useDashboardStore.setState({ dashboards: [], activeId: null, previousId: null, activeTabId: null, maximizedCardId: null, viewer: false, pendingCardRemoval: null });
});

describe("patchCardField: plugin", () => {
  it("round-trips config through the store, the dashboard file and a reload", async () => {
    const id = await loadWithCard();
    await store().patchCardField(id, "plugin", { config: { mode: "b" } });
    expect(cardOf(id).plugin).toEqual({ config: { mode: "b" } });
    expect(storedCard(id).plugin).toEqual({ config: { mode: "b" } });
    await reload();
    expect(cardOf(id).plugin).toEqual({ config: { mode: "b" } });
  });

  it("merges config and state onto the card's plugin; a null clears one, or all", async () => {
    const id = await loadWithCard();
    await store().patchCardField(id, "plugin", { config: { a: 1 } });
    await store().patchCardField(id, "plugin", { state: { zoom: 2 } });
    expect(cardOf(id).plugin).toEqual({ config: { a: 1 }, state: { zoom: 2 } });
    await store().patchCardField(id, "plugin", { config: null });
    expect(cardOf(id).plugin).toEqual({ state: { zoom: 2 } });
    await store().patchCardField(id, "plugin", null);
    expect(cardOf(id)).not.toHaveProperty("plugin");
    expect(storedCard(id)).not.toHaveProperty("plugin");
  });

  it("refuses a config over MAX_CONFIG_BYTES, keeping the previous value and writing nothing", async () => {
    const id = await loadWithCard();
    await store().patchCardField(id, "plugin", { config: { a: 1 } });
    const before = __read(`dashboards/${store().activeId}.json`);
    await expect(store().patchCardField(id, "plugin", { config: { big: "x".repeat(MAX_CONFIG_BYTES) } })).rejects.toThrow(RangeError);
    expect(cardOf(id).plugin).toEqual({ config: { a: 1 } });
    expect(__read(`dashboards/${store().activeId}.json`)).toBe(before);
  });

  it("refuses a state over MAX_STATE_BYTES, keeping the previous value", async () => {
    const id = await loadWithCard();
    await store().patchCardField(id, "plugin", { state: [1] });
    await expect(store().patchCardField(id, "plugin", { state: "x".repeat(MAX_STATE_BYTES) })).rejects.toThrow(RangeError);
    expect(cardOf(id).plugin).toEqual({ state: [1] });
    expect(storedCard(id).plugin).toEqual({ state: [1] });
  });
});

describe("plugin persistence", () => {
  it("persistedCard keeps the card's plugin", () => {
    const c = card({ id: "c", plugin: { config: { a: 1 }, state: { s: true } } });
    expect(persistedCard(c).plugin).toEqual({ config: { a: 1 }, state: { s: true } });
  });

  it("a stored plugin value over its cap is dropped on load; the rest of the card loads", async () => {
    const big = "x".repeat(MAX_STATE_BYTES);
    __seed(
      "dashboards/d.json",
      JSON.stringify({ id: "d", name: "D", tabs: [{ id: "t", name: "T", cards: [{ ...card({ id: "c" }), plugin: { config: { a: 1 }, state: big } }] }] }),
    );
    await store().load();
    expect(cardOf("c").plugin).toEqual({ config: { a: 1 } });
  });
});
