// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { encode } from "@auth/core/jwt";
import { readConfig, SESSION_COOKIE } from "./config.mjs";
import { createPreviewServer } from "./server.mjs";
import { bootstrap } from "./bootstrap.mjs";
import { frameCsp, shellPage, SHELL, HASH } from "./plugin-shell.mjs";

const env = {
  APP_ORIGIN: "https://preview.example.com",
  AUTH_SECRET: "test-only-secret-never-use-in-production-123",
  AUTH_GITHUB_ID: "test-client", AUTH_GITHUB_SECRET: "test-client-secret",
  SESSION_EPOCH: "test-1", GITHUB_ALLOWED_USER_IDS: "42",
  BACKEND_GATEWAY_ORIGIN: "https://gateway.example.com",
  BACKEND_GATEWAY_TOKEN: "test-only-gateway-token-not-a-real-credential",
};
const charts = { ...env, PREVIEW_CHARTS: "true" };
const MiB = 1024 * 1024;
async function cookie() {
  return `${SESSION_COOKIE}=${await encode({
    token: { githubId: "42", epoch: "test-1", deadline: Date.now() / 1000 + 3600 },
    secret: env.AUTH_SECRET, salt: SESSION_COOKIE, maxAge: 3600,
  })}`;
}
async function fixture(t, { environment = charts, upstream = () => json({ ok: true }) } = {}) {
  const assets = await mkdtemp(join(tmpdir(), "bdobb-charts-"));
  await writeFile(join(assets, "index.html"), "<html>private dashboard</html>");
  const calls = [];
  const server = createPreviewServer({ config: readConfig(environment), assets,
    fetchUpstream: async (url, options) => { calls.push({ url, options }); return upstream(url, options); } });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await rm(assets, { recursive: true, force: true });
  });
  const port = server.address().port;
  const call = (path, { headers = {}, method = "GET", body } = {}) => new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, method, headers: { host: "preview.example.com", ...headers } }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, buffer: Buffer.concat(chunks), body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject); req.end(body);
  });
  return { call, calls };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Set-Cookie": "leak=1" } });
const zip = bytes => new Response(bytes, { headers: { "Content-Type": "application/zip" } });
const post = async (extra = {}) => ({ Cookie: await cookie(), Origin: env.APP_ORIGIN, "Content-Type": "application/json", ...extra });

for (const count of [6, 20]) {
  test(`card symbol list of ${count} forwards through authenticated POST`, async t => {
    const { call, calls } = await fixture(t);
    const symbols = Array.from({ length: count }, (_, i) => `SYM${i}`).join(",");
    const res = await call(`/arts/series?symbol=${encodeURIComponent(symbols)}&interval=1d`, {
      method: "POST", headers: await post(), body: "{}",
    });
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].url).searchParams.get("symbol"), symbols);
    assert.equal(calls[0].options.headers.Authorization, "Bearer " + env.BACKEND_GATEWAY_TOKEN);
    assert.equal(calls[0].options.headers.Cookie, undefined);
  });

  test(`card symbol list of ${count} gets an authenticated socket ticket`, async t => {
    const { call, calls } = await fixture(t);
    const symbols = Array.from({ length: count }, (_, i) => `SYM${i}`).join(",");
    const target = `/arts/arts_chart_ws?symbol=${encodeURIComponent(symbols)}&interval=1d`;
    const res = await call("/socket-ticket?for=" + encodeURIComponent(target), { headers: { Cookie: await cookie() } });
    assert.equal(res.status, 200);
    const url = new URL(JSON.parse(res.body).url);
    assert.equal(url.pathname, "/arts_chart_ws");
    assert.equal(url.searchParams.get("symbol"), symbols);
    assert.ok(url.searchParams.get("ticket"));
    assert.equal(res.body.includes(env.BACKEND_GATEWAY_TOKEN), false);
    assert.deepEqual(calls, []);
  });
}

