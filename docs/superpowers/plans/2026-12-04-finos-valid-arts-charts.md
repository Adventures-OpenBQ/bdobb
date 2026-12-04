# One FINOS-valid Art's Charts package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reshape Art's Charts into one 2.0.0 package that FINOS Workspace's `plugin_check` accepts and that draws live on both FINOS and BDOBB, by moving reads onto `core:data:query`, live data onto `core:data:stream`, dropping chat snapshots, carrying bound params in `capabilities`, and adding `publisher`/`checksum` + a CI gate.

**Architecture:** The chart server grows a FINOS-shaped front (one POST endpoint over the existing read handlers; one combined receive-only WebSocket per card that holds the upstream chart-stream and study-series conversations itself). BDOBB's host replaces its `core:backend:call` and `core:backend:stream` relay with FINOS's `core:data:query` and `core:data:stream`, implemented to FINOS's limits. The single widget uses those two commands and reads bound params out of `capabilities`. Each part lands host + widget + server together; the CI checker gate is last.

**Tech Stack:** Rust/TypeScript/React Tauri host (TS plugin host under `src/lib/plugins`), React/TS widget (vite), FastAPI/Python chart server, Node (ESM) funnel gateway, GitHub Actions (new, in the widget repo), FINOS `scripts.plugin_check` (pydantic/defusedxml/jsonschema/httpx).

