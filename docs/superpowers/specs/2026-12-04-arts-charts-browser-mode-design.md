# Art's Charts 2.0.0 in BDOBB's browser mode — design (draft)

Date: 2026-12-04. Status: approved by the user 2026-12-05 ("Continue"). The live check uses the smoke test's synthetic local session (my call; a real Vercel run is separate evidence).

Builds on `2026-12-04-finos-valid-arts-charts-design.md` (the 2.0.0 package and
its FINOS-shaped contract). Repos, all local; nothing here is pushed:

- Host: `~/Developer/openbq-bdobb-main-arts-charts`, branch `claude/main-arts-charts-widget`.
- Chart server and widget: `~/Developer/arts-charts-optional-plugin`, branch
  `codex/optional-arts-charts-plugin`.
- Stack: `~/Developer/openbq-docker-main-arts-charts`, branch
  `claude/main-arts-charts-backend` (vendors the chart server under
  `v12/arts-charts/source`, builds its image, carries the gateway).

## Intent

The 2.0.0 work made one package that the desktop app and FINOS Workspace both
run. BDOBB's browser mode (`web/`) cannot run it: the plugin host is switched
off outside Tauri, there is no frame, no package store and no chart route. The
user wants the same package, unchanged, to draw a live chart in browser mode
through the same contract the desktop uses.

## Goals

- A signed-in browser-mode user gets an Art's Charts card that draws candles
  and studies and stays live, with no polling once the stream delivers.
- The package is the same ZIP the desktop installs. The browser verifies it
  against its manifest `checksum` exactly as the desktop does.
- Reads are `core:data:query` (`POST /series`), live data is `core:data:stream`
  (`/arts_chart_ws`). No BDOBB-only command or route is added to the contract.
- The gateway token and the stack's Basic pair never reach the page. Nothing
  credential-bearing reaches the frame, which has no network at all.

## Non-goals

- Installing, removing or choosing plugin versions in the browser. The Plugins
  settings section keeps its "desktop and iPad apps" notice there. (My call.)
- Any other plugin in browser mode. The mechanism is general where that is
  free, but only Art's Charts is delivered and tested.
- The chart server's other routes in browser mode: saved-chart lists, inbox,
  watches, snapshots, the SSE feed, the chart MCP server. The plugin reads all
  it needs through `POST /series`.
- Moving the host's own bundled day and live charts into the frame in browser
  mode. They keep mounting directly, as today.
- Pinning an expected package checksum in the web server's configuration. Add
  it if the operator ever serves a stack they do not control.
- Any push, release or deployment.

## Anti-goals

- Art's Charts (BUSL) code in the host repo or in the host's deployment bundle.
- A second manifest, build profile or dialect of the contract for the browser.
- The web server becoming a general proxy to the chart server.

## Constraints

- The web server answers under strict headers: `X-Frame-Options: DENY`,
  `frame-ancestors 'none'`, and a `frame-src` without `'self'`.
- Browser-mode storage is in memory (`src/browser-shim/fs.ts`); `/state` takes
  only named JSON files up to 256 KiB. The package is about 1 MB unpacked.
- On Vercel a function response is limited to about 4.5 MB and an open socket
  bills function time, so sockets open on the gateway with a ticket
  (`/socket-ticket`, `src/browser-shim/socket.ts`).
- The gateway admits `POST /series` behind its Bearer token and
  `/arts_chart_ws` on a preview ticket from `previewOrigin`
  (`funnel-gateway/charts-policy.mjs`, `server.mjs`). Read, not yet run.

## Approaches

1. **Operator places the package on the web server.** FINOS's own model. One
   repo, but the ZIP must be copied into every deployment and the operator must
   keep it matched to the chart server.
2. **The stack serves the package (picked by the user, 2026-12-04).** The chart
   server serves its own package; the gateway admits it; the web server relays
   it. The package always matches the server's contract and nothing BUSL
   enters the host's deployment. Costs work in three repos.
3. **Each user uploads the ZIP.** Same as desktop, but needs new browser
   storage, is per browser, and every user must hold the ZIP. Declined.

## Design

### 1. Chart server: serve the package

- One new route, `GET /plugin/arts-charts.zip`, answering the built package
  ZIP as `application/zip`. It sits behind the same Basic check as every other
  route.
- The file's location comes from `ARTS_CHARTS_PLUGIN_ZIP`. Unset or missing,
  the route answers 404 and browser mode simply has no plugin.
- A fixed path with no version in it: the manifest inside names the version.
  (My call.)

### 2. Stack: build it into the image, admit it at the gateway

- `v12/arts-charts/Dockerfile` builds the package (`build:plugin`, which is
  the Vite plugin build plus `plugin/package.py`) and copies the ZIP into the
  image, with `ARTS_CHARTS_PLUGIN_ZIP` set to it. The image already builds the
  client once for the snapshot page.
- `funnel-gateway/charts-policy.mjs` gains one row: `GET
  /plugin/arts-charts.zip`, no query, a new kind for a bounded binary body.
  The gateway relays it behind its token like the other chart routes, capped
  at 4 MiB. (My call: under Vercel's limit and 15 times today's size.)
- The chart server is re-vendored into the stack, with `vendor.py`'s path list
  grown to include `client/plugin` and `client/vite.plugin.config.ts`, which
  it omits today. (My call.)

### 3. Web server (`web/`)

All of this is on only when `PREVIEW_CHARTS` is set, a gateway is configured
and the vendored chart policy is present; otherwise every path below is a 404.