test("card symbol list of 21 is refused before POST forwarding or ticket issuance", async t => {
  const { call, calls } = await fixture(t);
  const symbols = Array.from({ length: 21 }, (_, i) => `SYM${i}`).join(",");
  assert.equal((await call(`/arts/series?symbol=${encodeURIComponent(symbols)}`, {
    method: "POST", headers: await post(), body: "{}",
  })).status, 404);
  const target = `/arts/arts_chart_ws?symbol=${encodeURIComponent(symbols)}`;
  assert.equal((await call("/socket-ticket?for=" + encodeURIComponent(target), {
    headers: { Cookie: await cookie() },
  })).status, 404);
  assert.deepEqual(calls, []);
});

test("card clock-bar grammar matches the current backend for POST and socket tickets", async t => {
  const { call, calls } = await fixture(t);
  for (const barStart of ["open", "clock"]) {
    const query = `symbol=AAPL&interval=1d&bar_start=${barStart}`;
    assert.equal((await call(`/arts/series?${query}`, {
      method: "POST", headers: await post(), body: "{}",
    })).status, 200);
    assert.equal(new URL(calls.at(-1).url).searchParams.get("bar_start"), barStart);
    const res = await call("/socket-ticket?for=" + encodeURIComponent(`/arts/arts_chart_ws?${query}`), {
      headers: { Cookie: await cookie() },
    });
    assert.equal(res.status, 200);
    assert.equal(new URL(JSON.parse(res.body).url).searchParams.get("bar_start"), barStart);
  }
  const before = calls.length;
  assert.equal((await call("/arts/series?symbol=AAPL&bar_start=other", {
    method: "POST", headers: await post(), body: "{}",
  })).status, 404);
  assert.equal((await call("/socket-ticket?for=" + encodeURIComponent("/arts/arts_chart_ws?symbol=AAPL&bar_start=other"), {
    headers: { Cookie: await cookie() },
  })).status, 404);
  assert.equal(calls.length, before);
});

test("PREVIEW_CHARTS is true/false and needs the gateway", () => {
  assert.throws(() => readConfig({ ...env, PREVIEW_CHARTS: "yes" }), /PREVIEW_CHARTS/);
  assert.throws(() => readConfig({ ...charts, BACKEND_GATEWAY_ORIGIN: "", BACKEND_GATEWAY_TOKEN: "" }), /PREVIEW_CHARTS/);
  assert.equal(readConfig(charts).charts, true);
  assert.equal(readConfig({ ...env, PREVIEW_CHARTS: "false" }).charts, false);
  assert.equal(readConfig(env).charts, false);
});

test("GET /arts/widgets.json is forwarded with the gateway token and nothing of the browser's", async t => {
  const { call, calls } = await fixture(t);
  const res = await call("/arts/widgets.json", { headers: { Cookie: await cookie(), Authorization: "Bearer browser-secret" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers["set-cookie"], undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, env.BACKEND_GATEWAY_ORIGIN + "/widgets.json");
  assert.equal(calls[0].options.headers.Authorization, "Bearer " + env.BACKEND_GATEWAY_TOKEN);
  assert.equal(calls[0].options.headers.Cookie, undefined);
});

test("POST /arts/series forwards a JSON body, query re-serialised by the policy", async t => {
  const { call, calls } = await fixture(t);
  const res = await call("/arts/series?symbol=AAPL&interval=1d", { method: "POST", headers: await post(), body: '{"op":"query","args":{}}' });
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, env.BACKEND_GATEWAY_ORIGIN + "/series?symbol=AAPL&interval=1d");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer " + env.BACKEND_GATEWAY_TOKEN);
  assert.equal(Buffer.from(calls[0].options.body).toString(), '{"op":"query","args":{}}');
});

test("a POST body over 256 KiB is a 413 and a foreign or missing Origin a 403; neither is forwarded", async t => {
  const { call, calls } = await fixture(t);
  const big = JSON.stringify({ pad: "x".repeat(256 * 1024) });
  assert.equal((await call("/arts/series", { method: "POST", headers: await post(), body: big })).status, 413);
  const small = '{"op":"query"}';
  assert.equal((await call("/arts/series", { method: "POST", headers: await post({ Origin: "https://evil.example.com" }), body: small })).status, 403);
  const noOrigin = await post();
  delete noOrigin.Origin;
  assert.equal((await call("/arts/series", { method: "POST", headers: noOrigin, body: small })).status, 403);
  assert.equal((await call("/arts/series", { method: "POST", headers: await post({ "Content-Type": "text/plain" }), body: small })).status, 415);
  assert.deepEqual(calls, []);
});

test("GET /arts/plugin/arts-charts.zip relays the bytes as application/zip", async t => {
  const bytes = Buffer.from([0x50, 0x4b, 3, 4, 0, 255, 128, 7]);
  const { call, calls } = await fixture(t, { upstream: () => zip(bytes) });
  const res = await call("/arts/plugin/arts-charts.zip", { headers: { Cookie: await cookie() } });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "application/zip");
  assert.deepEqual(res.buffer, bytes);
  assert.equal(calls[0].url, env.BACKEND_GATEWAY_ORIGIN + "/plugin/arts-charts.zip");
  assert.equal(calls[0].options.headers.Authorization, "Bearer " + env.BACKEND_GATEWAY_TOKEN);
});

