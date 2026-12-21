// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from "@playwright/test";
import { dashboardSeed, seedApp, seedCards } from "./fixtures";

// HEADER_WEBKIT=1 runs the same layout contract in the iPadOS rendering engine.
test.use({ browserName: process.env.HEADER_WEBKIT ? "webkit" : "chromium", viewport: { width: 1024, height: 768 }, hasTouch: true });

test("header parameters scroll without wrapping or moving the title and actions", async ({ page }) => {
  await seedCards(page, [{
    id: "c-cal", widgetId: "calendar_table", backendId: "b1",
    params: { symbol: "AAPL", trade: "T-1bd" },
    layout: { x: 0, y: 0, w: 20, h: 12 },
  }]);
  const card = page.locator('.widget-card').first();
  const chips = card.locator(".card-chips");
  await expect(chips.locator(".param-field")).toHaveCount(2);
  await expect.poll(() => chips.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(card.locator("tbody tr[data-index]").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const title = await card.locator(".card-title").boundingBox();
  const actions = await card.locator(".card-controls").boundingBox();
  const fields = await chips.locator(".param-field").evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
  expect(Math.abs(fields[0]! - fields[1]!)).toBeLessThan(10);
  await chips.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  expect(await chips.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  expect(await card.locator(".card-title").boundingBox()).toEqual(title);
  const after = await card.locator(".card-controls").boundingBox();
  expect(Math.abs(after!.x + after!.width - actions!.x - actions!.width)).toBeLessThanOrEqual(1);
  expect(after!.y).toBe(actions!.y);
  // A picker opened from the scroller must escape its clipping boundary.
  await chips.getByRole("button", { name: "Calendar", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("only row zero stays in the title strip; later rows use the persisted panel", async ({ page }) => {
  await page.route("**/widgets.json", async route => {
    const response = await route.fetch();
    const widgets = await response.json();
    widgets.calendar_table.params = [widgets.calendar_table.params[0], [widgets.calendar_table.params[1]]];
    await route.fulfill({ response, json: widgets });
  });
  await seedCards(page, [{
    id: "c-cal", widgetId: "calendar_table", backendId: "b1",
    params: { symbol: "AAPL", trade: "T-1bd" },
    layout: { x: 0, y: 0, w: 20, h: 12 },
  }]);
  const chips = page.locator('.widget-card').first().locator('.card-chips');
  const fields = chips.locator(".param-field");
  await expect(fields).toHaveCount(1);
  const card=page.locator('.widget-card').first();
  await expect(chips.getByRole('textbox', { name: 'Trade date', exact: true })).toHaveCount(0);
  await card.getByRole('button',{name:'Show parameters',exact:true}).click();
  const panel=card.getByRole('region',{name:'Parameters',exact:true});
  await expect(panel.getByRole('textbox',{name:'Trade date',exact:true})).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.__bdobb!.read!('dashboards/d1.json')!).tabs[0].cards[0].paramsOpen)).toBe(true);
  const saved=await page.evaluate(() => Object.fromEntries(window.__bdobb!.list!().map(path => [path,window.__bdobb!.read!(path)!])));
  const restored=await page.context().newPage();
  await seedApp(restored,saved);
  await expect(restored.locator('.widget-card').first().getByRole('region',{name:'Parameters',exact:true})).toBeVisible();
  await restored.close();
  await chips.getByRole("button", { name: "Group Symbol", exact: true }).click();
  await expect(page.getByRole("menu")).toBeVisible();
});

test("Live TV keeps its channel and mute control on the same scrolling row", async ({ page }) => {
  await page.route("**/widgets.json", async route => {
    const response = await route.fetch();
    const widgets = await response.json();
    widgets.live_tv = {
      name: "Live TV", description: "Header layout fixture", type: "youtube",
      endpoint: "live_video", category: "Fixture", source: [],
      params: [{ paramName: "channel", type: "text", value: "bloomberg-tv",
        options: [{ label: "YouTube - Bloomberg Live", value: "bloomberg-tv" }] }],
    };
    await route.fulfill({ response, json: widgets });
  });
  await page.route("**/live_video?*", route => route.fulfill({
    contentType: "text/plain", body: "https://youtu.be/QB5BNdBFujE",
  }));
  await page.route("**/www.youtube.com/**", route => route.abort());
  await seedCards(page, [{ id: "tv-header", widgetId: "live_tv", backendId: "b1",
    params: { channel: "bloomberg-tv" }, layout: { x: 0, y: 0, w: 20, h: 12 } }]);
  const card = page.locator('.widget-card').first();
  const chips = card.locator('.card-chips');
  const channel = chips.locator('select');
  const mute = chips.getByRole('button', { name: 'Mute', exact: true });
  await expect(mute).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of [1024, 640]) {
    await page.setViewportSize({ width, height: 768 });
    // react-grid-layout responds after the viewport resize. Wait for its
    // card width to settle before scrolling against the final clip width.
    let lastWidth = -1, stableWidths = 0;
    await expect.poll(async () => {
      const next = (await card.boundingBox())!.width;
      stableWidths = next === lastWidth ? stableWidths + 1 : 0;
      lastWidth = next;
      return stableWidths;
    }, { intervals: [100] }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => {
      const a = await channel.boundingBox(), b = await mute.boundingBox();
      return Math.abs(a!.y + a!.height / 2 - b!.y - b!.height / 2);
    }).toBeLessThanOrEqual(3);
    // At 1024 the row now just fits (the neutral button base made the link chip 1.5px narrower); only the narrow clip must scroll.
    if (width === 640) await expect.poll(() => chips.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await chips.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await expect(mute).toBeInViewport();
    await expect(card.getByRole('button', { name: 'Show parameters', exact: true })).toHaveAttribute('aria-expanded', 'false');
  }

  // The Live TV flex layout must not override the global collapse setting.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.locator("nav.left-rail").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("dialog", { name: "Settings", exact: true }).getByRole("tab", { name: "Widget", exact: true }).click();
  await page.getByRole("switch", { name: "Collapse widget controls", exact: true }).click();
  await page.getByRole("dialog", { name: "Settings", exact: true }).getByRole("button", { name: "Done", exact: true }).click();
  const chevron = card.getByRole("button", { name: "Show widget controls", exact: true });
  await expect(chevron).toHaveAttribute("aria-expanded", "false");
  await expect(chips).toBeHidden();
  await chevron.click();
  await expect(chips).toBeVisible();
  await expect(channel).toHaveCount(1);
  await expect(mute).toHaveCount(1);
  await card.getByRole("button", { name: "Show parameters", exact: true }).click();
  const panel = card.getByRole("region", { name: "Parameters", exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.param-field select')).toHaveCount(0);
  await chevron.click();
  await expect(chips).toBeHidden();
  await expect(panel.locator('.param-field select')).toBeVisible();
});

test("overflowing ordinary title controls accept mouse focus and persist select edits", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 844 });
  const seed = dashboardSeed([{
    id: "c-echo", widgetId: "param_echo", backendId: "builtin",
    params: { ticker: "AAPL", date: "2026-10-03", year: "2023" },
    layout: { x: 0, y: 0, w: 20, h: 8 },
  }]);
  seed["backends.json"] = "[]";
  await seedApp(page, seed);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const card = page.locator(".widget-card");
  const strip = card.locator(".card-chips");
  await card.evaluate(async el => {
    await Promise.all((el.closest(".react-grid-item") ?? el).getAnimations({subtree: true})
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)));
  });
  const year = strip.getByRole("combobox", { name: "Year", exact: true });
  await expect(year).toHaveValue("2023");
  await expect(strip).toHaveClass(/card-chips-overflowing/);
  expect(await strip.evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))).toBeLessThanOrEqual(4);
  await year.evaluate(el => {
    const strip = el.closest(".card-chips") as HTMLElement;
    const view = strip.getBoundingClientRect(), box = el.getBoundingClientRect();
    strip.scrollLeft += box.left + box.width / 2 - (view.left + view.width / 2);
  });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await test.info().attach("ordinary-control-hit", {contentType: "application/json", body: JSON.stringify(await year.evaluate(el => {
    const strip = el.closest(".card-chips") as HTMLElement, box = el.getBoundingClientRect(), view = strip.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {box: box.toJSON(), viewport: view.toJSON(), scrollLeft: strip.scrollLeft, clientWidth: strip.clientWidth,
      clientHeight: strip.clientHeight, offsetHeight: strip.offsetHeight, paddingBottom: getComputedStyle(strip).paddingBottom,
      hitTag: hit?.tagName, hitClass: hit?.getAttribute("class"), containsHit: el.contains(hit)};
  }))});
  await expect.poll(() => year.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
  const box = (await year.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(year).toBeFocused();
  // WebKit's native SELECT menu keyboard behavior differs in headless runs.
  // Use its select driver only after the actual mouse hit/focus has succeeded.
  await page.keyboard.press("Escape");
  await year.selectOption("2024");
  await expect(card.locator('dd[aria-label="year"]')).toHaveText("2024");
  await expect.poll(() => page.evaluate(() => JSON.parse(window.__bdobb!.read!("dashboards/d1.json")!).tabs[0].cards[0].params.year)).toBe("2024");
  await page.setViewportSize({ width: 1920, height: 844 });
  // The saved grid width constrains the card independently of the viewport.
  // Give the same controls a full-width card and verify they actually fit.
  await card.getByRole("button", { name: "Maximize", exact: true }).click();
  await expect.poll(() => strip.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(strip).not.toHaveClass(/card-chips-overflowing/);
  expect(await strip.evaluate(el => getComputedStyle(el).paddingBottom)).toBe("0px");
});