**Spec:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts/docs/superpowers/specs/2026-12-04-finos-valid-arts-charts-design.md`

**Repos (every file path below is prefixed with one of these):**
- **HOST** = `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts` — branch `claude/main-arts-charts-widget` (AGPL Tauri app; plugin host in `src/lib/plugins`).
- **WIDGET** = `/Users/artcashin/Developer/arts-charts-optional-plugin` — branch `codex/optional-arts-charts-plugin` (BUSL-1.1; widget in `client/`, chart server in `server/`).
- **STACK** = `/Users/artcashin/Developer/openbq-docker-main-arts-charts` — branch `claude/main-arts-charts-backend` (gateway `funnel-gateway/`; vendors the chart server at `v12/arts-charts/source`).
- **FINOS** = `/Users/artcashin/Developer/_builds/finos-workspace-ref` — read-only, pinned at `688a52d` (authoritative contract; never edited).

## Global Constraints

Every task's requirements implicitly include this section. Values are verbatim rules.

- **Nothing is pushed on any branch; commits are local only.** Never use `--no-verify`; a secret gate runs on commit.
- `security/reviewed-fixtures.json` (the STACK repo's allowlist) **may only be edited with the user's explicit yes each time**: a task that needs a new row must stop and ask.
- **Never bare `git stash`.** Do not touch `~/Developer/openbq-kdb`.
- Build output stays in-checkout or under `~/Developer/_builds/<name>`, never `/private/tmp` or `$TMPDIR`; delete your own build folders when done.
- Commit trailer, on every commit: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- **No Art's Charts code in the AGPL HOST; no credential reaches the plugin frame.**
- **Minimum code:** no compatibility with 1.0.0–1.2.1 packages; removed commands/traits/widgets are **deleted, not deprecated**.
- Package version is **2.0.0**.
- FINOS values, copied from `688a52d` and to be used verbatim where a task pins a wire shape:
  - Permissions are a closed set; there is **no** `core:backend:stream`; `core:backend:call` is valid **only with `server.routes`** (`FINOS/backend-api/backend/api/widget_plugins/manifest.py:32`, `:603`).
  - Trait bindings are a closed set (`data, params, definition, config, adminSettings, state, theme, capabilities, meta, param:<name>, config:<key>, adminSettings:<key>`); there is **no** `boundParams` (`manifest.py:148`, `:150`).
  - `core:data:query`: body merged into the widget's own endpoint request, which **must be POST**; at most **256 KiB**; a body key that names a widget param is refused; answers JSON only; **2 calls/second, burst 10** per widget (`FINOS/frontend/src/plugins/authority.ts:312`, spec §1).
  - `core:data:stream`: one WebSocket per card from `data.streamEndpoint`; receive-only; module gets `msg:custom` events `{kind:"workspace-event", name:"stream", messages:[...]}` and `{kind:"workspace-event", name:"stream-status", state, retryIn}` with `state` ∈ `connecting|live|retrying|closed`; JSON text ≤ **256,000 characters** a message; batched every **100 ms or 200 messages**; retry **1 s doubling to 15 s**; a param change reconnects; credentials added host-side (`FINOS/frontend/src/plugins/PluginWidget.tsx:253`, spec §2).
  - `checksum`: `sha256-` + base64url (no padding) of SHA-256 over the sorted lines `path\0hex-sha256\n` for every file **except `plugin.json`**; pattern `^sha256-[A-Za-z0-9_-]{43}$` (`FINOS/backend-api/backend/api/widget_plugins/discovery.py:110`, `:120`; `manifest.py:28`, `:681`).
  - `publisher`: required object `{name (1–100 chars), url?}`, `url` an https URL (`manifest.py:181`).

## Review Focus

Five inputs the spec implies but that no happy-path test exercises, most likely to bite first. Each has its pinning test added to the owning task.

- **A query body over 256 KiB, or whose key names a widget param** — the host must refuse (`too_large` / `out_of_scope`), never forward it to the chart server. (Task 1, host.)
- **An eleven-card dashboard hitting the 2/s burst-10 rate limit at start-up** — reads must stay within it; a refused read degrades the card, it does not crash it. (Task 1, host + widget.)
- **A stream snapshot larger than 256,000 characters** — the chart server must chunk it; a single over-long frame must never be emitted. (Task 2, server.)
- **The stream endpoint refusing the socket (live-grid off / chart-stream disabled)** — the widget must keep polling through `core:data:query`, as 1.1.0 polled, not go blank. (Task 2, widget.)
- **A package whose files do not match its manifest `checksum`** — the host must reject it at load, by FINOS's rule. (Task 5, host.)

---

### Task 1: Reads through `core:data:query`

**Files:**
- WIDGET server — Modify: `server/arts_charts/companions.py` (the `arts_chart` entry in `backend_widgets`), Create: `server/arts_charts/query.py` (POST front), Modify: `server/arts_charts/app.py` (mount it); Test: `server/tests/test_query_endpoint.py`.
- STACK gateway — Modify: `funnel-gateway/charts-policy.mjs:51`; Test: `funnel-gateway/gateway.test.mjs`.
- HOST — Modify: `src/lib/plugins/commands.ts` (add `core:data:query`, remove `core:backend:call`), `src/lib/plugins/limits.ts` (query caps if not already present); Test: `src/lib/plugins/commands.test.ts`.
- WIDGET client — Modify: `client/plugin/entry.tsx` (the `read` helper and `configureArtsCharts`), `client/plugin/plugin.json` (permissions); Test: `client/plugin/entry.test.tsx`.

**Interfaces:**
- Produces (server): one endpoint `POST /series` whose **plain** body (no operation named) returns the first-paint payload for the card's query params (bars), and whose body `{ "op": <name>, "args": { ... } }` answers one of the closed operation set `ta_registry | ta_snapshot | series | symbol_meta | charts/<id>`; anything else is 4xx (`{detail:{code,message}}`). Query params stay query values; the body carries only `op`+`args`. `widgets.json`'s `arts_chart` gains `"method": "POST"` and keeps `"endpoint": "/series"`; `data.dataKey` names the bars key of the plain answer.
- Produces (host): `core:data:query` in `dispatchCommand`, FINOS semantics — merges `msg.body` into the widget's built POST endpoint request, enforces POST-only, 256 KiB, param-name refusal, and a per-widget `RateLimiter(2, 10)`; returns the JSON answer. `capabilitiesTrait` now lists `core:data:query` (removed from `UNIMPLEMENTED`), and no longer lists `core:backend:call`.
- Consumes (widget): the host command `core:data:query` with `{ body: { op, args } }`; replaces `read(path, params)`.

- [ ] **Step 1 (server): Write failing tests** in `server/tests/test_query_endpoint.py`:
  `test_plain_post_returns_first_paint_bars` (POST `/series` with query `symbol=AAPL&interval=1d`, empty body → same payload shape as GET `/series`); `test_op_ta_registry_lists_studies`; `test_op_series_matches_get`; `test_op_symbol_meta`; `test_op_saved_chart_by_id`; `test_unknown_op_is_4xx` (body `{"op":"delete_everything"}` → 400/422 with `detail.code`); `test_widgets_json_arts_chart_is_post` (`backend_widgets()` `arts_chart.method == "POST"`).
- [ ] **Step 2 (server): Run, verify they fail.** Run (from `WIDGET/server`): `python -m pytest tests/test_query_endpoint.py -q`. Expected: FAIL (module/route missing).
- [ ] **Step 3 (server): Implement** `server/arts_charts/query.py` exposing `query_router(...) -> APIRouter` with `POST /series`: parse `{op?, args?}`, dispatch the closed op set to the **existing** handlers (reuse `router`/`companions`/`documents` handler functions in-process — do not reimplement), default (no `op`) to the bars handler; add `"method":"POST"` and `data.dataKey` to the `arts_chart` manifest in `companions.py`; mount in `app.py` before `documents_router`. Keep all existing GET routes.
- [ ] **Step 4 (server): Run, verify pass.** `python -m pytest tests/ -q` (whole suite stays green).
- [ ] **Step 5 (server): Commit** (`feat(server): POST query front over chart reads`).
- [ ] **Step 6 (gateway): Write failing test** in `gateway.test.mjs`: `POST /series` with the SERIES query is admitted (`chartsRoute(url,"POST")` returns a route with `body:true`); a body is not inspected.
- [ ] **Step 7 (gateway): Run, verify fail.** Run (from `STACK/funnel-gateway`): `node --test gateway.test.mjs`.
- [ ] **Step 8 (gateway): Implement** — change `charts-policy.mjs:51` to `["GET|POST", /^\/series$/, SERIES, "json"]`. (Ruling: the gateway stays body-blind; the closed op set is enforced server-side — see Rulings.)
- [ ] **Step 9 (gateway): Run, verify pass.** Editing `gateway.test.mjs` changes its hash in `security/reviewed-fixtures.json`: **stop and ask the user** for the row before committing (Global Constraints). Then **commit** (`feat(gateway): admit POST on /series`).
- [ ] **Step 10 (host): Write failing tests** in `commands.test.ts`: `core:data:query merges body into the POST endpoint request`; `core:data:query refuses a body over 256 KiB with too_large` (Review Focus); `core:data:query refuses a body key that names a widget param with out_of_scope` (Review Focus); `core:data:query refuses when the endpoint method is not POST`; `the 11th call in one burst is rate_limited, and one more is allowed half a second later` (Review Focus — `RateLimiter(2,10)`); `core:backend:call is unavailable` (removed).
- [ ] **Step 11 (host): Run, verify fail.** Run (from `HOST`): `pnpm test:run src/lib/plugins/commands.test.ts`.
- [ ] **Step 12 (host): Implement** in `commands.ts`: add `"core:data:query": "core:data:query"` to `IMPLEMENTED`; drop `"core:backend:call"` and the `chartReads`/`savedChart`/`snapshotPng`/`fetchWidgetPath`/`fetchSnapshotPng` branches; add a `run` case that builds the widget's POST endpoint request, applies the FINOS checks (reuse the shapes in `FINOS/frontend/src/plugins/authority.ts:312` `dataQueryRequest`), and a per-context `RateLimiter(2,10)`; remove `core:data:query` from `UNIMPLEMENTED`. (`core:backend:stream` stays until Task 2.)
- [ ] **Step 13 (host): Run, verify pass; commit** (`feat(host): core:data:query, drop core:backend:call`).
- [ ] **Step 14 (widget): Write failing test** in `entry.test.tsx`: the card's start-up reads go through `core:data:query` with `{body:{op,args}}` (assert the fake host records `core:data:query`, not `core:backend:call`), and the catalog/first-paint still render.
- [ ] **Step 15 (widget): Run, verify fail.** Run (from `WIDGET/client`): `pnpm test plugin/entry.test.tsx`.
- [ ] **Step 16 (widget): Implement** in `entry.tsx`: `read(op, args)` calls `command("core:data:query", { body: { op, args } })`; `fetchWidgetPath`/`readStudySnapshot`/catalog route through it; the capability gate `capabilities.includes("core:backend:call")` becomes `core:data:query`. In `plugin.json`, replace `core:backend:call` with `core:data:query` and `core:data:read`, and add a `data`-bound trait to the `arts_chart` widget's model (first paint on the `data` trait — see Ruling D).
- [ ] **Step 17 (widget): Run, verify pass** (`pnpm typecheck && pnpm test`); **commit** (`feat(widget): reads via core:data:query`).

---

### Task 2: Live data through `core:data:stream`

**Files:**
- WIDGET server — Create: `server/arts_charts/stream.py` (one combined receive-only WS per card), Modify: `server/arts_charts/live_grid.py` (port the upstream `chart-stream` conversation: subscribe/ack/pong/resync, cursor), `server/arts_charts/app.py` (mount the socket), `server/arts_charts/auth.py` (admit the new socket path by ticket), `server/arts_charts/companions.py` (`data.streamEndpoint` on `arts_chart`); Test: `server/tests/test_stream.py`. Source material to port: `WIDGET/client/src/lib/accepted/candles.ts`, `client/src/lib/accepted/contract/chart-stream-v1.schema.json`, `client/src/hooks/useAcceptedCandles.ts`, `client/src/hooks/useStudySeries.ts`, and `HOST/src/lib/plugins/streams.ts` (the controls `subscribe, resume, ack, unsubscribe, pong`).
- STACK gateway — Modify: `funnel-gateway/charts-policy.mjs` (`chartsSocketTarget`); Test: `funnel-gateway/gateway.test.mjs`.
- HOST — Modify: `src/lib/plugins/commands.ts` (remove `core:backend:stream:*` + `STREAM_CAPABILITIES` + the `StreamRelay` wiring), Create: `src/lib/plugins/dataStream.ts` (FINOS stream reader), Delete: `src/lib/plugins/streams.ts`, `src/lib/plugins/streamResolver.ts` and their tests, Modify: `src/components/renderers/PluginRenderer.tsx` (open the stream from `streamEndpoint`, emit the two events); Test: `src/lib/plugins/dataStream.test.ts`.
- WIDGET client — Modify: `client/plugin/entry.tsx` (one `msg:custom` stream listener), Delete: `client/plugin/streamSocket.ts` + `streamSocket.test.tsx`, Modify/replace: `client/src/hooks/useAcceptedCandles.ts`, `client/src/hooks/useStudySeries.ts` (collapse to one reader over the stream events), `client/plugin/plugin.json` (permissions); Test: `client/plugin/entry.test.tsx`, a new reader test.

**Interfaces:**
- Produces (server): one WebSocket per card at a single path (Ruling B: name it `/arts_chart_ws`), query = the card's params; receive-only. It sends a full snapshot first, then changes; **each JSON message is tagged** `kind: "candles" | "studies"` (exact tag names are the builder's — Ruling B) and is ≤ 256,000 characters, snapshots chunked. The server holds live-grid's `chart-stream` (subscribe/ack/pong/resync) and the study series upstream and owns the cursor; on upstream resync or socket drop it resnapshots downstream; the widget never sends. Refuses the socket (close before accept) when live-grid is unreachable or chart-stream is off.
- Produces (host): `core:data:stream` — when the widget has the permission and `widget.data.streamEndpoint` is set, open one host-owned WebSocket (credentials added via the existing ticket path), and `sendEvent` the FINOS events `{kind:"workspace-event", name:"stream", messages}` and `{name:"stream-status", state, retryIn}`, batched 100 ms/200 messages, retry 1 s→15 s, reconnect on param change. `capabilitiesTrait` lists `core:data:stream` (via the widget's permission) and **no longer** lists `stream:chart-stream`/`stream:study-series`.
- Consumes (widget): the two `msg:custom` events; chooses stream over polling when `capabilities` includes `core:data:stream` and the last `stream-status` is `live`, else polls via `core:data:query` (Review Focus).

- [ ] **Step 1 (server): Write failing tests** in `server/tests/test_stream.py`: `test_socket_sends_snapshot_then_changes` (candles+studies tagged); `test_snapshot_chunked_under_256000_chars` (Review Focus — assert no frame exceeds 256000 chars); `test_upstream_resync_resnapshots_downstream`; `test_upstream_drop_resnapshots` (Review Focus); `test_socket_refused_when_live_grid_absent` (close, widget-polls fallback); `test_widgets_json_has_stream_endpoint`.
- [ ] **Step 2 (server): Run, verify fail.** `python -m pytest tests/test_stream.py -q`.
- [ ] **Step 3 (server): Implement** `stream.py` + the `chart-stream` upstream client in `live_grid.py`, mount the socket in `app.py`, add the path to `auth.py`'s ticket contract (generalise `SOCKET_PATH`), add `data.streamEndpoint` to the `arts_chart` manifest. Port from the source-material files listed above; do not keep the HTTP-only poll path as the live path, but keep it reachable as the poll fallback.
- [ ] **Step 4 (server): Run, verify pass** (`python -m pytest tests/ -q`); **commit** (`feat(server): combined receive-only chart stream`).
- [ ] **Step 5 (gateway): Write failing test** in `gateway.test.mjs`: the new socket path is admitted by `chartsSocketTarget` with the study/candle query grammar and a ticket, no lease; `/ta_series_ws` alone is no longer the only socket.
- [ ] **Step 6 (gateway): Run/fail; implement** `chartsSocketTarget` to canonicalise the new path (Ruling B); run/pass; **stop and ask the user** for the `security/reviewed-fixtures.json` row (as in Task 1 Step 9); **commit** (`feat(gateway): admit the combined chart socket`).
- [ ] **Step 7 (host): Write failing tests** in `dataStream.test.ts`: opening from `streamEndpoint` emits `stream-status:connecting` then `live`; messages arrive as `{name:"stream", messages}` batched (≤200 / 100 ms); a drop schedules a retry at 1 s doubling to 15 s and emits `retrying`; a param change reconnects; no `core:backend:stream*` command exists.
- [ ] **Step 8 (host): Run, verify fail.** `pnpm test:run src/lib/plugins/dataStream.test.ts`.
- [ ] **Step 9 (host): Implement** `dataStream.ts` (the reader), wire it in `PluginRenderer.tsx` replacing the `StreamRelayImpl` block (lines ~183–189), delete `streams.ts`/`streamResolver.ts` + tests, and in `commands.ts` remove the `core:backend:stream:*` cases, `StreamRelay`, and `STREAM_CAPABILITIES`. Credentials: reuse the existing `ticketedWsUrl`/`applyAuthQuery` path in `src/lib/dataClient.ts`.
- [ ] **Step 10 (host): Run, verify pass** (`pnpm typecheck && pnpm test:run`); **commit** (`feat(host): core:data:stream, drop the relay`).
- [ ] **Step 11 (widget): Write failing test**: the reader turns `msg:custom name:"stream"` candle/study messages into chart updates with no `core:data:query` poll while `stream-status` is `live`; when the stream never goes `live`, it falls back to polling (Review Focus).
- [ ] **Step 12 (widget): Run/fail; implement** — one listener in `entry.tsx` over the stream events feeding a single reader (replace `makeStreamSockets`, `useAcceptedCandles`, `useStudySeries`); delete `streamSocket.ts`; in `plugin.json` replace `core:backend:stream` with `core:data:stream`. Run/pass (`pnpm typecheck && pnpm test`); **commit** (`feat(widget): one stream listener`).

---

### Task 3: Chat snapshots removed from the package

**Files:**
- WIDGET server — Modify: `server/arts_charts/chart_tools.py` (`snapshot_chart` stops emitting the artifact; delete `snapshot_artifact` + `SNAPSHOT_SCHEMA`); Test: `server/tests/test_chart_snapshots.py`, `server/tests/test_rita.py`.
- WIDGET client — Modify: `client/plugin/entry.tsx` (delete `renderSnapshot` + the `data`-trait snapshot branch), `client/plugin/plugin.json` (drop the `arts_chart_snapshot` widget and `contributes.artifacts`), Delete: `client/src/components/snapshot/ArtsChartsSnapshot.tsx` + test and its `export` from `client/src/index.ts`.
- HOST — Modify: `src/lib/plugins/manifest.ts` (drop `contributes.artifacts` reading + `PluginArtifactDef`/`artifacts`), `src/lib/plugins/registry.ts` (drop `artifactHandlers`/`artifactsOf`/`resolvePluginArtifact`/`pluginArtifactBackendId`), `src/components/rita/ArtifactView.tsx` (drop `PluginArtifact` + `ARTS_CHART_SNAPSHOT_SCHEMA` fallback); Test: `manifest.test.ts`, `registry.test.ts`, `ArtifactView` test.
- HOST docs — Modify: `docs/superpowers/specs/2026-12-03-plugin-chat-artifacts-design.md` (dated superseded note).

**Interfaces:**
- Produces (server): `snapshot_chart` still renders and saves the snapshot (`store.add_chart_snapshot`), but returns only the text readout as a reference (chart id, snapshot id, revision) — **no** `$rita_kind:"artifact"` item.
- Produces (host): no `contributes.artifacts` surface; `InstalledPlugin` loses `artifacts`.

- [ ] **Step 1 (server): Write failing test** — `snapshot_chart` no longer returns a `$rita_kind:"artifact"` element and still saves the snapshot (assert `store.add_chart_snapshot` called, return is one text `_out` carrying `chart_id`/`snapshot_id`/`revision`).
- [ ] **Step 2 (server): Run/fail; implement** — remove the `snapshot_artifact(...)` element from `snapshot_chart`'s return (line ~350) and delete `snapshot_artifact` + `SNAPSHOT_SCHEMA`; update `test_chart_snapshots.py`. Run/pass; **commit** (`feat(server): Rita snapshot answers a reference, not an artifact`).
- [ ] **Step 3 (host): Write failing tests** — `readManifest` ignores/does not require `contributes.artifacts` and `InstalledPlugin` has no `artifacts`; `resolvePluginArtifact` is gone; `ArtifactView` renders a non-plugin artifact unchanged.
- [ ] **Step 4 (host): Run/fail; implement** the three deletions above. Run/pass (`pnpm typecheck && pnpm test:run`); **commit** (`feat(host): drop contributes.artifacts`).
- [ ] **Step 5 (widget): Write failing test** — `plugin.json` has exactly one widget (`arts_chart`), no `contributes.artifacts`; `entry.tsx` has no `data`-only snapshot render path.
- [ ] **Step 6 (widget): Run/fail; implement** the deletions (widget, `renderSnapshot`, `ArtsChartsSnapshot`, index export, manifest). Run/pass (`pnpm typecheck && pnpm test`); **commit** (`feat(widget): drop the snapshot widget`).
- [ ] **Step 7 (docs): Add** to `2026-12-03-plugin-chat-artifacts-design.md` a dated note (2026-12-04): the inline-drawing part is superseded by this spec; snapshots are no longer carried in the transcript. **Commit** (`docs: supersede inline chat snapshots`).

---

### Task 4: Bound parameters carried in `capabilities`

**Files:**
- HOST — Modify: `src/lib/plugins/commands.ts` (`capabilitiesTrait` gains a `boundParams` argument → `bound:<param>` entries), `src/lib/plugins/traits.ts` (drop `boundParams` from `BaseTraits`/`BASE_NAMES`), `src/components/renderers/PluginRenderer.tsx` (pass bound params into `capabilitiesTrait`, drop the `boundParams` trait binding); Test: `commands.test.ts`, `traits.test.ts`, `PluginRenderer` test.
- WIDGET client — Modify: `client/plugin/entry.tsx` (derive bound params from `capabilities`), `client/plugin/plugin.json` (remove the `boundParams` trait); Test: `client/plugin/entry.test.tsx`.

**Interfaces:**
- Produces (host): `capabilitiesTrait(permissions, boundParams)` appends one `bound:<param>` string per group-linked param to the returned array. `BaseTraits` no longer carries `boundParams`; `PluginRenderer` keeps computing `pluginBoundParams` (from `WidgetCard`) but feeds it only into `capabilitiesTrait`.
- Consumes (widget): bound names = `capabilities.filter(c => c.startsWith("bound:")).map(c => c.slice(6))`; on FINOS there are none → no param is bound.

- [ ] **Step 1 (host): Write failing tests** — `capabilitiesTrait(perms, ["symbol"])` includes `"bound:symbol"`, sorted; with no bound params, none; `traits.ts` has no `boundParams`.
- [ ] **Step 2 (host): Run/fail; implement**; run/pass (`pnpm typecheck && pnpm test:run`); **commit** (`feat(host): bound params in capabilities`).
- [ ] **Step 3 (widget): Write failing test** — restoring a saved chart does not overwrite a `bound:symbol` param, and a `bound:interval` lets the linked interval win, driven off `capabilities` (not a `boundParams` trait).
- [ ] **Step 4 (widget): Run/fail; implement** in `entry.tsx` (replace `model.get("boundParams")` reads and the `traits` change-listener entry; drop the trait from `plugin.json`); run/pass; **commit** (`feat(widget): read bound params from capabilities`).

---

### Task 5: Manifest `publisher`/`checksum` + host validation

**Files:**
- WIDGET — Modify: `client/plugin/plugin.json` (version `2.0.0`, add `publisher`, add `checksum` placeholder), `client/plugin/package.py` (compute and write `checksum`, include all package files); Test: a small `package.py` self-check or `server/tests`-style assert, and a widget test that the built manifest validates.
- HOST — Modify: `src/lib/plugins/packages.ts` (validate `checksum` when present, by FINOS's rule), `src/lib/plugins/manifest.ts` (read `publisher`/`checksum`); Test: `packages.test.ts`.

**Interfaces:**
- Produces (widget): `package.py` computes `checksum = "sha256-" + base64url(sha256(sorted "path\0hexsha\n" for every file except plugin.json))[:-pad]`, writes it into `plugin.json` **before** zipping, and bundles `plugin.json, entry.js, entry.css, LICENSE, THIRD_PARTY_NOTICES.md, ARTS_CHARTS_TERMS.md` laid out as `arts-charts/2.0.0/<file>` for the checker.
- Produces (host): a new `finosChecksum(files)` in `packages.ts` matching FINOS exactly (base64url, no padding, **excludes `plugin.json`**) — distinct from the existing internal `digestOf` (Ruling A); load rejects a package whose files do not match a present `checksum`.

- [ ] **Step 1 (host): Write failing tests** in `packages.test.ts`: `finosChecksum` over a known file set equals the FINOS value (cross-check against `python -m scripts.plugin_check --digest` output committed as a fixture); a package whose bytes differ from its `checksum` is rejected at load (Review Focus); a package with no `checksum` loads (back-compat within the host is out of scope, but absence must not crash during the transition).
- [ ] **Step 2 (host): Run/fail; implement** `finosChecksum` + the validation branch in `loadBundle`/`recordOf`; run/pass (`pnpm typecheck && pnpm test:run`); **commit** (`feat(host): validate FINOS checksum`).
- [ ] **Step 3 (widget): Write failing test** — building the package writes a `checksum` matching `finosChecksum`'s algorithm and a valid `publisher`; `plugin.json` version is `2.0.0`.
- [ ] **Step 4 (widget): Run/fail; implement** `package.py` checksum computation + `publisher`/`version` in `plugin.json`; run/pass; **commit** (`feat(widget): publisher + checksum, v2.0.0`).

---

### Task 6: Re-vendor the chart server into the stack

**Files:**
- STACK — Run: `v12/arts-charts/vendor.py`; Modify (generated): `v12/arts-charts/source/**`, `v12/arts-charts.lock.json`; Test: `v12/verify/verify_charts.py` and the stack's compose build.

**Interfaces:**
- Consumes: the WIDGET chart server at the commit produced by Tasks 1–3 (the server changes must be committed in WIDGET first).

- [ ] **Step 1: Re-vendor** at the new WIDGET commit (from `STACK`): `uv run --no-project --python 3.12 python v12/arts-charts/vendor.py --repo /Users/artcashin/Developer/arts-charts-optional-plugin --commit <sha>`. (`vendor.py` excludes tests and `*.test.ts(x)`; it records `source_commit` and `source_tree_sha256` in `v12/arts-charts.lock.json`.)
- [ ] **Step 2: Verify** the vendored tree builds / `python v12/verify/verify_charts.py` (or the repo's documented chart verification) passes; confirm `v12/arts-charts.lock.json` names the new commit.
- [ ] **Step 3: Commit** (`chore(stack): re-vendor arts-charts at <sha>`). If any new file must enter `security/reviewed-fixtures.json`, **stop and ask the user** (Global Constraints).

---

### Task 7: CI gate in the widget repo + host package fixture

**Files:**
- WIDGET — Create: `.github/workflows/plugin-check.yml`, `.github/finos-plugin-check.pin` (the pinned FINOS commit `688a52d` + the `plugin_check` dependency set); no CI exists in this repo today.
- HOST — Add: the 2.0.0 `plugin.json` **only** as a fixture under `src/lib/plugins/` (the manifest is data; `entry.js`/`entry.css` are BUSL code and never enter the AGPL host — Ruling E) and a test that the host accepts it; new `arts-charts-manifest.test.ts`.

**Interfaces:**
- Consumes: the built package from Task 5 and the server/stream shapes from Tasks 1–2.

- [ ] **Step 1 (widget CI): Write** `.github/workflows/plugin-check.yml`: on push/PR, jobs — `pnpm -C client typecheck`; `pnpm -C client test`; `cd server && python -m pytest tests -q`; `pnpm -C client build:plugin`; lay the built files out as `arts-charts/2.0.0/`; check out `finos-labs/finos-workspace` at the commit in `.github/finos-plugin-check.pin`, `pip install pydantic defusedxml jsonschema httpx`, then run `cd backend-api/backend && python -m scripts.plugin_check <path>/arts-charts/2.0.0`. The job **fails** on any `error`/`blocked`/non-zero exit; it passes only on the `ok:` line. Moving the pin is a reviewed change.
- [ ] **Step 2 (widget CI): Record** the pin file with `688a52d` and the dependency list. **Commit** (`ci(widget): FINOS plugin_check gate`). (Do not push; the workflow is validated by the local live check in Task 9 and by the user when they push.)
- [ ] **Step 3 (host fixture): Write failing test** — the committed 2.0.0 `plugin.json` passes `readManifest` with no errors, declares exactly one widget, and asks only for permissions and trait bindings the host implements. (Checksum validation is covered with synthetic files in Task 5.)
- [ ] **Step 4 (host fixture): Run/fail; add** the package fixture; run/pass (`pnpm test:run`); **commit** (`test(host): 2.0.0 manifest fixture`).

---

### Task 8: Verification — BDOBB live check

**Files:** none (verification only). Findings recorded beside `HOST/docs/superpowers/evidence/2026-12-03-plugin-stream-relay-live-stack.md`.

- [ ] **Step 1: Stand up** the openbq-docker stack (`STACK`, `claude/main-arts-charts-backend`, re-vendored) and the BDOBB app (`HOST`, `claude/main-arts-charts-widget`) built with the 2.0.0 package installed from its ZIP; connect both backends through the funnel gateway; use the eleven-card dashboard and the same method as the fifth relay run (CPU seconds over 180 s via `ps`, US market hours).
- [ ] **Step 2: Measure and assert the pass criteria:**
  - `0` candle polls (`/series`) and `0` study polls (`/ta_snapshot`) in 180 s once streams deliver.
  - Sockets accepted once at start-up, **no reconnects** over several minutes (no `4001`/reset in gateway/live-grid logs).
  - Client CPU **no worse than 1.2.1's 46.2% of one core** (fifth run: GPU 12.4 / web content 26.1 / app 5.7).
  - A Rita `snapshot_chart` answered in chat as a **reference** (words, not a picture), and the saved chart **opens in an Art's Charts card**.
- [ ] **Step 3: Record** the run (numbers, pass/fail per criterion) in a new evidence file beside the relay evidence; tear the stack down. **Commit** the evidence (`docs(evidence): BDOBB live check 2.0.0`).

---

### Task 9: Verification — FINOS Workspace live check

**Files:** none (verification only). Findings recorded beside the relay evidence.

- [ ] **Step 1: Stand up** FINOS Workspace locally from its own compose (`FINOS/docker-compose.yml` or `FINOS/local/Makefile` + `create_local_env.py`), place the built 2.0.0 package in its `WIDGET_PLUGINS_DIR`, pin it (version `digest` → pin, `discovery.py:167`) and approve it, and add the chart server as an ordinary connection addressed **directly** (not through the funnel gateway, whose tickets are for the desktop app's origin) with its Basic pair stored as an `Authorization` header on the connection.
- [ ] **Step 2: Assert:** `plugin_check` reports `ok` for the package; an Art's Charts card shows candles and studies and stays **live for several minutes** within FINOS's limits (FINOS adds the connection's stored header to both the POST and the stream handshake — `FINOS/backend-api/backend/api/source_proxy.py:116`, `ws_relay.py:221`; the chart server already checks Basic on sockets).
- [ ] **Step 3: Record** findings and tear down. **If FINOS cannot be stood up on this machine, record acceptance 3 as NOT MET — not waived** (spec Risks). **Commit** the evidence (`docs(evidence): FINOS live check 2.0.0`).

---

## Rulings

Each: ruling — why — cost if wrong.

- **A. The host gets a new `finosChecksum`, not `digestOf`.** `HOST/src/lib/plugins/packages.ts:39` hashes all files including `plugin.json` with padded standard base64; FINOS uses base64url, no padding, excluding `plugin.json` (`FINOS/.../discovery.py:120`). — Reuse would reject every valid package.
- **B. The combined socket is `/arts_chart_ws`, replacing `/ta_series_ws`.** The spec leaves the path open; `auth.py`'s ticket contract and the gateway's `chartsSocketTarget` are wired to the old path and both must learn the new one. — A miss breaks socket auth on both hosts.
- **C. The gateway stays body-blind.** It validates query keys only today (`charts-policy.mjs:70`); the closed operation set is enforced by the chart server. — An unknown operation reaches the server and gets a 4xx there instead of at the door.
- **D. First paint is the plain POST answer on the `data` trait.** Saves one start-up call per card against the 2-a-second limit. — If wrong, one extra query per card.
- **E. The host fixture is `plugin.json` only.** The spec says the host tests gain "the same package"; the built `entry.js` is BUSL code and the Global Constraints forbid it in the AGPL host. — If the user wants the full bundle tested against the host, that test belongs in the widget repo.

## Notes carried from the spec's "Left to the builder"

- Exact body field names (`op`/`args` used above), stream message tags, and chunk size — builder's choice; keep them within the FINOS limits in Global Constraints.
- First paint uses the plain POST endpoint answer on the `data` trait (Ruling D), so the widget declares `core:data:read` and a `data`-bound trait.
- Whether the chart server shares one upstream chart-stream subscription between cards on the same view — optional optimisation; the per-card socket is the baseline (spec Risks: watch live-grid's subscription limit server-side).
- Host module layout for the two new commands and the removal of the old is as laid out in Tasks 1–2.
- The CI provider's file layout and caching (Task 7) is GitHub Actions; caching is optional.