test("answers are capped at 8 MiB (JSON) and 4 MiB (zip); an over-cap answer is a 502, never truncated", async t => {
  let make;
  const { call } = await fixture(t, { upstream: () => make() });
  const headers = { Cookie: await cookie() };
  make = () => new Response(Buffer.alloc(8 * MiB, 120), { headers: { "Content-Type": "application/json" } });
  assert.equal((await call("/arts/widgets.json", { headers })).status, 200);
  make = () => new Response(Buffer.alloc(8 * MiB + 1, 120), { headers: { "Content-Type": "application/json" } });
  assert.equal((await call("/arts/widgets.json", { headers })).status, 502);
  make = () => zip(Buffer.alloc(4 * MiB, 1));
  assert.equal((await call("/arts/plugin/arts-charts.zip", { headers })).status, 200);
  make = () => zip(Buffer.alloc(4 * MiB + 1, 1));
  assert.equal((await call("/arts/plugin/arts-charts.zip", { headers })).status, 502);
});

test("a signed-out request to any /arts path is refused and never forwarded", async t => {
  const { call, calls } = await fixture(t);
  for (const [method, path] of [["GET", "/arts/widgets.json"], ["POST", "/arts/series"], ["GET", "/arts/plugin/arts-charts.zip"], ["GET", "/arts/foo"]]) {
    const res = await call(path, { method, headers: method === "POST" ? { Origin: env.APP_ORIGIN, "Content-Type": "application/json" } : {}, body: method === "POST" ? "{}" : undefined });
    assert.equal(res.status, 401, path);
  }
  assert.deepEqual(calls, []);
});

test("an unlisted /arts path, an unknown query key, or a method the relay does not admit is a 404, never forwarded", async t => {
  const { call, calls } = await fixture(t);
  const headers = { Cookie: await cookie() };
  for (const path of ["/arts/foo", "/arts/series?bogus=1", "/arts/series?symbol=AAPL", // GET /series is the policy's but never the relay's
    "/arts/widgets.json?x=1", "/arts/plugin/arts-charts.zip?x=1",
    "/arts/charts", "/arts/charts/widgets.json", "/arts/ta_registry", "/arts//widgets.json", "/arts/widgets.json/", "/arts", "/arts/", "/artsy/widgets.json"]) {
    assert.equal((await call(path, { headers })).status, 404, path);
  }
  assert.equal((await call("/arts/series?bogus=1", { method: "POST", headers: await post(), body: "{}" })).status, 404);
  assert.equal((await call("/arts/widgets.json", { method: "POST", headers: await post(), body: "{}" })).status, 404);
  assert.deepEqual(calls, []);
});

test("a gateway 401 for /arts/series is a 502 with no upstream body; other statuses are the policy's", async t => {
  let status = 401;
  const { call } = await fixture(t, { upstream: () => json({ secret: "upstream-detail" }, status) });
  const headers = await post();
  let res = await call("/arts/series", { method: "POST", headers, body: "{}" });
  assert.equal(res.status, 502);
  assert.doesNotMatch(res.body, /upstream-detail/);
  status = 429;
  assert.equal((await call("/arts/series", { method: "POST", headers, body: "{}" })).status, 429);
  status = 500;
  assert.equal((await call("/arts/series", { method: "POST", headers, body: "{}" })).status, 502);
});

