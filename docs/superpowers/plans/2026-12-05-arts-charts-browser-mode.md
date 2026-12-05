# Art's Charts 2.0.0 in BDOBB's browser mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a signed-in browser-mode (`web/`) user run the same unchanged Art's Charts 2.0.0 package the desktop installs — drawing live candles and studies through the same FINOS contract — by having the stack serve the package, the gateway admit it, the web server relay it, and the host plugin host turn on in the browser.

**Architecture:** The chart server grows one route that serves its own built package ZIP. The stack builds that ZIP into the image and the gateway admits it behind its token. The web server vendors the stack's chart policy and relays exactly four things under an `/arts` prefix (`widgets.json`, `POST /series`, the package ZIP, a socket ticket), serves the host's own plugin shell page on one framable path, and seeds a `preview-arts` backend. The host's single plugin-host gate is split so the browser runs plugins (fetch ZIP → verify checksum → install into the in-memory store → fill the registry) without offering install/remove; reads, streams, commands and traits are unchanged from the FINOS-valid work, which is already landed on these branches.

**Tech Stack:** FastAPI/Python chart server; Node (ESM) funnel gateway + Node (ESM) `web/` preview server (tested with `node --test`); React/TS Tauri host (plugin host in `src/lib/plugins`, browser shims in `src/browser-shim`); Rust (`src-tauri`, read-only here for the shell page/CSP source of truth); Playwright for the browser smoke.

