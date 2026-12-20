// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from "@playwright/test";
import { MOCK_URL, dashboardSeed, seedApp } from "./fixtures";

const icon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const feeds = [
  { url: "https://wire.example/feed", name: "", tab: "Wire" },
  { url: "https://research.example/feed", name: "", tab: "Research" },
];
const article = (id: number) => ({ id, feed_id: id, title: `Headline ${id}`, link: `https://story.example/${id}`, author: null, published_at: null, sort_at: 1756800000 + id });
const seed = (layout: string) => dashboardSeed([{ id: "owned-news", widgetId: "news", backendId: "builtin", params: { url: MOCK_URL, layout, autoScroll: "off" }, news: { feeds, tabOrder: ["Research", "Wire"] }, layout: { x: 0, y: 0, w: 40, h: 12 } }]);

for (const layout of ["vertical", "horizontal"]) {
  test(`pushed feed records update ${layout} icons without fallback reconnect`, async ({ page }) => {
    await page.clock.install();
    let connections = 0;
    let active = 0;
    let push: ((value: object) => void) | undefined;
    await page.routeWebSocket(`${MOCK_URL.replace(/^http/, "ws")}/ws/news`, ws => {
      connections++;
      active++;
      ws.onClose(() => { active--; });
      push = value => ws.send(JSON.stringify(value));
      ws.onMessage(raw => {
        if (!JSON.parse(String(raw)).subscribe) return;
        ws.send(JSON.stringify({ feeds: feeds.map((f, i) => ({ id: i + 1, url: f.url, title: null, favicon: null })) }));
        for (const id of [1, 2]) ws.send(JSON.stringify(article(id)));
      });
    });
    await page.route(`${MOCK_URL}/api/news*`, route => route.fulfill({ json: { articles: [], next_cursor: null } }));
    await seedApp(page, seed(layout));
    const card = page.locator('[data-card-id="owned-news"]');
    await expect(card.getByRole("tab")).toHaveText(["All", "Research", "Wire"]);
    await expect(card.locator(layout === "horizontal" ? ".news-card-title" : ".news-title")).toHaveText(["Headline 2", "Headline 1"]);
    await expect.poll(() => active).toBe(1);
    const connected = connections; // React StrictMode may close its initial development mount.
    expect(connected).toBeGreaterThanOrEqual(1);
    expect(connected).toBeLessThanOrEqual(2);
    for (const [i, f] of feeds.entries()) push!({ feed_id: i + 1, feed: { id: i + 1, url: f.url, title: `Publisher ${i + 1}`, favicon: icon } });
    await expect(card.locator(".news-icon")).toHaveCount(2);
    // A partial push must not erase the title/icon delivered moments earlier.
    push!({ feed_id: 1, feed: { id: 1, url: feeds[0].url, title: null, favicon: null } });
    await page.clock.fastForward(11000);
    await expect(card.locator(".news-icon")).toHaveCount(2);
    expect(connections).toBe(connected);
    expect(active).toBe(1);
    for (const image of await card.locator(".news-icon").all()) {
      await expect(image).toHaveAttribute("src", icon);
      await expect(image).toHaveJSProperty("complete", true);
      expect(await image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    if (layout === "horizontal") {
      const marks = card.locator(".news-card-mark");
      await expect(marks).toHaveCount(2);
      await expect(marks.first()).toHaveCSS("opacity", "0.25");
      await expect(marks.first()).toHaveCSS("pointer-events", "none");
      const mark = await marks.first().boundingBox(), small = await card.locator(".news-icon").first().boundingBox();
      expect(mark!.height).toBeGreaterThan(small!.height * 2);
      await expect(card.locator(".news-card").first()).toHaveAttribute("title", "Publisher 2");
    }
    await card.getByRole("tab", { name: "Research", exact: true }).click();
    await expect(card.locator(layout === "horizontal" ? ".news-card-title" : ".news-title")).toHaveText(["Headline 2"]);
    await page.screenshot({ path: test.info().outputPath(`${layout}.png`) });
  });
}

test("a subscribe-only producer keeps the bounded missing-icon fallback", async ({ page }) => {
  await page.clock.install();
  let connections = 0;
    let active = 0;
  await page.routeWebSocket(`${MOCK_URL.replace(/^http/, "ws")}/ws/news`, ws => {
    connections++;
      active++;
      ws.onClose(() => { active--; });
    ws.onMessage(raw => { if (JSON.parse(String(raw)).subscribe) ws.send(JSON.stringify({ feeds: feeds.map((f, i) => ({ id: i + 1, url: f.url, title: null, favicon: null })) })); });
  });
  await page.route(`${MOCK_URL}/api/news*`, route => route.fulfill({ json: { articles: [], next_cursor: null } }));
  await seedApp(page, seed("horizontal"));
  await expect(page.getByRole("img", { name: "live", exact: true })).toBeVisible();
  await expect.poll(() => active).toBe(1);
  const connected = connections;
  expect(connected).toBeGreaterThanOrEqual(1);
  expect(connected).toBeLessThanOrEqual(2);
  await page.clock.fastForward(10001);
  await expect.poll(() => connections).toBe(connected + 1);
  await expect.poll(() => active).toBe(1);
  await page.clock.fastForward(20000);
  expect(connections).toBe(connected + 1);
});