test("a non-200 answer keeps its mapped status but never its upstream body", async t => {
  let status = 400;
  const { call } = await fixture(t, { upstream: () => json({ detail: "UPSTREAM-SECRET-DETAIL" }, status) });
  const headers = await post();
  for (const code of [400, 404, 409, 429, 503, 201]) {
    status = code;
    const res = await call("/arts/series", { method: "POST", headers, body: "{}" });
    assert.equal(res.status, code);
    assert.equal(res.body, "", String(code));
  }
});

test("off (PREVIEW_CHARTS unset) every /arts path is a 404", async t => {
  const { call, calls } = await fixture(t, { environment: env });
  assert.equal((await call("/arts/widgets.json", { headers: { Cookie: await cookie() } })).status, 404);
  assert.equal((await call("/socket-ticket?for=" + encodeURIComponent("/arts/arts_chart_ws?symbol=AAPL&interval=1d"), { headers: { Cookie: await cookie() } })).status, 404);
  assert.deepEqual(calls, []);
});

test("a ticket for /arts/arts_chart_ws opens on the gateway under its grammar; anything else is a 404", async t => {
  const { call } = await fixture(t);
  const headers = { Cookie: await cookie() };
  const res = await call("/socket-ticket?for=" + encodeURIComponent("/arts/arts_chart_ws?symbol=AAPL&interval=1d"), { headers });
  assert.equal(res.status, 200);
  const url = new URL(JSON.parse(res.body).url);
  assert.equal(url.origin, env.BACKEND_GATEWAY_ORIGIN.replace("https:", "wss:"));
  assert.equal(url.pathname, "/arts_chart_ws");
  assert.equal(url.searchParams.get("symbol"), "AAPL");
  assert.equal(url.searchParams.get("interval"), "1d");
  assert.ok(url.searchParams.get("ticket"));
  assert.equal(res.body.includes(env.BACKEND_GATEWAY_TOKEN), false);
  for (const bad of ["/arts/other", "/arts/arts_chart_ws?symbol=AAPL&evil=1", "/arts//arts_chart_ws", "/arts/ta_registry",
    "/arts/ta_series_ws?symbol=AAPL&interval=1d&indicators=sma:period=20", "/arts/arts_chart_wsx?symbol=AAPL&interval=1d"]) {
    assert.equal((await call("/socket-ticket?for=" + encodeURIComponent(bad), { headers })).status, 404, bad);
  }
});

// Skipped while only the working-tree copy exists: the receipt is written by `pnpm gateway:vendor`.
test("web/charts-policy.mjs is the stack's file, verbatim, as its receipt records", { skip: !existsSync(new URL("./charts-policy.vendored.json", import.meta.url)) && "no receipt yet (working-tree copy)" }, () => {
  const text = readFileSync(new URL("./charts-policy.mjs", import.meta.url), "utf8");
  const pin = JSON.parse(readFileSync(new URL("./charts-policy.vendored.json", import.meta.url), "utf8"));
  const header = /^\/\/ vendored from openbq-docker (v\d+\.\d+\.\d+) funnel-gateway\/charts-policy\.mjs sha256:([0-9a-f]{64})\n/.exec(text);
  assert.ok(header, "first line names the tag and the hash");
  assert.equal(pin.path, "funnel-gateway/charts-policy.mjs");
  assert.match(pin.commit, /^[0-9a-f]{40}$/);
  assert.equal(header[1], pin.tag);
  assert.equal(header[2], pin.sha256);
  assert.equal(createHash("sha256").update(text.slice(header[0].length)).digest("hex"), pin.sha256);
});

test("GET /plugin-shell is the locked frame page: no session, no X-Frame-Options, charts only", async t => {
  const { call } = await fixture(t);
  for (const headers of [{}, { Cookie: await cookie() }]) {
    const res = await call("/plugin-shell", { headers });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /^text\/html/);
    assert.equal(res.body, shellPage());
    assert.equal(res.headers["content-security-policy"], frameCsp(HASH) + "; frame-ancestors 'self'; sandbox allow-scripts");
    assert.equal(res.headers["x-frame-options"], undefined);
  }
  assert.equal((await call("/plugin-shell?x=1")).status, 401);
  const off = await fixture(t, { environment: env });
  assert.equal((await off.call("/plugin-shell", { headers: { Cookie: await cookie() } })).status, 404);
});

