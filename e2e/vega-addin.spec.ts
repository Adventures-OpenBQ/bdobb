// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { createHash } from "node:crypto";

test("bundled Vega guest renders and updates chart data under the sandbox policy", async ({ page }) => {
  const bundle = await build({entryPoints:["plugins/vega/render.mjs"], bundle:true, write:false,
    format:"iife", globalName:"vegaGuest", minify:true});
  const script = bundle.outputFiles[0].text + `
    const events = new Map();
    let data = {data:{values:[{x:"A",y:2},{x:"B",y:4}]},mark:"bar",
      encoding:{x:{field:"x",type:"nominal"},y:{field:"y",type:"quantitative"}}};
    const model = {get:k => k==="data" ? data : {mode:"dark"},
      on:(k,f)=>events.set(k,f),off:k=>events.delete(k)};
    const dispose=vegaGuest.render({model,el:document.body});
    addEventListener("message", e=>{
      if(e.data==="dispose") {dispose();document.body.dataset.listeners=events.size;return}
      data=e.data;events.get("change:data")();
    });`;
  const inline = script.replace(/<\/script/gi,"<\\/script");
  const sha = createHash("sha256").update(inline).digest("base64");
  const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${sha}'; style-src 'unsafe-inline'"><body><script>${inline}</script>`;
  await page.setContent('<iframe sandbox="allow-scripts"></iframe>');
  await page.locator("iframe").evaluate((frame, src) => { (frame as HTMLIFrameElement).srcdoc=src; },html);
  const guest = page.frameLocator("iframe");
  await expect(guest.locator(".role-mark > path")).toHaveCount(2);
  const raw = {data:[{name:"points",values:[{value:7}]}],
    marks:[{type:"symbol",from:{data:"points"},encode:{enter:{x:{field:"value"},y:{value:10}}}}]};
  await page.locator("iframe").evaluate((f,spec)=>(f as HTMLIFrameElement).contentWindow!.postMessage(spec,"*"),raw);
  await expect(guest.locator(".role-mark > path")).toHaveCount(1);
  await page.locator("iframe").evaluate(f=>(f as HTMLIFrameElement).contentWindow!.postMessage("dispose","*"));
  await expect(guest.locator("body")).toHaveAttribute("data-listeners","0");
});
