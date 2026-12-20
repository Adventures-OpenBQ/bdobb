// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from "@playwright/test";
import { defaultSeed, seedApp } from "./fixtures";

/** jsdom loads no CSS, so the light accent is only observable in a real browser. */
test("light --accent is the one AA green, inside and outside .bd-dialog", async ({ page }) => {
  await seedApp(page, defaultSeed());
  await page.getByRole("tab", { name: "Main" }).waitFor();
  const s = await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
    const d = document.createElement("div");
    d.className = "bd-dialog";
    document.body.append(d);
    const out = {
      outside: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
      inside: getComputedStyle(d).getPropertyValue("--accent").trim(),
      action: getComputedStyle(document.documentElement).getPropertyValue("--bd-action").trim(),
    };
    d.remove();
    return out;
  });
  expect(s).toEqual({ outside: "#08785c", inside: "#08785c", action: "#08785c" });
});

test.describe("OS light, no data-theme (the @media path)", () => {
  test.use({ colorScheme: "light" });
  test("the prefers-color-scheme block also carries the AA accent", async ({ page }) => {
    await seedApp(page, defaultSeed());
    await page.getByRole("tab", { name: "Main" }).waitFor();
    // The app always resolves "System" to a concrete data-theme once mounted; drop it to exercise the media block alone.
    const accent = await page.evaluate(() => {
      delete document.documentElement.dataset.theme;
      return getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    });
    expect(accent).toBe("#08785c");
  });
});