**Spec:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts/docs/superpowers/specs/2026-12-04-arts-charts-browser-mode-design.md` (builds on `2026-12-04-finos-valid-arts-charts-design.md`, whose work is already present on all three branches).

**Repos (every file path below is prefixed with one of these):**
- **HOST** = `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts` — branch `claude/main-arts-charts-widget` (AGPL Tauri app; web preview in `web/`, plugin host in `src/lib/plugins`, browser shims in `src/browser-shim`). No `.codegraph/` in this worktree — use Read/Grep.
- **WIDGET** = `/Users/artcashin/Developer/arts-charts-optional-plugin` — branch `codex/optional-arts-charts-plugin` (BUSL-1.1; chart server in `server/`, package build in `client/`).
- **STACK** = `/Users/artcashin/Developer/openbq-docker-main-arts-charts` — branch `claude/main-arts-charts-backend` (gateway `funnel-gateway/`; vendors the chart server at `v12/arts-charts/source`; image at `v12/arts-charts/`).

## Global Constraints

Every task's requirements implicitly include this section. Values are verbatim rules.

- **Commit only when the user asks.** Each task's last step is "Stop for the user's word before committing" with the proposed message shown — never a bare `git commit`. **Never push. Never `--no-verify`. Never bare `git stash`** (a shared stack across worktrees; use a WIP commit).
- **Commit trailer:** the attribution line your own session's instructions give; do not copy one from this plan.
- **No Art's Charts (BUSL) code in the AGPL HOST repo or in the host's deployment bundle.** The package ZIP is fetched at runtime from the stack; it is never checked into HOST and never built into `web/`'s static bundle.
- **No credential reaches the page beyond the session cookie, and none reaches the plugin frame.** The gateway token and the stack's Basic pair stay server-side (in the stack and in `web/server.mjs`). The frame is `sandbox="allow-scripts"` (opaque origin, no storage, no network).
- **Minimum code; no speculative options.** Only Art's Charts is delivered and tested, through the four admitted paths. No PNG/SSE/MCP/inbox/watches relay, no package store, no install/remove UI in the browser, no checksum pin in the web config.
- **Build output** stays inside the checkout (`src-tauri/target`, `client/dist`, `v12/arts-charts/source`) or under `~/Developer/_builds/<name>`; never `/private/tmp` or `$TMPDIR`; delete your own build folders when done.
- **STACK `security/reviewed-fixtures.json`** is an allowlist: if a task's edit to a test fixture or a newly vendored file requires a row there, **stop and ask the user** for the row before committing.
- **Task order (spec):** chart server → stack → host → live check. **Re-vendoring the chart server into the stack (Task 3) waits on the WIDGET commit (Task 1); vendoring the chart policy into the host (Task 4) waits on the STACK gateway commit (Task 2).**
- **The live check** uses `web/browser-smoke.mjs`'s loopback HTTPS server and synthetic session against the local stack's `charts-v12` profile, with the stack gateway's `previewOrigin` pointed at the smoke server's loopback origin for the run. **A real Vercel-to-Funnel run is separate evidence and is not claimed.**
- FINOS/contract values carried from the FINOS-valid work (already landed), used verbatim where a task pins a wire shape:
  - `core:data:query`: body merged into the widget's `POST /series`; at most **256 KiB**; JSON answer only; per-card **2/s burst 10** (host `src/lib/plugins/commands.ts`, `limits.ts`).
  - `core:data:stream`: one socket per card from `data.streamEndpoint` (`/arts_chart_ws`); credentials added host-side via the ticket path; receive-only (`src/lib/plugins/dataStream.ts`, `PluginRenderer.tsx`).
  - `checksum`: FINOS `sha256-` + base64url rule, validated by `finosChecksum` in `src/lib/plugins/packages.ts` (already present); install rejects a mismatch.

## Review Focus

Five inputs the spec implies but that no happy-path test exercises, most likely to bite first. Each has its pinning test added to the owning task.

- **A signed-out request, or a same-origin request with a foreign `Origin`, to `/arts/*`** — refused (401 / 403), never forwarded to the gateway and never carrying the token. (Task 4, web.)
- **A `POST /arts/series` body over 256 KiB, an unlisted `/arts` path, or an unknown query key** — refused at the door by the vendored policy; never forwarded. (Task 4, web.)
- **The downloaded ZIP's files do not match its manifest `checksum`** — the host rejects it at install (`BundleIntegrityError`/`assertChecksum`); the plugin is absent and page startup still completes. (Task 6, host app.)
- **The plugin shell response is framable by this origin (no `X-Frame-Options: DENY`) while every other response keeps `DENY`, and the shell serves with no session cookie** — a sandboxed frame's document request may omit the cookie; the shell holds no secret. (Task 5, web.)
- **The ZIP answer exceeds the gateway's 4 MiB cap** — the gateway answers 502, never a truncated ZIP. (Task 2, gateway.)

---

### Task 1: Chart server serves its own package ZIP

**Files:**
- WIDGET — Create: `server/arts_charts/plugin_zip.py` (a `plugin_zip_router() -> APIRouter`), Modify: `server/arts_charts/app.py` (mount it; document `ARTS_CHARTS_PLUGIN_ZIP` in the settings docstring ~lines 5–49); Test: `server/tests/test_plugin_zip.py`.

**Interfaces:**
- Produces: `GET /plugin/arts-charts.zip` → `200 application/zip` with the file named by env `ARTS_CHARTS_PLUGIN_ZIP`; `404` when the var is unset or the file is missing. Sits behind the existing `BasicAuthMiddleware` (appended in `app.py:157`, so it covers this route like every other). A **fixed path** — the manifest inside names the version (Ruling A).

- [ ] **Step 1: Write failing tests** in `server/tests/test_plugin_zip.py`: `test_serves_zip_when_env_set` (env `ARTS_CHARTS_PLUGIN_ZIP` → a temp file of known bytes; `GET /plugin/arts-charts.zip` with the test Basic pair → `200`, `content-type: application/zip`, body equals the bytes); `test_404_when_env_unset`; `test_404_when_file_missing` (env set to a path that does not exist → `404`); `test_requires_basic_auth` (no Authorization → `401`, mirroring an existing auth test in `server/tests`).
- [ ] **Step 2: Run, verify they fail.** Run (from `WIDGET/server`): `python -m pytest tests/test_plugin_zip.py -q`. Expected: FAIL (module/route missing).
- [ ] **Step 3: Implement** `plugin_zip.py`: read `os.environ.get("ARTS_CHARTS_PLUGIN_ZIP")`; if falsy or `not Path(p).is_file()` raise `HTTPException(404)`; else return `FileResponse(p, media_type="application/zip")`. Mount with `app.include_router(plugin_zip_router())` in `create_app` (beside the other `include_router` calls, before the `BasicAuthMiddleware` append). Add one line to the settings docstring naming `ARTS_CHARTS_PLUGIN_ZIP`.
- [ ] **Step 4: Run, verify pass.** `python -m pytest tests/ -q` (whole suite stays green).
- [ ] **Step 5: Stop for the user's word before committing.** Proposed message: `feat(server): serve the plugin package at /plugin/arts-charts.zip` (+ trailer).

---

### Task 2: Gateway admits the package ZIP (binary kind, 4 MiB cap)

**Files:**
- STACK — Modify: `funnel-gateway/charts-policy.mjs` (one `ROUTES` row + a `zip` kind), `funnel-gateway/server.mjs` (`handleCharts` gains a `zip` branch with a `CHARTS_ZIP_MAX`); Test: `funnel-gateway/charts.test.mjs` (route admission) and `funnel-gateway/chart-transport.test.mjs` or `charts.test.mjs` (the relay cap — match where the existing PNG transport test lives).

**Interfaces:**
- Produces: `chartsRoute(url, "GET")` admits `/plugin/arts-charts.zip` (no query) with `kind: "zip"`. `handleCharts` relays a `zip`-kind route behind `config.apiAuthorization`, `Accept: application/zip`, capping the body at `CHARTS_ZIP_MAX = 4 * 1024 * 1024`; a `200` with `answer.type === "application/zip"` is returned as bytes with `Content-Type: application/zip`; anything else (including an over-cap body or a non-zip type) is `502`, as the existing non-JSON path already yields. (Ruling B: 4 MiB — under Vercel's ~4.5 MB and ~15× today's ~266 KB package.)

- [ ] **Step 1: Write failing tests** in `funnel-gateway/charts.test.mjs`: add `/plugin/arts-charts.zip` to the "every listed route is admitted" assertion (`chartsRoute(u("/plugin/arts-charts.zip"), "GET")` has `kind: "zip"`, `body: false`); `GET /plugin/arts-charts.zip?x=1` is refused (no query keys). In the transport test: a `200 application/zip` upstream body under 4 MiB relays through as `application/zip`; **a body over `CHARTS_ZIP_MAX` yields `502`, never a truncated ZIP** (Review Focus).
- [ ] **Step 2: Run, verify fail.** Run (from `STACK/funnel-gateway`): `node --test charts.test.mjs chart-transport.test.mjs`.
- [ ] **Step 3: Implement** — add `["GET", /^\/plugin\/arts-charts\.zip$/, [], "zip"]` to `ROUTES` in `charts-policy.mjs`; in `server.mjs` add `const CHARTS_ZIP_MAX = 4 * 1024 * 1024;` beside the other caps and a `handleCharts` branch: when `route.kind === "zip"`, set `Accept: application/zip`, call `sendCharts(... CHARTS_ZIP_MAX)`, and on `status === 200 && answer.type === "application/zip"` write the bytes with `Content-Type: application/zip` (model on the existing `png` branch ~line 952); otherwise fall through to the existing `502`.
- [ ] **Step 4: Run, verify pass.** `node --test funnel-gateway/*.test.mjs`. If editing `charts.test.mjs`/`chart-transport.test.mjs` trips `security/reviewed-fixtures.json`, **stop and ask the user** for the row (Global Constraints).
- [ ] **Step 5: Stop for the user's word before committing.** Proposed message: `feat(gateway): admit GET /plugin/arts-charts.zip (zip kind, 4 MiB cap)` (+ trailer).

---

### Task 3: Stack image builds the ZIP; re-vendor the chart server

**Files:**
- STACK — Modify: `v12/arts-charts/vendor.py` (grow `PATHS`), `v12/arts-charts/Dockerfile` (build the package, copy the ZIP, set `ARTS_CHARTS_PLUGIN_ZIP`); Run: `v12/arts-charts/vendor.py`; Modify (generated): `v12/arts-charts/source/**`, `v12/arts-charts.lock.json`; Verify: the stack's chart verification (`v12/verify/…`) / compose build.

**Interfaces:**
- Consumes: the WIDGET chart server **at the commit Task 1 produced** (Task 1 must be committed in WIDGET first — Global Constraints).
- Produces: an image whose `ARTS_CHARTS_PLUGIN_ZIP` points at the built `arts-charts-2.0.0.zip` (the output of `client/plugin/package.py`, named `{id}-{version}.zip`), so Task 1's route serves it.

- [ ] **Step 1: Grow `PATHS`** in `vendor.py` to include `'client/plugin'` and `'client/vite.plugin.config.ts'` (today it carries `client/render`, `client/src`, `client/vite.render.config.ts` etc. but omits the plugin build — verified at `vendor.py:24–27`). Keep the existing exclusions (tests, `*.test.ts(x)`).
- [ ] **Step 2: Re-vendor** at the new WIDGET commit (from `STACK`): `uv run --no-project --python 3.12 python v12/arts-charts/vendor.py --repo /Users/artcashin/Developer/arts-charts-optional-plugin --commit <task-1-sha>` (match the flags the sibling `chore(stack): re-vendor` commits used). Confirm `v12/arts-charts.lock.json` names the new commit and that `source/client/plugin/` and `source/client/vite.plugin.config.ts` are present.
- [ ] **Step 3: Extend the Dockerfile** — in the existing `node:24` render stage (which already runs `pnpm install` and a vite build), also run `pnpm exec vite build -c vite.plugin.config.ts` to produce `client/dist/plugin`. Run `python3 plugin/package.py` to produce `client/dist/arts-charts-2.0.0.zip` (Ruling C: the final image is `python:3.12`, so run `package.py` there against the staged build output, or run it in a stage that has both Node output and python3 — builder's choice; `package.py` needs only python3 + stdlib). `COPY` the ZIP into the image and add `ENV ARTS_CHARTS_PLUGIN_ZIP=/srv/…/arts-charts-2.0.0.zip`.
- [ ] **Step 4: Verify** the image builds and the vendored tree passes the repo's documented chart verification (`v12/verify/…` or the compose build). Build output stays under the checkout / `~/Developer/_builds/` (Global Constraints).
- [ ] **Step 5: Stop for the user's word before committing.** If any newly vendored file must enter `security/reviewed-fixtures.json`, **stop and ask the user** first. Proposed message: `chore(stack): build plugin ZIP into the arts-charts image; re-vendor at <sha>` (+ trailer).

---

### Task 4: Web server — vendored chart policy + the `/arts` relay (data plane)

All of this is inert unless `PREVIEW_CHARTS` is set, a gateway is configured, **and** the vendored chart policy is present; otherwise every `/arts` path is a 404.

**Files:**
- HOST — Create: `web/charts-policy.mjs` + `web/charts-policy.vendored.json` (vendored from STACK with a provenance header, the way `web/policy.mjs` / `web/policy.vendored.json` are), Modify: `scripts/gateway-vendor.mjs` (add chart-policy vendoring), `web/config.mjs` (a `charts` flag), `web/server.mjs` (import the vendored policy; a `relayCharts`; the `/arts/` socket-ticket branch); Test: Create `web/charts.test.mjs` (the old branch's `web/charts.test.mjs` is the model — read with `git show private/claude/v12-arts-charts-main:web/charts.test.mjs`).

**Interfaces:**
- Consumes: STACK `funnel-gateway/charts-policy.mjs` **at the commit Task 2 produced** (Global Constraints).
- Produces (config): `cfg.charts` — true only when `PREVIEW_CHARTS === "true"`, `cfg.backend` is set, and the vendored policy admits a known chart route (gate on `chartsRoute(new URL("/widgets.json", cfg.origin), "GET") !== null`, the card's catalogue). Validation mirrors the existing `PREVIEW_RITA`/`PREVIEW_MCP` flags (`config.mjs:71–77`): a value other than `true`/`false` throws; `PREVIEW_CHARTS` requires a backend.
- Produces (server): under the `/arts` prefix, exactly four admissions, each validated against the vendored `chartsRoute`/`chartsSocketTarget` and forwarded with the gateway token (`gatewayHeaders(cfg)`), the inner path being `/arts/<p>` → `<gateway>/<p>`:
  - `GET /arts/widgets.json`, `POST /arts/series` (JSON answer cap 8 MiB — the FINOS-valid figure, donor `db3bce98`; request cap 256 KiB), `GET /arts/plugin/arts-charts.zip` (4 MiB cap). Statuses pass through `chartsStatus`; a gateway `401` becomes `502`; no upstream error body is relayed.
  - `/socket-ticket?for=/arts/arts_chart_ws?<params>` → `chartsSocketTarget(asked.slice("/arts".length), cfg.origin)` (the existing `/socket-ticket` branch at `server.mjs:434` gains an `/arts/` case, as the old relay had at its `server.mjs:490`). The browser's own socket shim (`src/browser-shim/socket.ts`) already turns a same-origin `wss://…/arts/arts_chart_ws` into this ticket fetch — **no shim change**.

- [ ] **Step 1: Vendor the policy.** Extend `scripts/gateway-vendor.mjs` to also copy `funnel-gateway/charts-policy.mjs` into `web/charts-policy.mjs` under a `// vendored from openbq-docker <tag> … sha256:<hex>` header and write `web/charts-policy.vendored.json` (`{ tag/commit, repository, path, sha256 }`) — model on how it already vendors `policy.mjs` (`gateway-vendor.mjs:37–43`) and on the old `scripts/gateway-vendor-charts.mjs` (`git show private/claude/v12-arts-charts-main:scripts/gateway-vendor-charts.mjs`). Run it against the STACK commit from Task 2 to produce both files.
- [ ] **Step 2: Write failing tests** in `web/charts.test.mjs` (model: the old `web/charts.test.mjs`; fixture style: `web/chart-ticket.test.mjs`): with `PREVIEW_CHARTS` + backend + vendored policy —
  - `GET /arts/widgets.json` signed-in → forwarded (fake gateway asserts the token header), `200`.
  - `POST /arts/series` signed-in, JSON body → forwarded; **a body over 256 KiB → refused (413), not forwarded** (Review Focus); **a foreign `Origin` on the POST → 403, not forwarded** (Review Focus).
  - `GET /arts/plugin/arts-charts.zip` signed-in → forwarded, bytes relayed.
  - **A signed-out request to any `/arts/*` → not forwarded** (401 / sign-in), token never sent (Review Focus).
  - **An unlisted `/arts/foo` path, and `GET /arts/series?bogus=1` → refused by the vendored policy** (404), not forwarded (Review Focus).
  - A gateway `401` for `/arts/series` surfaces as `502` with no upstream body.
  - `/socket-ticket?for=/arts/arts_chart_ws?symbol=AAPL&interval=1d` → a ticketed `wss://<gateway>/arts_chart_ws?…&ticket=…`; `/socket-ticket?for=/arts/other` → 404.
- [ ] **Step 3: Run, verify fail.** Run (from `HOST`): `node --test web/charts.test.mjs`. Expected: FAIL (relay + config absent).
- [ ] **Step 4: Implement** — `config.mjs`: add the `charts` flag (above). `server.mjs`: import `{ chartsRoute, chartsSocketTarget, chartsStatus }` from `./charts-policy.mjs`; add `relayCharts(req, res, url, cfg)` gated on `cfg.charts`, admitting only the four paths above (reuse `fetchUpstream`/`gatewayHeaders`/`boundedBody`/`reply`, the caps above, and `chartsStatus` with `401 → 502`); route `/arts` / `/arts/…` to it; extend the `/socket-ticket` branch (`server.mjs:434`) with the `/arts/` case. Keep today's headers on every non-`/arts` response.
- [ ] **Step 5: Run, verify pass.** `node --test web/charts.test.mjs` then `pnpm test:web`. Then **stop for the user's word before committing.** Proposed message: `feat(web): relay /arts (widgets.json, series, package, socket) behind PREVIEW_CHARTS` (+ trailer).

---

### Task 5: Web server — the plugin frame shell + bootstrap seeding

**Files:**
- HOST — Modify: `web/server.mjs` (serve the shell page on one path; add `frame-src 'self'` to the app CSP), `web/bootstrap.mjs` (a `charts` flag → `preview-arts` backend + an Art's Charts tab; the plugins-on + frame-src signals; the saved-state backend merge), `web/config.mjs` (no change beyond Task 4); Test: `web/charts.test.mjs` (frame headers) and `web/bootstrap`'s existing test surface (bootstrap seeding); a shell-consistency test (Create `web/plugin-shell-copy.test.mjs` or extend `scripts/plugin-shell.test.mjs`).

**Interfaces:**
- Produces (server): one fixed path (builder's choice, e.g. `GET /plugin-shell`) serves the host's own shell page — the `shell_page()` wrapper built from `src-tauri/plugin-shell/shell.js` + `shell.hash`, under the **same locked frame CSP** `frame_csp(HASH)` the desktop's `bdobb-plugin:` scheme sends (`src-tauri/src/plugin_scheme.rs:10–15`). **That one response carries no `X-Frame-Options: DENY`** (it is framed by this origin) and needs **no session** (static, secret-free — Ruling D); every other response keeps today's `DENY`. The app page's main CSP `frame-src` (`server.mjs:44`) gains `'self'`.
- Produces (bootstrap): with `charts` on, `window.__bdobbPlugins=true` and `window.__bdobbPluginFrame=<origin>/plugin-shell` (names read by the host — Task 6); a `preview-arts` backend `{ id:"preview-arts", baseUrl: config.origin + "/arts", authLocation:"header", validateWidgets:false }` in the seed `backends.json`; and an Art's Charts tab in `dashboards/preview.json` with one `arts_chart` card. For a **saved-state** user, `preview-arts` is added to their saved `backends.json` only when absent (a new merge, modelled on `withServices`); **their dashboards are left alone** — they add the card from the widget picker (spec §3; Ruling E).

- [ ] **Step 1: Write failing tests.** In `web/charts.test.mjs`: `GET /plugin-shell` (signed-in) → `200 text/html`, body contains the shell page, `Content-Security-Policy` equals `frame_csp(<hash>)`, and **no `X-Frame-Options` header** (Review Focus); the same request **with no session cookie still → `200`** (Review Focus); the app page (`/` / `/preview-bootstrap.js` host page) CSP `frame-src` contains `'self'` and every non-shell response still sends `X-Frame-Options: DENY`. Bootstrap test (beside the existing bootstrap assertions): with `charts` on, the emitted script sets `__bdobbPlugins`/`__bdobbPluginFrame`, seeds `preview-arts` and an `arts_chart` card; a saved-state user with no `preview-arts` gains it in `backends.json` and keeps their dashboards; a saved-state user who already has `preview-arts` is returned byte-for-byte. Shell-consistency test: the CSP string and shell-page wrapper the web server serves match the Rust source in `src-tauri/src/plugin_scheme.rs` (read the Rust `frame_csp`/`shell_page` text and assert equality), and fail if they diverge.
- [ ] **Step 2: Run, verify fail.** Run (from `HOST`): `node --test web/charts.test.mjs` and the bootstrap test and the shell-consistency test.
- [ ] **Step 3: Implement** — `server.mjs`: add the `/plugin-shell` route (read `shell.js` + `shell.hash` from `src-tauri/plugin-shell/`, build the wrapper + CSP as the Rust does — keep the wrapper/CSP string in one place the consistency test reads), suppressing `X-Frame-Options` for only that response; confirm `shell.js` and `shell.hash` are in what the Vercel function ships (as `../src/lib/stateWriteProtocol.mjs` already is), or copy them in the web build; add `'self'` to the `frame-src` in the `CSP` constant (`server.mjs:44`). `bootstrap.mjs`: thread a `{ charts }` option through `bootstrap(config, saved, { grid, charts })`; emit the two `window.__bdobb*` signals; add the `preview-arts` backend and the Art's Charts tab to the seed; add the saved-state `backends.json` merge (add `preview-arts` iff absent, else return the user's bytes unchanged). `server.mjs`'s bootstrap call passes `charts: cfg.charts` (the old relay set it from `chartsRoute(...)`).
- [ ] **Step 4: Run, verify pass.** `node --test web/charts.test.mjs` + bootstrap + shell-consistency, then `pnpm test:web`. Then **stop for the user's word before committing.** Proposed message: `feat(web): serve the plugin shell frame and seed preview-arts under PREVIEW_CHARTS` (+ trailer).

---

### Task 6: Host app — run plugins in the browser

**Files:**
- HOST — Modify: `src/lib/plugins/platform.ts` (split the one gate), `src/components/renderers/PluginRenderer.tsx:43` (use the "runs plugins" gate), `src/components/dialogs/settings/PluginsSection.tsx:18` (keep install-UI gate), `src/App.tsx:522–526` (browser startup: fetch → install → refresh), `src/lib/plugins/frame.ts` (`pluginFrameSrc` browser branch), `src/lib/plugins/packages.ts` (an install-from-bytes entry), `src/lib/saveTextFile.ts:74` (`saveBinaryFile` browser branch); Test: `src/lib/plugins/platform.test.ts` (or nearest), `src/lib/plugins/packages.test.ts`, `src/lib/saveTextFile.test.ts` (or nearest), and a browser-install test.

**Interfaces:**
- Consumes: the web server's `__bdobbPlugins` / `__bdobbPluginFrame` signals (Task 5); `/arts/plugin/arts-charts.zip` (Task 4); the existing `unpackPlugin`, `installTree`, `assertChecksum`/`finosChecksum`, `refreshInstalledPlugins`, `loadBundle` in `packages.ts`/`registry.ts` (all present).
- Produces: `platform.ts` splits `isPluginHostPlatform()` into **two** predicates — one that is true when the host should **run** plugins (Tauri **or** `window.__bdobbPlugins === true`), used at `PluginRenderer.tsx:43` and for the `App.tsx` registry fill; one that is true only for the **install UI** (Tauri, non-Android), used at `PluginsSection.tsx:18`. `pluginFrameSrc()` returns `window.__bdobbPluginFrame` in the browser, else today's Tauri scheme. A new `installPackageFromZipBytes(bytes: Uint8Array, source: string): Promise<InstalledPlugin>` (the size check + `installTree(unpackPlugin(bytes), source)` — the same body as `installPackageFromZip` minus the file read). `saveBinaryFile` gains the `import.meta.env.MODE === "browser"` anchor-download branch that `saveTextFile` already has (`saveTextFile.ts:60–69`), with the bytes' MIME.

- [ ] **Step 1: Write failing tests.** `platform.test.ts`: the "runs plugins" predicate is true under a stubbed `window.__bdobbPlugins`, false without it off-Tauri; the "install UI" predicate stays Tauri-only. `packages.test.ts`: `installPackageFromZipBytes` installs a valid synthetic ZIP and **rejects a ZIP whose files do not match its manifest `checksum`** (Review Focus — reuse the existing checksum-mismatch fixture/helper from the FINOS-valid `packages.test.ts`). A startup test: given a fake `fetch` for `/arts/plugin/arts-charts.zip`, the browser path installs and calls `refreshInstalledPlugins`; **a fetch or install failure is caught and does not throw out of startup** (plugin absent, page lives). `saveTextFile.test.ts`: in `MODE==="browser"`, `saveBinaryFile` triggers the anchor download.
- [ ] **Step 2: Run, verify fail.** Run (from `HOST`): `pnpm test:run src/lib/plugins/platform.test.ts src/lib/plugins/packages.test.ts src/lib/saveTextFile.test.ts`.
- [ ] **Step 3: Implement** — split `platform.ts`; point `PluginRenderer.tsx:43` and the `App.tsx` effect at the "runs plugins" predicate, `PluginsSection.tsx:18` at the "install UI" one; in `App.tsx` (the effect at `:522–526`) add a browser branch: fetch `${__bdobbPluginFrame ? origin : ""}/arts/plugin/arts-charts.zip` (same-origin `/arts/plugin/arts-charts.zip`), `installPackageFromZipBytes(new Uint8Array(await res.arrayBuffer()), "arts-charts.zip")`, then `refreshInstalledPlugins()`, all in a `try/catch` that logs and continues; add `installPackageFromZipBytes` to `packages.ts`; add the browser branch to `pluginFrameSrc` and to `saveBinaryFile`.
- [ ] **Step 4: Run, verify pass.** `pnpm typecheck && pnpm test:run`. Then **stop for the user's word before committing.** Proposed message: `feat(host): run the Art's Charts plugin in browser mode` (+ trailer).

---

### Task 7: Verification — browser-mode live check against the local stack

**Files:** none (verification only). Findings recorded beside `HOST/docs/superpowers/evidence/` (match the neighbouring evidence files).

- [ ] **Step 1: Stand up** the STACK `charts-v12` profile locally (so `/plugin/arts-charts.zip`, `POST /series` and `/arts_chart_ws` answer through the gateway, with live-grid reachable). Set the gateway's `previewOrigin` to the smoke server's loopback origin for the run. Run `web/browser-smoke.mjs` (its loopback HTTPS server + synthetic session) with `PREVIEW_CHARTS`, `BACKEND_GATEWAY_ORIGIN` pointing at the local stack gateway, and the vendored chart policy present — extend the smoke driver to open the preview, confirm the Art's Charts card mounts, and watch the network.
- [ ] **Step 2: Assert the pass criteria** (spec Acceptance 2–3):
  - An Art's Charts card draws candles and studies and the stream reports `live`.
  - **No candle (`/arts/series`) or study polls follow once the stream delivers.**
  - A reload brings the card back (re-fetch → re-install → re-register).
  - A second card with different params works.
  - The browser network log shows **no gateway token and no Basic pair**, and the frame makes **no request of its own**.
- [ ] **Step 3: Record** the run (per-criterion pass/fail) in a new evidence file; tear the stack down. **A Vercel-to-Funnel run is explicitly not claimed** (Global Constraints). Then **stop for the user's word before committing** the evidence. Proposed message: `docs(evidence): Art's Charts browser-mode live check` (+ trailer).

---

## Rulings

Each: ruling — why — cost if wrong.

- **A. The ZIP route path is fixed (`/plugin/arts-charts.zip`), no version in it.** The manifest inside names the version; the gateway/web policy match a literal path. — If the user wants versioned URLs, the policy regex and the Dockerfile env change together.
- **B. The gateway and web caps for the ZIP are 4 MiB.** Under Vercel's ~4.5 MB function-response limit and ~15× today's ~266 KB package (spec §2). — Too low rejects a grown package; too high risks the platform limit.
- **C. `package.py` runs where python3 + the staged build output both exist.** `package.py` is python3/stdlib only; the render stage is Node, the final stage is `python:3.12` (verified in the Dockerfile). Builder picks the stage (spec "Left to the builder"). — A wrong stage fails the build, caught in Task 3 Step 4.
- **D. The shell frame is served like branding: no session required, no `X-Frame-Options`.** A sandboxed frame's document request may omit the cookie (spec Risk 1), and the page holds no secret. — If a browser is found to require the cookie, the frame still works because the page is static; the smoke test settles it.
- **E. Saved-state users get the `preview-arts` backend but not a seeded card.** Spec §3: dashboards are left alone; they add the card from the picker. — If wrong, a user's saved dashboards would gain an unasked-for tab.
- **F. The browser socket shim is unchanged.** `src/browser-shim/socket.ts` already tickets any same-origin socket via `/socket-ticket`; `/arts/arts_chart_ws` flows through it once the web `/socket-ticket` branch (Task 4) admits it. — A shim change would be dead code.

## Notes carried from the spec's "Left to the builder"

- Dockerfile stage for the ZIP build — Ruling C.
- The frame path (`/plugin-shell` used above), how the web build reads `shell.js` + `shell.hash` (read from `src-tauri/plugin-shell/`), and whether the frame needs a session (Ruling D: no).
- The bootstrap flag names (`__bdobbPlugins`, `__bdobbPluginFrame` used above) and the install-from-bytes signature (`installPackageFromZipBytes` used above).
- The gateway's handling of the binary kind — Task 2 (`zip` kind, model on the `png` branch).
```
