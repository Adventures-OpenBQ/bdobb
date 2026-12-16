// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Footer actions share an idle muted colour; disabled actions are additionally
// dimmed and lose the pointer cursor. Assert the actual footer contract.
import { expect, test } from "@playwright/test";
import { seedCards } from "./fixtures";

test("a disabled footer action is dimmed and its enabled state is restored", async ({ page }) => {
  await seedCards(page, [{ id: "c-screener", widgetId: "screener", backendId: "b1", params: {}, layout: { x: 0, y: 0, w: 40, h: 14 } }]);
  const clear = page.getByRole("button", { name: "Clear selection" });
  await expect(clear).toBeDisabled();
  const muted = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--text-muted)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(clear).toHaveCSS("color", muted);
  await expect(clear).toHaveCSS("opacity", "0.55");
  await expect(clear).toHaveCSS("cursor", "default");
  await page.getByRole("checkbox", { name: /^Select row / }).first().click();
  await expect(clear).toBeEnabled();
  await expect(clear).toHaveCSS("color", muted);
  await expect(clear).toHaveCSS("opacity", "1");
  await expect(clear).toHaveCSS("cursor", "pointer");
  await clear.click();
  await expect(clear).toBeDisabled();
  await expect(clear).toHaveCSS("opacity", "0.55");
});
