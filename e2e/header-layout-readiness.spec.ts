// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import {expect,test} from "@playwright/test";
import {waitForCardLayout} from "./fixtures";

test("header baseline waits for the grid's initial width transition",async({page})=>{
 await page.setContent(`<style>.react-grid-item{transition:width 200ms linear}.widget-card{width:100%;height:40px}</style><div class="react-grid-item" style="width:600px"><article class="widget-card"></article></div>`);
 const card=page.locator('.widget-card');await expect(card).toHaveJSProperty('offsetWidth',600);
 await page.evaluate(()=>{(document.querySelector('.react-grid-item') as HTMLElement).style.width='300px'});
 await waitForCardLayout(card);
 expect((await card.boundingBox())!.width).toBe(300);
});