- `web/charts-policy.mjs` is vendored from the stack with a provenance record,
  the way `policy.mjs` is. `scripts/gateway-vendor.mjs` has no chart handling
  on this branch; it gains it (the old branch's record is the model).
- A browser-side prefix `/arts` maps to the chart server's root paths. Exactly
  four things are admitted, each checked against the vendored policy and
  forwarded with the gateway token:
  - `GET /arts/widgets.json` (the catalogue that declares the card),
  - `POST /arts/series` (our Origin required, JSON, 256 KiB request cap as
    FINOS sets for a query body, 8 MiB answer cap, the gateway's own figure;
    on Vercel an answer over about 4.5 MB fails at the platform regardless),
  - `GET /arts/plugin/arts-charts.zip` (4 MiB cap),
  - a ticket for `/arts/arts_chart_ws?<params>` from `/socket-ticket`.
- Statuses pass through the policy's `chartsStatus`; a gateway 401 becomes
  502; no upstream error body is relayed.
- The plugin frame: one fixed path serves the host's own shell page
  (`src-tauri/plugin-shell/shell.js` and its hash) with the same locked CSP
  the desktop's `bdobb-plugin:` scheme sends. The page wrapper and CSP string
  live only in `src-tauri/src/plugin_scheme.rs` today, so the web server
  carries a copy and a test fails when the two differ. That one response may be framed
  by this origin; every other response keeps today's headers. The app page's
  `frame-src` gains `'self'`.
- `bootstrap.mjs` tells the page that plugins are on and seeds a backend
  `preview-arts` at `<origin>/arts`, plus an Art's Charts tab in the default
  dashboard. For a user with saved state, the backend is added to their saved
  `backends.json` when absent; their dashboards are left alone and they add
  the card from the widget picker. (My call.)

### 4. Host app in browser mode

- The plugin host turns on when the bootstrap says so. Today one gate,
  `isPluginHostPlatform()`, covers running plugins and the install UI; it is
  split so the browser runs plugins without offering install or remove. The frame address is
  the web server's path instead of the Tauri scheme, with the same
  `sandbox="allow-scripts"`, so its origin is opaque and it has no storage.
- At startup the page fetches `/arts/plugin/arts-charts.zip`, unpacks and
  installs it into the in-memory store through the existing install path
  (manifest validation, per-file hashes, the FINOS checksum), then fills the
  plugin registry. This repeats on each page load. A failure costs the plugin,
  never startup.
- Reads, streams, commands and traits are unchanged. `core:data:query` posts
  to `/arts/series` with the session cookie. `core:data:stream` opens
  `wss://<origin>/arts/arts_chart_ws`, which the existing socket shim swaps
  for a ticketed gateway socket on every connect.
- `core:ui:open-link` already works through the browser shim.
  `core:download:save` does not: `saveBinaryFile` has no browser branch, so it
  gains one that mirrors `saveTextFile`'s (a blob download). (My call: the
  widget's exports are part of what "behaves as on desktop" means.)

### What is reused from the old relay (`private/claude/v12-arts-charts-main`)

The `/arts` prefix mapping, the vendored policy with its record, the shape of
`relayCharts`, the ticket branch, the `PREVIEW_CHARTS` switch, the 8 MiB JSON
cap (`db3bce98`), and `web/charts.test.mjs` as the test model. Not reused: the
PNG cap, the SSE and MCP relays, the wider route family, the
`kind: "arts-charts"` backend and the vendored client.

## Order of work

Chart server route, then stack (image, gateway row, re-vendor), then host
(vendored policy, web routes, frame, browser install, bootstrap), then the
live check. Each repo's change is committed only when the user asks.

## Acceptance

1. Tests: the chart server's route (present, absent, behind auth); the
   gateway row; `web/` tests for each admitted path, each refusal (signed out,
   foreign Origin, unlisted path or query key, over-size body), the ticket and
   the frame's headers; the host's browser install from ZIP bytes including a
   checksum mismatch.
2. Live, local: the stack's `charts-v12` profile and browser mode on a plain
   Node host (`web/local.mjs`). An Art's Charts card draws candles and
   studies, the stream reports live, no candle or study polls follow, and a
   reload brings the card back. A second card with different params works.
3. In that run the browser's network log shows no gateway token and no Basic
   pair, and the frame makes no request of its own.
4. A real Vercel-to-Funnel run is separate evidence and is not claimed here.

## Left to the builder

- Whether the image builds the ZIP in the Node stage or packages it in the
  Python stage (`package.py` is Python; the Node base image has none).
- The frame's path, how the web build picks up `shell.js` and its hash, and
  whether the frame page needs the session or is served like branding (it
  holds no secret).
- The name of the bootstrap flag and the shape of the install-from-bytes
  function.
- The gateway's handling of the new binary kind.

## Risks

- **A sandboxed frame's document request may not carry the session cookie**
  in every browser. If so the frame page is served without a session; it is
  static and secret-free. Settled by the browser smoke test.
- **The gateway's preview path for `/arts_chart_ws` has only been read.** If
  it refuses, the fix is in the stack and is part of this work.
- **The host runs code its backend delivers.** In browser mode that backend
  is the operator's own stack behind the operator's gateway, and the checksum
  proves the files are consistent, not who made them. Accepted; see the
  pinning non-goal.
- **Reinstalling on every load** costs one 266 KB fetch and a hash pass.
  Acceptable now; cache it if it shows.
