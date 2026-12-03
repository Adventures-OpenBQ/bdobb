# FINOS Workspace Plugin Host Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render a backend widget whose type BDOBB has no native renderer for by running an unmodified FINOS Workspace plugin module (`entry.js`, Anywidget `render({model, el})`) inside a sandboxed, opaque-origin iframe served from a custom Tauri scheme.

**Architecture:** A new `PluginRenderer` is the last renderer BDOBB tries: when an installed plugin handles the card's otherwise-unrendered type (desktop only), it mounts an iframe whose `src` is a custom `bdobb-plugin:` scheme. Rust serves exactly one document — the vendored upstream `shell.js` inline, with a strict per-frame CSP as a real response header. The host half of the protocol (handshake, trait pushes, command dispatch, exports) runs in `src/lib/plugins/`. No plugin code ever runs in the app's origin, and the app's own `script-src` is unchanged.

**Tech Stack:** React + TypeScript (`src/`), Rust + Tauri 2 (tauri 2.11.5 / wry 0.55.1, `src-tauri/`), `@tauri-apps/plugin-fs`, `-dialog`, `-opener`, `-http`. pnpm (`pnpm typecheck`, `pnpm lint`, `pnpm test:run`). Vendored Apache-2.0 `shell.js` (upstream, byte-for-byte).

**Spec:** `docs/superpowers/specs/2026-12-02-finos-plugin-host-design.md` (read it in full, including its "Spike result" and "Left to the builder" sections).

## Decisions for the user

These are points where the spec, read against the current BDOBB code, would change what a user sees. Each is written up for the nearest faithful behaviour; the plan builds that unless the user rules otherwise.

1. **The agent cannot read a plugin card's module-provided rows in this version.** The spec says "`copilotRows` feeds the agent the same way a table's rows do." In BDOBB the agent reads a card's rows by **re-fetching the card's backend** (`get_widget_data` → `fetchWidgetData` in `src/lib/agent/execute.ts`), never by talking to the live frame. For a plugin card the backend returns the raw `data.<type>` payload (for Plotly, a figure object), which the agent's `rowsOf` treats as non-tabular. Nearest faithful behaviour for v1: the agent sees the plugin card's **raw backend payload as-is**; routing the module's `copilotRows`/`copilotContext` to the agent is a follow-up (it needs the agent's row read to reach the live frame). Card-menu **export** (`exportData`) still works, because it runs where the frame is live. The spec's "Exports and the agent" line is therefore built as **exports only** in v1.

2. **A plugin widget's Settings save per-card, not over HTTP like every other settings form.** BDOBB's `{version, fields}` form (`src/lib/settingsForm.ts` + `src/components/dialogs/settings/SettingsForm.tsx`) is **service-hosted**: it `GET`s and `PUT`s values to the widget's backend, with per-field 422 validation. A plugin's `config` is per-card local state. The plan reuses the form's **parsing and field drawing** (`parseSettingsDescription` + the field controls) but reads/writes values on the card (`card.plugin.config`), with no server round-trip and no 422s. This matches the spec's "saved with the card," but it is a different behaviour from the only other settings forms in the app, so the user should know.