test("the app page may frame its own origin, and every other response still denies framing", async t => {
  const { call } = await fixture(t);
  const headers = { Cookie: await cookie() };
  const page = await call("/", { headers });
  assert.match(page.headers["content-security-policy"], /frame-src 'self' https:\/\/www\.youtube\.com/);
  assert.equal(page.headers["x-frame-options"], "DENY");
  assert.equal((await call("/preview-bootstrap.js", { headers })).headers["x-frame-options"], "DENY");
  assert.equal((await call("/arts/widgets.json", { headers })).headers["x-frame-options"], "DENY");
});

test("the shell page and CSP served are the Rust scheme's, byte for byte", () => {
  const rust = readFileSync(new URL("../src-tauri/src/plugin_scheme.rs", import.meta.url), "utf8");
  const literal = name => {
    const m = new RegExp(`fn ${name}\\([^)]*\\) -> String \\{\\n\\s*format!\\("((?:[^"\\\\]|\\\\.)*)"`).exec(rust);
    assert.ok(m, name);
    return m[1].replaceAll('\\"', '"').replaceAll("{{", "{").replaceAll("}}", "}");
  };
  assert.equal(frameCsp("sha256-abc="), literal("frame_csp").replace("{shell_hash}", "sha256-abc="));
  assert.equal(shellPage(), literal("shell_page").replace("{SHELL}", () => SHELL));
});

const chartsConfig = readConfig(charts);
const seedOf = (saved, options = { charts: true }) => JSON.parse(/window\.__bdobbSeed=(.*);\n/.exec(bootstrap(chartsConfig, saved, options))[1]);
const arts = { id: "preview-arts", name: "Art's Charts (preview)", baseUrl: "https://preview.example.com/arts", authLocation: "header", validateWidgets: false };

test("bootstrap seeds preview-arts and one arts_chart card, and says plugins are on", () => {
  const text = bootstrap(chartsConfig, {}, { charts: true });
  assert.match(text, /window\.__bdobbPlugins=true;/);
  assert.match(text, /window\.__bdobbPluginFrame="https:\/\/preview\.example\.com\/plugin-shell";/);
  const files = seedOf(null);
  const backend = JSON.parse(files["backends.json"]).find(b => b.id === "preview-arts");
  assert.deepEqual(backend, { id: "preview-arts", name: backend.name, baseUrl: "https://preview.example.com/arts", authLocation: "header", validateWidgets: false });
  const tab = JSON.parse(files["dashboards/preview.json"]).tabs.find(x => x.name === "Art's Charts");
  assert.equal(tab.cards.length, 1);
  assert.equal(tab.cards[0].widgetId, "arts_chart");
  assert.equal(tab.cards[0].backendId, "preview-arts");
  const off = bootstrap(chartsConfig, {}, {});
  assert.doesNotMatch(off, /__bdobbPlugin|preview-arts/);
});

test("saved state gains preview-arts only when absent, keeps its dashboards, and is otherwise untouched", () => {
  const dash = JSON.stringify({ id: "mine", name: "Mine", tabs: [] });
  const saved = { "backends.json": JSON.stringify([{ id: "b1", name: "B", baseUrl: "https://b.example", authLocation: "header" }]), "dashboards/mine.json": dash };
  const merged = bootstrap(chartsConfig, saved, { charts: true });
  const files = JSON.parse(/window\.__bdobbSeed=(.*);\n/.exec(merged)[1]);
  assert.deepEqual(JSON.parse(files["backends.json"]).map(b => b.id), ["b1", "preview-arts"]);
  assert.equal(files["dashboards/mine.json"], dash);
  assert.deepEqual(Object.keys(files).sort(), ["backends.json", "dashboards/mine.json"]);
  const has = { "backends.json": JSON.stringify([arts], null, 4), "dashboards/mine.json": dash };
  assert.deepEqual(seedOf(has), has);
  // No backends file yet, or one that is not a list: add to nothing we cannot read.
  assert.equal(seedOf({ "dashboards/mine.json": dash })["backends.json"], undefined);
  const broken = { "backends.json": "{nope" };
  assert.deepEqual(seedOf(broken), broken);
  assert.deepEqual(seedOf(saved, {}), saved);
});
