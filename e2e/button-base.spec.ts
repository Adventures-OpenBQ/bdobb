// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from "@playwright/test";
import { defaultSeed, seedApp } from "./fixtures";

/**
 * jsdom loads no CSS, so the neutral base for class-less buttons
 * (`:where(button)` in styles.css) is only observable in a real browser.
 */
test.beforeEach(async ({ page }) => {
  await seedApp(page, defaultSeed());
  await page.getByRole("tab", { name: "Main" }).waitFor();
});

test("a class-less button gets the neutral base, not the native grey ButtonFace", async ({ page }) => {
  const s = await page.evaluate(() => {
    const b = document.createElement("button");
    b.textContent = "bare";
    document.body.append(b);
    const cs = getComputedStyle(b);
    const out = {
      bg: cs.backgroundColor,
      border: `${cs.borderTopWidth} ${cs.borderTopStyle}`,
      radius: cs.borderTopLeftRadius,
      padding: `${cs.paddingTop} ${cs.paddingRight}`,
    };
    b.remove();
    return out;
  });
  expect(s).toEqual({ bg: "rgba(0, 0, 0, 0)", border: "1px solid", radius: "4px", padding: "3px 8px" });
});

test("a class-less aria-selected / aria-pressed button takes the accent", async ({ page }) => {
  const s = await page.evaluate(() => {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const probe = document.createElement("span");
    probe.style.color = accent;
    document.body.append(probe);
    const accentRgb = getComputedStyle(probe).color;
    probe.remove();
    const colors = ["aria-selected", "aria-pressed"].map((attr) => {
      const b = document.createElement("button");
      b.setAttribute(attr, "true");
      document.body.append(b);
      const c = getComputedStyle(b).color;
      b.remove();
      return c;
    });
    return { accentRgb, colors };
  });
  expect(s.colors).toEqual([s.accentRgb, s.accentRgb]);
});

test("a disabled class-less aria-selected / aria-pressed button shows muted text", async ({ page }) => {
  const s = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--text-muted)";
    document.body.append(probe);
    const muted = getComputedStyle(probe).color;
    probe.remove();
    const colors = ["aria-selected", "aria-pressed"].map((attr) => {
      const b = document.createElement("button");
      b.setAttribute(attr, "true");
      b.disabled = true;
      document.body.append(b);
      const c = getComputedStyle(b).color;
      b.remove();
      return c;
    });
    return { muted, colors };
  });
  expect(s.colors).toEqual([s.muted, s.muted]);
});

test("the hover token resolves in both themes", async ({ page }) => {
  // v4 defaults to theme "System", which follows the emulated OS (light), so pin dark first.
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  const dark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--picker-hover").trim());
  expect(dark).toBe("#2a3340");
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  const light = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--picker-hover").trim());
  expect(light).toBe("#e5e9f0");
});
