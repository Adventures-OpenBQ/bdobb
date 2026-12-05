// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from "@playwright/test";
import { dashboardSeed, read, seedApp } from "./fixtures";

test("a table feeds a symbol group from its menu; the chip shows the source and removes it", async ({ page }) => {
  const quotes: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/quote") quotes.push(url.searchParams.get("symbol") ?? "");
  });
  // The table is NOT bound to the group: a table following the group it feeds is ineligible.
  await seedApp(page, dashboardSeed(
    [
      { id: "c-quote", widgetId: "quote", backendId: "b1", params: { symbol: "ZZZ" }, bindings: [{ groupId: "g1", paramName: "symbol" }], layout: { x: 0, y: 0, w: 20, h: 9 } },
      { id: "c-table", widgetId: "grouped_table", backendId: "b1", params: { symbol: "AAPL" }, layout: { x: 0, y: 9, w: 20, h: 9 } },
    ],
    { groups: [{ id: "g1", name: "Ticker", paramName: "symbol", groupType: "symbol", value: "ZZZ" }] },
  ));
  // Read out of memfs, as grouping.spec.ts does: this read IS the write.
  const group = async () => JSON.parse((await read(page, "dashboards/d1.json")) ?? "{}").groups?.[0];
  const table = page.locator(".widget-card").filter({ hasText: "Grouped Table" });
  await expect(table.locator("tbody")).toContainText("MSFT");

  await table.getByRole("button", { name: "Card menu" }).click();
  await page.getByRole("menuitem", { name: "Feed symbol group", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Feed symbol group" });
  await expect(dialog.getByLabel("Ticker column")).toHaveValue("symbol");
  await dialog.getByLabel("Symbol group").selectOption({ label: "Ticker" });
  await dialog.getByRole("button", { name: "Feed symbol group" }).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(async () => (await group())?.value).toBe("AAPL,MSFT,NVDA");
  expect((await group()).source).toEqual({ sourceWidgetId: "c-table", columnId: "symbol" });
  // A single-symbol member shows, and fetches, the first entry.
  await expect.poll(() => quotes.at(-1)).toBe("AAPL");

  const chip = page.getByRole("button", { name: "Source of Ticker" });
  await expect(chip).toHaveAttribute("title", /^Fed by /);
  await chip.click();
  await expect(page.getByRole("menuitem", { name: "Choose source" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Remove source" }).click();
  await expect.poll(async () => (await group())?.source).toBeUndefined();
  await expect(chip).toHaveAttribute("title", "No source");
  // Removing the source keeps the list it last wrote.
  expect((await group()).value).toBe("AAPL,MSFT,NVDA");
});