3. **Installing is the only trust gate (spec Decision #5, still open).** The plan builds install-with-no-review: picking a folder and copying it is the trust decision, which fits plugins the user builds or picks themselves. If other people will hand users plugin folders, the install screen must first show what the plugin asks for (permissions, frame `csp` sources) before copying. That review step is **not** built unless the user asks for it here.

---

## Global Constraints

Every task's requirements implicitly include this section. Values are copied from the spec.

- **No new npm or cargo dependencies.** No `zod`. The ten guest message shapes are checked by hand; upstream's `approximateSize` is ported verbatim in behaviour.
- **`shell.js` is vendored byte-for-byte, unchanged.** Apache-2.0 (may be included in an AGPL-3.0 work). It keeps its own upstream notice; its exact path is added to `scripts/header-exempt.txt` (it is a `.js` file and would otherwise fail `header-check`); its provenance + Apache-2.0 attribution is recorded in `NOTICE` and `LICENSING.md`; `LICENSES/Apache-2.0.txt` already holds the licence text; it must pass `scripts/scrub-check.sh` unchanged. `node scripts/third-party-notices.mjs --check` does **not** scan vendored files (dependency-graph only), so it needs no entry there.
- **Every new BDOBB source file (`.ts`, `.tsx`, `.rs`) carries the exact 2-line AGPL header**, verbatim:
  ```
  // Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
  // SPDX-License-Identifier: AGPL-3.0-only
  ```
  (`scripts/header-check.sh` checks the first 5 lines of `.ts .tsx .js .jsx .mjs .cjs .rs .css .sh .py .html`.)
- **The app's own `script-src` is never changed.** The only content-policy change is adding `bdobb-plugin:` to **`frame-src`** in `src-tauri/tauri.conf.json`. That value is pinned by `src/lib/csp.test.ts` (`packagedCsp["frame-src"]`, line 55, via `toEqual`, plus the doc comment at line 23); both must change with it. `scripts/generate-capabilities.mjs` does **not** touch the CSP and needs no change. `web/security.test.mjs` pins the **web gateway** CSP, a different layer — leave it alone.
- **BDOBB's built-in renderers are not converted.** A native renderer always wins. A plugin draws a type only when it is **not** in `RENDERED_TYPES` (`src/lib/widgetTypes.ts`) and an installed plugin handles it. Confirmed: `RENDERED_TYPES` contains `chart` but **not** `plotly`, so the acceptance plugin's `plotly` type does not collide.
- **Desktop only.** Off-desktop (web build, iOS/Android) a plugin-typed card shows a plain message, not a broken frame. "Packaged desktop" = `isTauri() && import.meta.env.TAURI_ENV_PLATFORM !== "ios" && !== "android"` (the `nativeMonitors()` idiom in `src/lib/screenFit.ts:129`); there is no shared helper, so this plan adds one small exported `isPluginHostPlatform()`.
- **Scope is exactly the spec's first version.** The spec's non-goals stay out (proxies, backends, `core:data:query`, `core:dashboard:add-widget`, presets, actions, artifacts, skills, admin/roles, web/iOS hosting).
- **Never weaken an existing test.** Build output stays inside the checkout; never under `/tmp` or `$TMPDIR`. No full `tauri build` in per-task steps; only the final verification task may build once.

## Review Focus

Five conditions the spec implies that no task's happy-path test exercises, most likely to bite first. Each has its pinning test added to the owning task.

- **A guest floods or oversizes messages.** A module that sends > 1 MiB in one message, or breaks the 100/s rate, or trips the violation budget (3 in 10 s), must end the frame and show the card's reason — the rest of the app stays alive. (Task 4.)
- **A module hangs or throws in `initialize`/`render`.** A rejection, or no completion within 15 s, must surface as a card error with the module's message, and must not freeze the card or the app. (Task 4.)
- **A tampered or mismatched package file.** A file whose SHA-256 no longer matches the recorded digest must refuse to load and show a card message, not render stale or partial bytes. (Task 7.)
- **A plugin-typed card off desktop.** On the web build or iOS the card shows the plain "not available here" message, never an empty or broken frame. (Task 5.)
- **A refused or oversized trait write.** A write to `config`/`state` that exceeds `MAX_CONFIG_BYTES` (32 KiB) / `MAX_STATE_BYTES` (64 KiB), or a write the host refuses, must echo the previous value back to the module (firing `change:` again) and must not persist the bad value. (Task 10.)

---

### Task 1: Vendor `shell.js` and satisfy the licence machinery

**Files:**
- Create: `src-tauri/plugin-shell/shell.js` (byte-for-byte copy of `~/Developer/_builds/finos-plugin-spike/shell.js`)
- Create: `src-tauri/plugin-shell/shell.hash` (copy of `~/Developer/_builds/finos-plugin-spike/shell.hash`)
- Create: `src-tauri/plugin-shell/NOTICE` (upstream Apache-2.0 attribution for the vendored shell)
- Modify: `scripts/header-exempt.txt` (add `src-tauri/plugin-shell/shell.js`)
- Modify: `NOTICE`, `LICENSING.md` (one attribution line each: FINOS Workspace `shell.js`, Apache-2.0, origin + pinned sha256)
- Test: `scripts/plugin-shell.test.mjs` (node test)

**Interfaces:**
- Produces: the vendored `src-tauri/plugin-shell/shell.js` and `shell.hash` consumed by Task 2 (Rust `include_str!`). `shell.hash` content is `sha256-<base64>` as `src/lib/plugins/frame.ts` hashing would produce; Task 2 puts it in the CSP `script-src`.

- [ ] **Step 1: Copy the vendored files**

Copy both files verbatim. Do not add a header to `shell.js` (byte-for-byte). Confirm with `diff` that the copy is identical to the spike source. Record the file's sha256 for the attribution line.

- [ ] **Step 2: Write the failing node test**

`scripts/plugin-shell.test.mjs` asserts: (a) `sha256-` + base64(SHA-256(bytes of `shell.js`)) equals the trimmed content of `shell.hash`; (b) `shell.js` contains no `scrub-check` private-pattern (grep it for `/Users/[A-Za-z]`, `/home/[a-z]`, `AKIA`, `ghp_`, `BEGIN .*PRIVATE KEY`) — it must be clean because it cannot be edited.

- [ ] **Step 3: Run it to verify it fails**

Run: `node --test scripts/plugin-shell.test.mjs`
Expected: FAIL (files not yet present / test not wired) — then PASS once files are copied.

- [ ] **Step 4: Add the exemption and attribution**

Add `src-tauri/plugin-shell/shell.js` to `scripts/header-exempt.txt` under a comment matching the file's existing style ("Third-party code that keeps its own license and notice"). Add one line to `NOTICE` and one to `LICENSING.md` naming the vendored FINOS Workspace `shell.js`, Apache-2.0, its upstream path (`frontend/src/plugins/shell/shell.js`) and the pinned sha256. Put the full upstream Apache notice in `src-tauri/plugin-shell/NOTICE`.

- [ ] **Step 5: Verify the gates are green**

Run: `node --test scripts/plugin-shell.test.mjs && bash scripts/header-check.sh && bash scripts/scrub-check.sh`
Expected: all three pass (`header-check: clean`, `scrub-check: clean`). (Note: `pnpm notices:check` already fails on a clean checkout for unrelated pnpm-store drift; it is not touched by this task.)

- [ ] **Step 6: Commit**

```bash
git add src-tauri/plugin-shell scripts/header-exempt.txt scripts/plugin-shell.test.mjs NOTICE LICENSING.md
git commit -m "feat(plugins): vendor FINOS Workspace shell.js (Apache-2.0)"
```

---

### Task 2: Custom `bdobb-plugin:` scheme in Rust + `frame-src` CSP change

**Files:**
- Create: `src-tauri/src/plugin_scheme.rs` (scheme handler + CSP builder)
- Modify: `src-tauri/src/lib.rs` (register the scheme on the builder at line 155; `mod plugin_scheme;`)
- Modify: `src-tauri/tauri.conf.json` (`app.security.csp.frame-src`)
- Modify: `src/lib/csp.test.ts` (`packagedCsp["frame-src"]` line 55 and the doc comment line 23)

**Interfaces:**
- Consumes: `src-tauri/plugin-shell/shell.js`, `shell.hash` (Task 1).
- Produces: a registered URI scheme that serves one document — `<!doctype html><html data-ws="{probes}">…<div id="root"></div><script>SHELL</script>…</html>` — with `Content-Security-Policy` as a real header (the upstream floor plus `'<shell-hash>'` in `script-src`). Frame `src` is `bdobb-plugin://localhost/` on macOS (`http://bdobb-plugin.localhost/` on Windows/Linux). Consumed by `src/lib/plugins/frame.ts` (Task 4).

- [ ] **Step 1: Write the Rust CSP-builder unit test**

In `src-tauri/src/plugin_scheme.rs`, a `fn frame_csp(shell_hash: &str) -> String` that composes the floor from the spike's `main.rs` (`default-src 'none'; … script-src '<hash>' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-src 'none'`). Add `#[cfg(test)] mod tests` asserting the output contains `script-src '<hash>' blob:`, `default-src 'none'`, and `connect-src 'none'`, and does **not** contain `'unsafe-eval'`.

- [ ] **Step 2: Run the Rust test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml frame_csp`
Expected: FAIL (module/function not present).

- [ ] **Step 3: Implement the scheme handler**

In `plugin_scheme.rs`: `pub fn register<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R>` that calls `builder.register_uri_scheme_protocol("bdobb-plugin", |_ctx, _req| { … })` returning an `http::Response` with `Content-Type: text/html; charset=utf-8` and `Content-Security-Policy: frame_csp(HASH)`, body = the shell page (shell inlined via `include_str!("../plugin-shell/shell.js")`, hash via `include_str!("../plugin-shell/shell.hash")`), `data-ws` attribute = `{"probes":["connect","img","inline","eval"]}` HTML-escaped. Mirror the spike's `main.rs` exactly. In `lib.rs` add `mod plugin_scheme;` and change line 155 region to `let builder = plugin_scheme::register(tauri::Builder::default()) .plugin(...)...` (register before the plugins, or chain `.register_uri_scheme_protocol` directly — keep the existing `.plugin`/`.setup` chain intact). Add the AGPL header to `plugin_scheme.rs`.

- [ ] **Step 4: Change the CSP and its pin**

In `src-tauri/tauri.conf.json` change `"frame-src": "https: http:"` to `"frame-src": "https: http: bdobb-plugin:"`. In `src/lib/csp.test.ts` set `packagedCsp["frame-src"]` to the identical string and extend the line-23 doc comment to say the scheme is the plugin frame's origin.

- [ ] **Step 5: Verify**

Run: `cargo test --manifest-path src-tauri/Cargo.toml frame_csp && pnpm test:run src/lib/csp.test.ts`
Expected: both PASS.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/plugin_scheme.rs src-tauri/src/lib.rs src-tauri/tauri.conf.json src/lib/csp.test.ts
git commit -m "feat(plugins): serve the plugin frame from a bdobb-plugin: scheme"
```

---

### Task 3: Protocol constants, guest-message checks, `approximateSize`

**Files:**
- Create: `src/lib/plugins/protocol.ts`
- Create: `src/lib/plugins/limits.ts`
- Test: `src/lib/plugins/protocol.test.ts`

**Interfaces:**
- Produces:
  - Constants: `SHELL_READY = "ws-shell-ready"`, `SHELL_PORT = "ws-shell-port"`, `RUNTIME_VERSION = 1`, `AFM_VERSION = "0.11"`, `MAX_GUEST_MESSAGE_BYTES = 1024*1024`, `MAX_EXPORT_BYTES = 25*1024*1024`.
  - `GuestMessage` union type (the ten `t` variants from upstream `protocol.ts`: `hello`, `loaded`, `error`, `write`, `invoke`, `export-result`, `pong`, `csp`, `log`, `disposed`).
  - `checkGuestMessage(raw: unknown): { ok: true; msg: GuestMessage } | { ok: false; reason: string }` — hand-written, no zod. Enforces each variant's required fields and the string/array `max` bounds upstream's zod schema declares (e.g. `hello.afm` ≤ 16 chars, `canary` ≤ 32 items each `{name≤64, ok:boolean, detail?≤300}`; `error.phase ∈ {load,initialize,render,runtime,export}`; `invoke.buffers` ≤ 8 `ArrayBuffer`).
  - `approximateSize(value: unknown, limit?: number): number` — ported byte-for-byte in behaviour from upstream `protocol.ts` (ArrayBuffer/view byteLength, Blob size, string ×2, primitive +8, object keys ×2, cycle-safe).
  - `CommandError extends Error` with a `code` from the eight `COMMAND_ERRORS` names (`not_granted`, `invalid_args`, `out_of_scope`, `rate_limited`, `too_large`, `unknown_command`, `timeout`, `unavailable`).
  - `limits.ts`: ported constants — `PING_INTERVAL_MS = 5000`, `MISSED_PINGS = 3`, `GUEST_MESSAGE_RATE = {perSecond:100, burst:200}`, `VIOLATION_LIMIT = {count:3, windowMs:10000}`, `LOAD_TIMEOUTS_MS = {initialize:15000, render:15000}`, `EXPORT_TIMEOUTS_MS`, `MAX_PENDING_COMMANDS = 32`, `COMMAND_TIMEOUT_MS = 10000`, `MAX_NOTIFY_LENGTH = 500`, `NOTIFY_RATE = {perSecond:0.5, burst:5}`, `LINK_PROTOCOLS = ["https:","mailto:"]`, `MAX_CLIPBOARD_BYTES`, `MAX_EXPORT_OPTIONS = 16`, and `MAX_STATE_BYTES = 64*1024`, `MAX_CONFIG_BYTES = 32*1024`.

- [ ] **Step 1: Write the failing tests**

In `protocol.test.ts`:
```ts
test("accepts a well-formed hello", () => {
  const r = checkGuestMessage({ t: "hello", runtime: 1, afm: "0.11", canary: [{ name: "sandbox", ok: true }] });
  expect(r.ok).toBe(true);
});
test("rejects an unknown t", () => { expect(checkGuestMessage({ t: "nope" }).ok).toBe(false); });
test("rejects hello with a 17-char afm", () => {
  expect(checkGuestMessage({ t: "hello", runtime: 1, afm: "x".repeat(17), canary: [] }).ok).toBe(false);
});
test("rejects error with an unknown phase", () => {
  expect(checkGuestMessage({ t: "error", phase: "boot", message: "x" }).ok).toBe(false);
});
test("rejects invoke with 9 buffers", () => {
  expect(checkGuestMessage({ t: "invoke", id: 0, name: "core:ui:notify", msg: {}, buffers: Array(9).fill(new ArrayBuffer(1)) }).ok).toBe(false);
});
test("approximateSize counts a string as length*2", () => { expect(approximateSize("abc")).toBe(6); });
test("approximateSize stops past the limit", () => { expect(approximateSize("x".repeat(2_000_000), 100)).toBeGreaterThan(100); });
```
Add one accept + one reject case for **each** of the remaining eight `t` variants.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/protocol.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `protocol.ts` and `limits.ts`**

Hand-written per-variant checks (a `switch (raw.t)` after guarding `raw` is a non-null object). Port `approximateSize` exactly. Add AGPL headers.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/protocol.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/protocol.ts src/lib/plugins/limits.ts src/lib/plugins/protocol.test.ts
git commit -m "feat(plugins): protocol constants and hand-written guest-message checks"
```

---

### Task 4: Frame host — handshake, ping/pong, budgets, dispose (stub guest)

**Files:**
- Create: `src/lib/plugins/frame.ts` (src selection, sandbox, probes)
- Create: `src/lib/plugins/host.ts` (the protocol loop)
- Test: `src/lib/plugins/host.test.ts`

**Interfaces:**
- Consumes: `protocol.ts`, `limits.ts` (Task 3).
- Produces:
  - `frame.ts`: `FRAME_SANDBOX = "allow-scripts"` (no `allow-same-origin`); `pluginFrameSrc(): string` returning `bdobb-plugin://localhost/` or `http://bdobb-plugin.localhost/` by UA (mirror the spike).
  - `host.ts`: `startPluginHost(frameWindow: Window, opts: PluginHostOptions): PluginHostHandle`.
    - `PluginHostOptions = { module: ArrayBuffer; styles: string[]; initialTraits: Record<string, unknown>; writable: string[]; permissions: string[]; onInvoke(name: string, msg: unknown, buffers?: ArrayBuffer[]): Promise<{ value: unknown; buffers?: ArrayBuffer[] }>; onWrite(traits: Record<string, unknown>): Record<string, unknown>; onError(phase: string, message: string): void; onLoaded(exports: string[]): void; onLog(level: string, text: string): void; onCsp(directive: string, origin: string): void; timeouts?: { initialize: number; render: number } }`.
    - `PluginHostHandle = { pushTraits(traits: Record<string, unknown>): void; setScheme(mode: "light"|"dark"): void; callExport(member: string, args: unknown[], timeoutMs: number): Promise<{ ok: boolean; value?: unknown; error?: { name: string; message: string } }>; dispose(): void }`.
  - Handshake: on a `window` `message` whose `source === frameWindow` and `data.type === SHELL_READY`, create a `MessageChannel`, `postMessage({type: SHELL_PORT}, "*", [port2])`, listen on `port1`; on `hello` validate `runtime === RUNTIME_VERSION`, `afm === AFM_VERSION`, **every** canary `ok`; only then post `load` (entry ArrayBuffer transferred, styles, state=initialTraits, writable, permissions, timeouts). A failed `hello` calls `onError("load", …)` and **never** posts `load`.
  - Budgets: count messages for `GUEST_MESSAGE_RATE`; an oversized (`approximateSize > MAX_GUEST_MESSAGE_BYTES`), unparseable, or rate-breaking message is a violation; `VIOLATION_LIMIT` reached → `dispose()` + `onError`. Ping every `PING_INTERVAL_MS`; `MISSED_PINGS` unanswered → `onError("runtime", "Not responding")` + dispose. `dispose()` posts `dispose`, clears timers, removes listeners, closes the port.

- [ ] **Step 1: Write the failing tests (stub guest)**

`host.test.ts` builds a fake guest: a `MessageChannel`-backed stub exposing a `Window`-like object with `postMessage`, and drives messages by hand.
```ts
test("a correct hello receives load", async () => { /* stub posts hello{runtime:1,afm:"0.11",canary:[{name:"s",ok:true}]}; assert a load message was posted with the module buffer */ });
test("a wrong runtime never receives load", () => { /* hello{runtime:2,...}; assert no load posted and onError('load',...) called */ });
test("a failed canary never receives load", () => { /* canary:[{name:"eval",ok:false}]; assert no load, onError called */ });
test("an error in the render phase ends the frame and surfaces the message", () => { /* post error{phase:"render",message:"boom"}; assert onError('render','boom') + dispose */ });
test("initialize that never completes times out and ends the frame", () => { /* load, then advance past LOAD_TIMEOUTS_MS.initialize with no loaded; assert onError + dispose */ });
test("an oversized guest message counts as a violation and three dispose the frame", () => { /* post 3 >1MiB messages in <10s; assert dispose + onError */ });
test("missed pings end the frame as not responding", () => { /* advance fake timers past 3 intervals with no pong; assert onError('runtime','Not responding') + dispose */ });
test("dispose tears down listeners and timers", () => { /* call handle.dispose(); assert dispose posted and no further timer fires */ });
```
Use `vi.useFakeTimers()` for ping/violation windows.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/host.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `frame.ts` and `host.ts`**

Add AGPL headers. The parent must ignore its own `securitypolicyviolation` events (the spike's eval-probe oddity): `host.ts` never treats a parent-document violation as the frame's `csp` message — it only reads `csp` messages that arrive on the port.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/host.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/frame.ts src/lib/plugins/host.ts src/lib/plugins/host.test.ts
git commit -m "feat(plugins): frame host handshake, budgets, ping and dispose"
```

---

### Task 5: Registry, `PluginRenderer`, platform gate, WidgetCard dispatch

**Files:**
- Create: `src/lib/plugins/registry.ts` (zustand store + resolve)
- Create: `src/lib/plugins/platform.ts` (`isPluginHostPlatform()`)
- Create: `src/components/renderers/PluginRenderer.tsx`
- Test: `src/lib/plugins/registry.test.ts`, `src/components/renderers/PluginRenderer.test.tsx`
- Modify: `src/components/WidgetCard.tsx` (dispatch before the `default:` case at line ~1552)
- Modify: `src/lib/types.ts` (add `DashboardCard.plugin?: { config?: Record<string, unknown>; state?: unknown }` — read-only here; its write path and persistence land in Task 10)

**Interfaces:**
- Consumes: `host.ts`, `frame.ts` (Task 4); `useResolvedTheme` (`src/hooks/useResolvedTheme.ts`); `applyCardParams` (`src/stores/dashboardStore.ts`).
- Produces:
  - `registry.ts`: `ResolvedPluginWidget = { plugin: InstalledPlugin; widget: PluginWidgetDef }`; `usePluginRegistryStore` holding `plugins: InstalledPlugin[]` and a derived `vizHandlers: Record<type, {pluginId, widgetId}>`; `getPluginVizTypes(): Set<string>`; `resolvePluginType(type: string | undefined): ResolvedPluginWidget | null`; `setInstalled(plugins: InstalledPlugin[])`. (`InstalledPlugin`/`PluginWidgetDef` land fully in Task 6; Task 5 defines the minimal shape it needs: `{ id, version, entry, files, widgets: [{ id, handles: [{type}], permissions, settings?, model?, grid }] }` and refines in Task 6.)
  - `traits.ts` (new, in `src/lib/plugins/`): `buildTraitState(widget: PluginWidgetDef, base: { data, params, theme, config, state, capabilities }): { state: Record<string, unknown>; writable: string[] }` — applies the widget's `model.traits` bindings: a binding `{ bind: "param:x", access }` maps the module's trait name to `params.x`; `config:k` to `config.k`; a bare name (`data`, `theme`, …) to that base trait; `writable` lists the module trait names whose `access === "readwrite"` (only `params`, `param:*`, `state`, `config`, `config:*` may be writable). With no `model.traits`, the base six traits (`data`, `params`, `theme`, `config`, `state`, `capabilities`) pass through unbound.
  - `platform.ts`: `isPluginHostPlatform(): boolean` = `isTauri() && import.meta.env.TAURI_ENV_PLATFORM !== "ios" && !== "android"` (exported; the one shared helper).
  - `PluginRenderer.tsx`: `export function PluginRenderer({ widget, data, card, resolved }: { widget: WidgetDef; data: unknown; card: DashboardCard; resolved: ResolvedPluginWidget })`. Off-platform → `<p className="empty-state">This widget type is not available here.</p>`. On-platform → an `<iframe className="widget-frame" sandbox={FRAME_SANDBOX} src={pluginFrameSrc()} referrerPolicy="no-referrer">`; on frame ready, `startPluginHost(frame.contentWindow, …)` seeded by `buildTraitState(resolved.widget, { data, params: card.params, theme: { mode }, config: card.plugin?.config ?? {}, state: card.plugin?.state, capabilities })`; module + styles come from `loadBundle(resolved.plugin)` (Task 7; until then injected via prop for the test). `useEffect` cleanup calls `handle.dispose()`. Pushes `data`/`theme` on change; writes to `params` via `applyCardParams` (echoed back to the module). Writes to `state`/`config` are wired in Task 10.
- Dispatch in WidgetCard: just before `default:`, `const plugin = resolvePluginType(type); if (plugin) return <PluginRenderer widget={widget!} data={data} card={card} resolved={plugin} />;`. Keep `RawJsonView` as the `default:` for types no plugin handles (unchanged behaviour).

- [ ] **Step 1: Write the failing tests**

`registry.test.ts`: `resolvePluginType` returns a handler for an installed type and `null` for an unknown one; `getPluginVizTypes` reflects `setInstalled`. `buildTraitState` maps a `param:filter` binding to `params.filter` and marks a `readwrite` binding writable; with no `model.traits` the six base traits pass through.
`PluginRenderer.test.tsx` (jsdom): off-platform (mock `isPluginHostPlatform → false`) renders the plain message and **no** iframe; on-platform renders an iframe whose `src` is `pluginFrameSrc()` and whose `sandbox` lacks `allow-same-origin`; given an injected module, after a simulated `ws-shell-ready` + valid `hello`, a `load` is posted (reuse the Task 4 stub).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/registry.test.ts src/components/renderers/PluginRenderer.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add AGPL headers. For the dispatch edit, mirror the existing early-return/case style in `WidgetCard.tsx`.

- [ ] **Step 4: Run the renderer tests and the WidgetCard suite**

Run: `pnpm test:run src/lib/plugins/registry.test.ts src/components/renderers/PluginRenderer.test.tsx src/components/WidgetCard.test.tsx`
Expected: PASS (and WidgetCard's existing tests still pass — the default path is unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/registry.ts src/lib/plugins/traits.ts src/lib/plugins/platform.ts src/components/renderers/PluginRenderer.tsx src/lib/plugins/registry.test.ts src/components/renderers/PluginRenderer.test.tsx src/components/WidgetCard.tsx src/lib/types.ts
git commit -m "feat(plugins): PluginRenderer, registry, trait binding and WidgetCard dispatch"
```

---

### Task 6: Manifest reader and validator

**Files:**
- Create: `src/lib/plugins/manifest.ts`
- Test: `src/lib/plugins/manifest.test.ts`

**Interfaces:**
- Consumes: `RENDERED_TYPES` (`src/lib/widgetTypes.ts`) to reject a viz type that collides with a built-in.
- Produces:
  - Types: `InstalledPlugin = { id; version; name; description; entry: { module: string; styles: string[] }; files: Record<string, { size: number; sha256: string }>; digest: string; csp: Record<string, string[]>; widgets: PluginWidgetDef[] }`; `PluginWidgetDef = { id; name; description; category?; handles: { type: string }[]; permissions: string[]; settings?: { schema: SettingsSchema; defaults: Record<string, unknown> }; model?: { traits: Record<string, { bind: string; access: "read"|"readwrite" }> }; params: unknown[]; grid: { w; h; minW?; minH? }; exports?: never }`; `SettingsSchema = { properties: Record<string, { type?: "string"|"number"|"integer"|"boolean"; enum?: (string|number|boolean)[]; title?; description?; default?; minimum?; maximum? }>; required?: string[] }`.
  - `readManifest(json: unknown, fallbackVersion?: string): { ok: true; plugin: Omit<InstalledPlugin,"files"|"digest"> } | { ok: false; errors: string[] }`. Validates: `manifestVersion === 1`; `host.api === 1`; `host.afm === "0.11"`; `id` matches `/^[a-z][a-z0-9-]{1,47}$/`; `version` = `json.version` if present else `fallbackVersion`, and matches `/^\d+\.\d+\.\d+$/`; reads `contributes.widgets[]` (note: the manifest nests widgets under `contributes`, unlike upstream's derived `AvailablePlugin`); each widget's `handles[].type` matches the viz pattern `/^[a-z][a-z0-9-]{0,47}$/` and is **not** in `RENDERED_TYPES`; rejects an unknown top-level key (manifest is closed). It does not accept `signatures` (block).

- [ ] **Step 1: Write the failing tests**

Fixture = the acceptance `plugin.json` (`.../scratchpad/plug/plugin.json`, the `plotly-charts` manifest).
```ts
test("accepts the plotly-charts manifest", () => { expect(readManifest(plotlyManifest, "0.1.0").ok).toBe(true); });
test("rejects manifestVersion 2", () => { expect(readManifest({ ...m, manifestVersion: 2 }).ok).toBe(false); });
test("rejects host.api 2", () => { ... });
test("rejects host.afm 0.10", () => { ... });
test("rejects a bad id", () => { readManifest({ ...m, id: "Bad_Id" }) → false; });
test("rejects a missing version with no fallback", () => { expect(readManifest(mNoVersion).ok).toBe(false); });
test("rejects a handle type that collides with a built-in (chart)", () => { ... → false; });
test("rejects an unknown top-level key", () => { ... → false; });
test("rejects a manifest carrying signatures", () => { ... → false; });
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/manifest.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `manifest.ts`**

Hand-written, no zod. AGPL header. Refine `InstalledPlugin`/`PluginWidgetDef` imported by `registry.ts` (Task 5) to match.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/manifest.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/manifest.ts src/lib/plugins/manifest.test.ts
git commit -m "feat(plugins): manifest reader and validation"
```

---

### Task 7: Packages — install, list, remove, digest verification, bundle load

**Files:**
- Create: `src/lib/plugins/packages.ts`
- Test: `src/lib/plugins/packages.test.ts`
- Modify: `src/lib/plugins/registry.ts` (populate the store from installed packages; call on startup)
- Modify: the app's startup/init (wherever stores are seeded — e.g. `src/App.tsx` or the dashboard init) to call `refreshInstalledPlugins()` once.

**Interfaces:**
- Consumes: `@tauri-apps/plugin-fs` (`readDir`, `readFile`, `writeFile`, `mkdir`, `remove`), `@tauri-apps/api/path` (`appDataDir`, `join`), `@tauri-apps/plugin-dialog` (`open({ directory: true })`); `readManifest` (Task 6); `sha256Hex`; `setInstalled` (Task 5). `$APPDATA` is already in the fs capability scope (`src-tauri/capabilities/default.json`: `fs:allow-appdata-read-recursive` / `-write-recursive` + `fs:scope` `$APPDATA`/`$APPDATA/**`) — **no capability change needed**.
- Produces:
  - `installPackageFromFolder(dir: string): Promise<InstalledPlugin>` — reads `plugin.json`, `readManifest(json, basename(dir))`, hashes every file (SHA-256), copies the tree to `<appData>/plugins/<id>/<version>/`, records `files` (`{size, sha256}` per relative path) and `digest` (`sha256-<base64>` over a stable manifest-of-files), returns the `InstalledPlugin`. Refuses symlinks and a version directory that already exists.
  - `listInstalledPlugins(): Promise<InstalledPlugin[]>` — scans `<appData>/plugins/*/*/`, re-reads each manifest + recorded `files`.
  - `removePlugin(id: string, version: string): Promise<void>` — `remove` the version dir (least-destructive; the whole id dir only when empty).
  - `loadBundle(plugin: InstalledPlugin): Promise<{ entry: ArrayBuffer; styles: string[] }>` and `loadAsset(plugin, path): Promise<ArrayBuffer>` — read the file, re-hash, throw `BundleIntegrityError(path, expected, actual)` on size or sha mismatch (port upstream `bundle.ts`).
  - `refreshInstalledPlugins(): Promise<void>` — `setInstalled(await listInstalledPlugins())`.

- [ ] **Step 1: Write the failing tests (mock fs)**

Mock `@tauri-apps/plugin-fs` and `@tauri-apps/api/path` with an in-memory tree.
```ts
test("install copies the tree and records per-file sha256", async () => { /* assert files map + digest present */ });
test("loadBundle returns the entry bytes and decoded styles", async () => { ... });
test("loadBundle throws BundleIntegrityError when a file was tampered", async () => { /* flip one byte → expect throw */ });
test("remove deletes the version directory", async () => { ... });
test("install refuses a manifest the reader rejects", async () => { ... });
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/packages.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `packages.ts`; wire `refreshInstalledPlugins` at startup**

AGPL header. `PluginRenderer` (Task 5) switches from the injected module to `loadBundle(resolved.plugin)`.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/packages.test.ts src/lib/plugins/registry.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/packages.ts src/lib/plugins/packages.test.ts src/lib/plugins/registry.ts src/App.tsx
git commit -m "feat(plugins): install, verify and load plugin packages from the app data folder"
```

---

### Task 8: `normalizeWidgets` keeps the raw `data.<type>` block for plugin types

**Files:**
- Modify: `src/lib/widgetsJson.ts` (`normalizeWidgets`, the pushed `WidgetDef` around lines 625–674)
- Modify: `src/lib/types.ts` (add `pluginData?: Record<string, unknown>` to `WidgetDef`)
- Test: `src/lib/widgetsJson.test.ts` (add cases)

**Interfaces:**
- Consumes: `getPluginVizTypes()` (Task 5) — the dynamic equivalent of the AG Grid adapter's static `AG_GRID_TYPES` set.
- Produces: a `WidgetDef.pluginData` field holding the raw `data` block when the widget's type is a plugin viz type; `undefined` otherwise. `PluginRenderer` reads `widget.pluginData` (the raw `data.<type>` payload) in addition to the fetched `data` so the card keeps what the plugin needs.

- [ ] **Step 1: Write the failing tests**

Mirror the AG Grid adapter precedent (v5 worktree `src/lib/widgetsJson.ts:639`).
```ts
test("keeps the raw data block for a plugin-handled type", () => {
  // seed the registry so getPluginVizTypes() has "plotly"
  const { widgets } = normalizeWidgets([{ id, type: "plotly", data: { plotly: { figure: {} }, dataKey: "plotly.figure" } }], "b1");
  expect(widgets[0].pluginData).toEqual({ plotly: { figure: {} }, dataKey: "plotly.figure" });
});
test("a non-plugin widget gets no pluginData", () => { expect(normalizeWidgets([{ id, type: "table", data: { table: {} } }], "b1").widgets[0].pluginData).toBeUndefined(); });
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/widgetsJson.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

One gated line in the pushed object: `pluginData: getPluginVizTypes().has(str(w.type, "")) ? data : undefined,` and the optional field on `WidgetDef`. Mirror the `udfChart` / `agGridData` gate exactly; do not touch any other extraction. "What is ACCEPTED is deliberately unchanged" for every existing type.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/widgetsJson.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/widgetsJson.ts src/lib/types.ts src/lib/widgetsJson.test.ts
git commit -m "feat(plugins): keep the raw data.<type> block for plugin-handled types"
```

---

### Task 9: Command dispatch — capabilities + the five commands + `unavailable`

**Files:**
- Create: `src/lib/plugins/commands.ts`
- Test: `src/lib/plugins/commands.test.ts`
- Modify: `src/components/renderers/PluginRenderer.tsx` (wire `onInvoke` to the dispatcher; feed the `capabilities` trait)

**Interfaces:**
- Consumes: `loadAsset` (Task 7); `@tauri-apps/plugin-opener` (open-link, through the existing opener — mirror `src/components/renderers/openLinkExternally.ts`); `saveBinaryFile`/`saveTextFile` (`src/lib/saveTextFile.ts`) for download; a notify surface (the app's existing toast/notice path — reuse what `menuAction` logging/notices use); clipboard via the browser API already used in the app.
- Produces: `dispatchCommand(ctx: CommandContext, name: string, msg: unknown, buffers?: ArrayBuffer[]): Promise<{ value: unknown; buffers?: ArrayBuffer[] }>`. Implements exactly five: `core:asset:read` (`{path}` under `assets/` → `{path,size}` + the file buffer, via `loadAsset`; bad path → `CommandError("invalid_args")`, missing file → `out_of_scope`), `core:ui:notify` (`{level,text}`, ≤ `MAX_NOTIFY_LENGTH`, `NOTIFY_RATE`-limited, labelled with the plugin name), `core:ui:open-link` (`{url}`, only `LINK_PROTOCOLS`, user-confirmed via the opener), `core:clipboard:write` (`{text}`, ≤ `MAX_CLIPBOARD_BYTES`), `core:download:save` (`{filename,mime}` + first buffer, cleaned filename, ≤ `MAX_EXPORT_BYTES`). **Every other command** rejects with `CommandError("unavailable", …)`. The `capabilities` trait advertises exactly the five, so a module degrades gracefully; the card stays alive when a module calls an unavailable command.

- [ ] **Step 1: Write the failing tests**

```ts
test("core:ui:notify over 500 chars is invalid_args", async () => { ... });
test("core:ui:open-link refuses a non-https/mailto url", async () => { ... });
test("core:asset:read of a non-assets path is invalid_args", async () => { ... });
test("an unknown command rejects with unavailable", async () => {
  await expect(dispatchCommand(ctx, "core:proxy:call", {})).rejects.toMatchObject({ code: "unavailable" });
});
test("capabilities lists exactly the five implemented commands", () => { expect(capabilitiesTrait()).toEqual([...the five]); });
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/commands.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `commands.ts`; wire into `PluginRenderer`**

AGPL header. Open-link and download are **explicit-permission** user actions — route through the app's existing opener/save paths (which already prompt), never a raw API.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/commands.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/commands.ts src/lib/plugins/commands.test.ts src/components/renderers/PluginRenderer.tsx
git commit -m "feat(plugins): host command dispatch with graceful unavailable"
```

---

### Task 10: Settings translator + per-card `config`/`state` persistence + settings form

**Files:**
- Create: `src/lib/plugins/settingsTranslate.ts`
- Create: `src/components/renderers/PluginSettingsForm.tsx`
- Test: `src/lib/plugins/settingsTranslate.test.ts`, `src/stores/dashboardStore.plugin.test.ts`
- Modify: `src/stores/dashboardStore.ts` (`CardFieldPatch` gains `plugin`; `patchCardField` handles it; enforces `MAX_CONFIG_BYTES`/`MAX_STATE_BYTES`, refusing an oversized write and keeping the previous value)
- Modify: `src/lib/dashboardsFile.ts` (persist the `plugin` field in `StoredCard`/`persistedCard` so it survives save/reload)
- Modify: `src/components/renderers/PluginRenderer.tsx` (wire the module's `state`/`config` writes — `onWrite` → `patchCardField(card.id, "plugin", …)`, with a refused/oversized write echoed back to the module as the previous value)

(The `DashboardCard.plugin?: { config?; state? }` type field was added read-only in Task 5; this task adds its write path and persistence.)

**Interfaces:**
- Consumes: `parseSettingsDescription` (`src/lib/settingsForm.ts`) — the `{ version, fields }` parser; its `SettingsField` discriminator is a plain `type` string (`"text"|"number"|"boolean"|"select"`), a select needs `options: { value; label }[]` and the field `value` **must deep-equal one option's value**. `patchCardField` (`src/stores/dashboardStore.ts`, immediate save, no debounce).
- Produces:
  - `pluginSettingsToForm(schema: SettingsSchema, defaults: Record<string, unknown>, config: Record<string, unknown>): unknown` — returns the raw object `parseSettingsDescription` consumes: `{ version: 1, title?, description?, fields: [...] }`. Mapping: `type "string"` → `text`; `"integer"`/`"number"` → `number` (`minimum`→`min`, `maximum`→`max`); `enum` → `select` with `options = enum.map(v => ({ value: v, label: String(v) }))`; `title`→`label`; `description`→`help`; each field's `value` = `config[key] ?? defaults[key] ?? schema default`, and for a select that value is coerced to one of the enum values. Values enforce `MAX_CONFIG_BYTES`.
  - `PluginSettingsForm.tsx`: reads `card.plugin?.config`, renders via `parseSettingsDescription(pluginSettingsToForm(...))` and the same field controls `SettingsForm.tsx` uses (reuse its field rendering; export the field row from `SettingsForm.tsx` if it is not already, or mirror its three control types), and on change writes `patchCardField(card.id, "plugin", { config: next })`. A write over `MAX_CONFIG_BYTES`/`MAX_STATE_BYTES` is refused and the previous value is kept (the echo path — see Review Focus).

- [ ] **Step 1: Write the failing tests**

```ts
test("string → text, integer → number, enum → select", () => {
  const form = pluginSettingsToForm({ properties: { name: { type: "string", default: "x" }, n: { type: "integer", minimum: 0, maximum: 9 }, mode: { enum: ["a","b"] } } }, {}, { mode: "b" });
  const parsed = parseSettingsDescription(form);
  expect(parsed.ok).toBe(true);
  // name→text value "x"; n→number min 0 max 9; mode→select value "b" ∈ options
});
test("config overrides defaults overrides schema default", () => { ... });
test("a select value is always one of its options", () => { ... });
```
`dashboardStore.plugin.test.ts`: `patchCardField(id, "plugin", {config})` round-trips through the store and `persistedCard`, and a reload keeps it; a `config` over `MAX_CONFIG_BYTES` is refused (previous value kept).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/settingsTranslate.test.ts src/stores/dashboardStore.plugin.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

AGPL headers. Keep the `plugin` field additions minimal and typed (mirror how `news`/`video` are added to `DashboardCard`, `CardFieldPatch`, and the persisted serializer — verify all three serializers so the field is not stripped on save or apps.json round-trip).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/settingsTranslate.test.ts src/stores/dashboardStore.plugin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/settingsTranslate.ts src/components/renderers/PluginSettingsForm.tsx src/components/renderers/PluginRenderer.tsx src/stores/dashboardStore.ts src/lib/dashboardsFile.ts src/lib/plugins/settingsTranslate.test.ts src/stores/dashboardStore.plugin.test.ts
git commit -m "feat(plugins): settings translator and per-card config/state"
```

---

### Task 11: Exports into the card's Export menu

**Files:**
- Modify: `src/components/WidgetCard.tsx` (the Export submenu ~line 1903 and `runExport` ~line 985)
- Create: `src/lib/plugins/exports.ts` (glue: ask the live frame for options, run one, get bytes)
- Test: `src/lib/plugins/exports.test.ts`

**Interfaces:**
- Consumes: `PluginHostHandle.callExport` (Task 4) for `exportOptions`/`exportData`; `saveTextFile`/`saveBinaryFile` (`src/lib/saveTextFile.ts`); `exportFilename` (`src/lib/export.ts`). The live host handle for the card's frame (shared from `PluginRenderer` via a small per-card registry or context).
- Produces: `pluginExportEntries(handle): Promise<ExportOption[]>` and `runPluginExport(handle, option, name, params): Promise<boolean>` — `exportData` returns a string/ArrayBuffer/Blob; save via text or binary per the option's `mime`/`extension`, filename via `exportFilename`. Entries appear only when the widget has `core:export:provide` and the module provides both members; capped at `MAX_EXPORT_OPTIONS`, bytes ≤ `MAX_EXPORT_BYTES`.

- [ ] **Step 1: Write the failing tests**

```ts
test("pluginExportEntries returns the module's options", async () => { /* stub callExport('exportOptions') → [{id,label,extension,mime}] */ });
test("runPluginExport saves the bytes exportData returns", async () => { /* stub exportData → 'a,b\n1,2'; assert saveTextFile called with it */ });
test("no entries when the widget lacks core:export:provide", async () => { ... });
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/plugins/exports.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

AGPL header. In `WidgetCard.tsx`, when the card is a plugin card with a live handle, add the plugin's options to the Export submenu alongside the existing csv/json/xlsx (do not remove or weaken the existing entries); `runExport` routes a plugin option to `runPluginExport`.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/plugins/exports.test.ts src/components/WidgetCard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/exports.ts src/lib/plugins/exports.test.ts src/components/WidgetCard.tsx
git commit -m "feat(plugins): plugin exports in the card Export menu"
```

---

### Task 12: Install/remove UI in Settings

**Files:**
- Create: `src/components/dialogs/settings/PluginsSection.tsx`
- Modify: `src/components/dialogs/SettingsDialog.tsx` (add a fixed "Plugins" tab to `TABS`, lines 53–59, rendered before Logs)
- Test: `src/components/dialogs/settings/PluginsSection.test.tsx`

**Interfaces:**
- Consumes: `open({ directory: true })` (`@tauri-apps/plugin-dialog`, already imported in `SettingsDialog.tsx:6`); `installPackageFromFolder`, `listInstalledPlugins`, `removePlugin`, `refreshInstalledPlugins` (Task 7).
- Produces: an app-wide section listing installed plugins (id, version, name, the types they handle) with an "Install from folder…" button (folder picker → install → refresh) and a "Remove" per entry (confirm first; `removePlugin` then refresh). Install surfaces the manifest reader's rejection reasons inline.

- [ ] **Step 1: Write the failing test**

```tsx
test("lists installed plugins and removes one", async () => { /* mock listInstalledPlugins → one; click Remove → confirm → removePlugin called + list refreshes */ });
test("install from folder calls installPackageFromFolder with the picked dir", async () => { /* mock open → '/pkg'; click Install → assert called */ });
test("a rejected manifest shows its reason", async () => { ... });
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test:run src/components/dialogs/settings/PluginsSection.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

AGPL headers. Keep the section's look consistent with existing settings sections; the install action is explicit (a button), not automatic.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm test:run src/components/dialogs/settings/PluginsSection.test.tsx src/components/dialogs/SettingsDialog.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/dialogs/settings/PluginsSection.tsx src/components/dialogs/SettingsDialog.tsx src/components/dialogs/settings/PluginsSection.test.tsx
git commit -m "feat(plugins): install and remove plugins in Settings"
```

---

### Task 13: Whole-change verification and manual Plotly acceptance

**Files:** none changed (verification only; fix-ups land in their owning task's file if something fails).

- [ ] **Step 1: Run the full automated gate**

Run: `pnpm typecheck && pnpm lint && pnpm test:run && bash scripts/header-check.sh && bash scripts/scrub-check.sh`
Expected: all pass. (`pnpm notices:check` is a **pre-existing** clean-checkout failure unrelated to this work — note it; do not try to "fix" it here.)

- [ ] **Step 2: Build the packaged desktop app once**

Run: `pnpm tauri:build` (the **only** full build in this plan). Keep output inside the checkout (`src-tauri/target`). Expected: a successful macOS build.

- [ ] **Step 3: Manual acceptance — build the upstream Plotly example plugin**

**This step downloads and installs upstream npm dependencies; get the user's go-ahead before running it.** Copy the upstream `plotly-charts` example (`.../scratchpad/plug/`, or `gh api repos/finos-labs/finos-workspace/contents/docs/examples/plotly-charts` raw) into a **new empty directory outside this repo** (e.g. `~/Developer/_builds/finos-plotly-example/`), run its own `npm install` and build there, producing a package folder with `plugin.json` + `entry.js` (+ `entry.css`). Confirm the built `plugin.json` carries a `version` (or install from its `<version>/` directory so the folder name supplies it).

- [ ] **Step 4: Manual acceptance — run the checklist in the packaged app**

In the built app: install the plugin from its folder (Settings ▸ Plugins). Add/point a backend widget of type `plotly` whose endpoint returns a Plotly figure JSON. Confirm: (a) the card draws the figure; (b) a light/dark switch re-themes it without reloading; (c) its figure exports from the card's Export menu; (d) a plugin that calls an unavailable command shows its own degraded state and the card stays alive; (e) a digest mismatch (hand-edit one installed byte) refuses to load with a card message; (f) on the web build (`pnpm build:web` / `pnpm web:serve`) the same card shows the plain "not available here" message.

- [ ] **Step 5: Request code review**

REQUIRED SUB-SKILL: Use superpowers:requesting-code-review for a whole-branch review before merge.

---
