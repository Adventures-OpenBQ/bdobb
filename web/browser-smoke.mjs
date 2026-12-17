// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Real HTTPS/browser auth smoke test. Synthetic identities and quote data only.
 * Requires the web build, Playwright Chromium and openssl; never calls GitHub.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { encode } from "@auth/core/jwt";
import { createPreviewServer } from "./server.mjs";
import { readConfig, SESSION_COOKIE } from "./config.mjs";

const dir = await mkdtemp(join(tmpdir(), "bdobb-browser-"));
let server, browser;
try {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
  server = createServer({ key: await readFile(join(dir, "key.pem")), cert: await readFile(join(dir, "cert.pem")) });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `https://localhost:${server.address().port}`;
  const config = readConfig({
    APP_ORIGIN: origin, AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_GITHUB_ID: "synthetic-client", AUTH_GITHUB_SECRET: "synthetic-secret",
    SESSION_EPOCH: "browser-test", GITHUB_ALLOWED_USER_IDS: "42",
    BACKEND_GATEWAY_ORIGIN: "https://gateway.example.com",
    BACKEND_GATEWAY_TOKEN: randomBytes(32).toString("base64url"),
  });
  // The gateway's per-user state store, in memory: what the page saves, and is seeded from.
  const saved = new Map();
  const app = createPreviewServer({ config, fetchUpstream: async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith("/state/")) {
      const name = parsed.pathname.split("/").slice(3).join("/");
      if (!name) return json({ files: Object.fromEntries(saved) });
      if (init.method === "PUT") saved.set(name, init.body.toString()); else saved.delete(name);
      return new Response(null, { status: 204 });
    }
    return new Response("unrouted", { status: 404 });
  } });
  function json(body) {
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  }
  server.on("request", (req, res) => app.emit("request", req, res));
  server.on("upgrade", (req, socket, head) => app.emit("upgrade", req, socket, head));
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  // A mistaken external request must never reach GitHub or a live provider.
  const external = [];
  const localOnly = route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url()); return route.abort();
  };
  await context.route("**/*", localOnly);
  const page = await context.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin);
  assert.equal((await context.request.get(origin + "/api/widgets.json")).status(), 401);
  await page.getByRole("link", { name: "Continue with GitHub" }).click();
  await page.getByRole("button", { name: /Sign in with GitHub/ }).waitFor();
  const value = await encode({
    token: { githubId: "42", epoch: config.epoch, deadline: Date.now() / 1000 + 3600 },
    secret: config.secret, salt: SESSION_COOKIE, maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value, domain: "localhost", path: "/",
    secure: true, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(origin);
  // Exercise the real authenticated static asset routes. Only the synthetic
  // dashboard and its local file are injected into this tab.
  const sqlContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  await sqlContext.addCookies(await context.cookies());
  await sqlContext.route("**/*", localOnly);
  const sqlPage = await sqlContext.newPage();
  sqlPage.on("pageerror", error => errors.push(error.message));
  const file = "11111111-1111-4111-8111-111111111111.csv";
  const seed = {
    "settings.json": "{}", "backends.json": "[]", ["files/" + file]: "amount\n20\n30\n28\n",
    "dashboards/d1.json": JSON.stringify({ id: "d1", name: "Local SQL", tabs: [{ id: "t1", name: "Main", cards: [
      { id: "local", title: "Local prices", widgetId: "local_table", backendId: "builtin", params: { file },
        layout: { x: 0, y: 0, w: 20, h: 16 } },
      { id: "total", title: "SQL total", widgetId: "linked_table", backendId: "builtin", params: {},
        layout: { x: 20, y: 0, w: 20, h: 16 }, linkedSql: { version: 1,
          sources: [{ alias: "prices", sourceWidgetId: "local" }], sql: "SELECT sum(amount) AS total FROM prices" } },
    ] }] }),
  };
  await sqlPage.route(origin + "/preview-bootstrap.js", route => route.fulfill({
    contentType: "application/javascript", body: "window.__bdobbSeed=" + JSON.stringify(seed),
  }));
  const assets = [];
  sqlPage.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (/^\/assets\/(sql\.worker-.*\.js|duckdb-.*\.wasm)$/.test(path)) assets.push([path, response.status()]);
  });
  await sqlPage.goto(origin);
  await sqlPage.getByRole("cell", { name: "20", exact: true }).waitFor({ timeout: 10000 });
  const total = sqlPage.locator(".widget-card").filter({ hasText: "SQL total" });
  const show = total.getByRole("button", { name: "Show parameters" });
  if (await show.isVisible()) await show.click();
  // The SQL and its Local review strip live in the Edit SQL… dialog.
  await total.getByRole("button", { name: "Edit SQL…", exact: true }).click({ timeout: 5000 });
  const sqlDialog = sqlPage.getByRole("dialog", { name: "Linked SQL table" });
  const review = sqlDialog.getByRole("region", { name: "Local review" });
  await review.getByRole("button", { name: "Enable locally", exact: true }).click({ timeout: 10000 });
  await review.getByText("Enabled locally").waitFor({ timeout: 5000 });
  await sqlDialog.getByRole("button", { name: "Close", exact: true }).click();
  await sqlDialog.waitFor({ state: "hidden" });
  await total.getByRole("button", { name: "Hide parameters" }).click();
  try {
    await total.getByRole("cell", { name: "78", exact: true }).waitFor({ timeout: 12000 });
  } finally {
    console.log("Private SQL asset responses", assets);
  }
  assert.ok(assets.some(([path]) => path.endsWith(".wasm")));
  assert.ok(assets.some(([path]) => path.endsWith(".js")));
  assert.ok(assets.every(([, status]) => status === 200));
  const anonymous = await browser.newContext({ ignoreHTTPSErrors: true });
  for (const [path] of assets) assert.equal((await anonymous.request.get(origin + path)).status(), 401);
  await anonymous.close();
  await sqlContext.close();
  // The seed at this line is the built-ins dashboard (web/bootstrap.mjs): no /api
  // card, so the edit-save-reseed round trip runs on the Grouping tab's Parameter
  // echo card (found by its Ticker field: the Note above it names the card in its
  // text), whose Ticker starts at the group's AAPL.
  const grouping = page.getByRole("tab", { name: "Grouping" });
  const echoCard = page.locator(".widget-card")
    .filter({ has: page.getByRole("textbox", { name: "Ticker" }) }).first();
  const echoed = text => echoCard.getByRole("definition").filter({ hasText: new RegExp(`^${text}$`) }).waitFor();
  await grouping.click();
  await echoed("AAPL");
  // The notice bar takes 28px off the top of the page, and the app shell is sized
  // from the VIEWPORT (100dvh), not from #root -- so unless the web build gives
  // those 28px back, the shell runs past the bottom and carries the rail's last
  // bottom-pinned row, Help, below the fold. Found 2026-09-20 ("no help on the app").
  const helpBox = await page.getByRole("button", { name: "Help", exact: true }).boundingBox();
  assert.ok(helpBox && helpBox.y + helpBox.height <= page.viewportSize().height,
    `Help is below the fold: ${JSON.stringify(helpBox)} in ${JSON.stringify(page.viewportSize())}`);
  await echoCard.getByRole("textbox", { name: "Ticker" }).fill("MSFT");
  await echoCard.getByRole("textbox", { name: "Ticker" }).press("Enter");
  await echoed("MSFT");
  // "vercel is not saving the configuration" (2026-09-20): the change is mirrored to the
  // signed-in user's state -- the whole store on this first save, the seeded dashboard included.
  for (let i = 0; i < 50 && !saved.get("dashboards/preview.json")?.includes("MSFT"); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(saved.get("dashboards/preview.json")?.includes("MSFT"), JSON.stringify([...saved.keys()]));
  assert.ok(saved.has("backends.json"), JSON.stringify([...saved.keys()]));
  // A session that lapses while the app is open (it is a hard one-hour deadline): the next
  // request to this origin answers 401, and the app goes to the sign-in page rather than
  // reporting every backend offline, which is what it did until 2026-09-20.
  const session = await context.cookies();
  await context.clearCookies();
  // Whichever request meets the lapsed session first sends the app to sign-in:
  // usually the refetch this edit triggers, but a debounced state save still
  // pending from the edit above can beat it, and then the page is already
  // leaving while the fill waits on its input. Either way is the behaviour
  // under test, so the edit is best-effort and the sign-in page is the assertion.
  const signedOut = page.waitForURL(/\/auth\/signin/);
  await echoCard.getByRole("textbox", { name: "Ticker" }).fill("NVDA", { timeout: 5000 })
    .then(() => echoCard.getByRole("textbox", { name: "Ticker" }).press("Enter", { timeout: 5000 }))
    .catch(() => {});
  await signedOut;
  await context.addCookies(session);
  await page.goto(origin);
  await grouping.click();
  await echoed("MSFT");
  assert.ok(!saved.get("dashboards/preview.json").includes("NVDA"));
  await page.getByRole("link", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("link", { name: "Continue with GitHub" }).waitFor();
  assert.equal((await context.cookies()).filter(c => c.name === SESSION_COOKIE).length, 0);
  assert.equal((await context.request.get(origin + "/api/widgets.json")).status(), 401);
  await page.setViewportSize({ width: 375, height: 812 });
  // Runs in the page's browser context, not this Node process: window is a
  // page global there, not a lint violation.
  /* eslint-disable no-undef */
  assert.equal(await page.evaluate(
    () => window.document.documentElement.scrollWidth > window.innerWidth), false);
  /* eslint-enable no-undef */
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("PASS: HTTPS login form, private SQL execution and assets, seeded built-ins dashboard, per-user state saved + reseeded on reload, lapsed session goes to sign-in, CSRF logout, mobile login; no external requests.");
} finally {
  await browser?.close();
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(dir, { recursive: true, force: true });
}
