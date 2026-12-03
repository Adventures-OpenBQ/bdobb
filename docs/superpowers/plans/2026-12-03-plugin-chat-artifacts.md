# Plugin-drawn chat artifacts (Rita's Art's Charts snapshots) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When Rita returns an `arts_chart_snapshot` artifact in a BDOBB chat, show its PNG inline by mounting the installed Art's Charts widget's frame, via one general plugin extension point — with no Art's Charts knowledge in the base app.

**Architecture:** The host (bdobb) gains a `contributes.artifacts` manifest entry (`{ type, widget }`), a registry resolver `resolvePluginArtifact(type)`, a fixed-shape binary read in `core:backend:call` for `charts/<uuid>/snapshots/<uuid>.png`, and an `ArtifactView` branch that mounts the resolved widget's frame (reusing `PluginRenderer` with a stand-in card) between the built-in types and the JSON fallback. The widget (arts-charts-openbq) adds a second, handle-less `arts_chart_snapshot` widget whose `render` branch mounts the existing `ArtsChartsSnapshot` with a host whose `chartsFetch` adapts `core:backend:call`.

**Tech Stack:** TypeScript, React, Vitest, pnpm (host, AGPL-3.0-only) and TypeScript/React/Vitest + a Python packager (widget, BUSL-1.1).

**Spec:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts/docs/superpowers/specs/2026-12-03-plugin-chat-artifacts-design.md`

## Global Constraints

- **Two repos, both local, deps installed. Every task names its repo and uses absolute paths.**
  - Host: `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`, branch `claude/main-arts-charts-widget`. Tests: `pnpm exec vitest run <path>`; typecheck: `pnpm typecheck`.
  - Widget: `/Users/artcashin/Developer/arts-charts-optional-plugin`, branch `codex/optional-arts-charts-plugin`. Commands: `pnpm --dir client test <path>`, `pnpm --dir client typecheck`, `pnpm --dir client build:plugin`.
- **Licensing:** host files carry the AGPL-3.0-only header already in every file there; widget files carry `SPDX-License-Identifier: BUSL-1.1`. No file crosses between repos.
- **Artifact type regex:** `^[a-z][a-z0-9_-]{0,47}$` (underscores allowed, unlike widget `handles` types which use `^[a-z][a-z0-9-]{0,47}$`).
- **Built-in artifact types (refused as plugin artifact types):** `markdown`, `text`, `table`, `chart`, `html`, `tool-error`.
- **The schema the base app names, once only (host fallback line):** `arts-chart-snapshot/1`.
- **PNG read:** fixed path shape `charts/<uuid>/snapshots/<uuid>.png`, no parameters; only `image/png` accepted; capped at 16 MiB; host attaches the connection credential, the frame never sees it; no new permission (the widget already holds `core:backend:call`).
- **Widget version becomes `1.1.0`.** The 1.0.0 ZIP and its hash stay valid. Keep the dashboard widget first in `contributes.widgets` (entry.tsx reads `widgets[0].params`).
- **Platform:** plugin-drawn artifacts only where `isPluginHostPlatform()` is true (desktop, iPad). Web preview and Android keep the fallback.
- **Commits:** one per task, never pushed. Host commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`; widget commit messages end with the same line. Do not push, tag or publish.
- **Spec note carried into the build (point 4 vs point 5):** with the component mounted unchanged, "no connected backend" surfaces through `core:backend:call`'s `unavailable` error, which point 5 makes identical to any other failure — so the chat frame renders the component's **failed/Retry** state, not its **not connected** state. The "not connected" state (host `chartsFetch` undefined) stays reachable and tested only inside the widget's own component test. Implement per point 5; the discrepancy with point 4's wording is flagged, not silently resolved.

## Review Focus

- **Hostile artifact `content` (any MCP server can emit one).** A `content` carrying extra fields (`url`, `link`) or a non-uuid id must fetch nothing and steer no credentialed request; the host passes `content` verbatim and builds no request from it. Test in Task 6 (widget `snapshotOf`/entry: a `content` with a `url` field triggers no invoke) and Task 5 (host passes `artifact.content` unchanged as the `data` trait).
- **Snapshot path with parameters.** `core:backend:call` on `charts/<uuid>/snapshots/<uuid>.png` with any `params` must be `invalid_args`, not a silent credentialed fetch. Test in Task 4.
- **Malformed/`..`/query snapshot path.** A path that is not exactly the fixed uuid shape (`..`, a query string, uppercase) must be `out_of_scope`. Test in Task 4.
- **Non-PNG or oversize (>16 MiB) response.** Must become the `unavailable` error (frame shows failed/Retry), never a shown non-image or an unbounded read. Test in Task 4.
- **Plugin installed but platform has no plugin host (web/Android).** Must show the install-hint fallback, not a broken frame or a crash. Test in Task 5.

---

## Task 1: Carry the v12 capture fixture (host)

**Repo:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

Carries BDOBB commit `4d65a2a9` (captured Rita `snapshot_chart` stream fixture, its chat-store test, the fake model script, and the gated capture test). Commit `9289556e` is NOT carried (this design replaces it). The cherry-pick applies cleanly: all three added files are absent on HEAD and the one modified file (`src/stores/chatStore.test.ts`) applies with only a +5-line offset (verified with `git diff 4d65a2a9^ 4d65a2a9 | git apply --check`).

**Files (added by the cherry-pick):**
- Create: `scripts/fake-rita-model.mjs`
- Modify: `src/stores/chatStore.test.ts` (one added case, ~24 lines)
- Create: `src/test/fixtures/rita-arts-snapshot-stream.sse`
- Create: `src/test/integration/rita-arts-snapshot-capture.test.ts`

- [ ] **Step 1: Apply the commit without committing**

Run: `git -C /Users/artcashin/Developer/openbq-bdobb-main-arts-charts cherry-pick -n 4d65a2a9`
Expected: clean application, no conflict markers.

- [ ] **Step 2: Run the carried chat-store test**

Run: `pnpm exec vitest run src/stores/chatStore.test.ts`
Expected: PASS (the added case proves a real `snapshot_chart` turn yields the artifact pass-through).

- [ ] **Step 3: Confirm the capture test is gated (skipped without env vars)**

Run: `pnpm exec vitest run src/test/integration/rita-arts-snapshot-capture.test.ts`
Expected: the capture test is skipped (it runs only with `RITA_CAPTURE_URL` and `ARTS_CHARTS_CAPTURE_URL` set); the file reports no failures.

- [ ] **Step 4: Commit**

```bash
git add scripts/fake-rita-model.mjs src/stores/chatStore.test.ts src/test/fixtures/rita-arts-snapshot-stream.sse src/test/integration/rita-arts-snapshot-capture.test.ts
git commit -m "feat(v12): carry the pinned Rita snapshot_chart capture fixture (part 3)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 2: Manifest — `contributes.artifacts` (host)

**Repo:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/lib/plugins/manifest.ts`
- Test: `src/lib/plugins/manifest.test.ts`

**Interfaces:**
- Produces:
  - `export type PluginArtifactDef = { type: string; widget: string }`
  - `export const BUILTIN_ARTIFACT_TYPES: ReadonlySet<string>` = `{ markdown, text, table, chart, html, tool-error }`
  - `InstalledPlugin` and the `readManifest` success `plugin` gain `artifacts: PluginArtifactDef[]` (empty when the key is absent).
- Consumes: nothing new.

- [ ] **Step 1: Write the failing tests** in `src/lib/plugins/manifest.test.ts`

Build on the existing `m`/`withHandle` helpers. Add a helper `withArtifacts = (arr) => ({ ...m, contributes: { ...m.contributes, artifacts: arr } })`.

```ts
test("accepts contributes.artifacts mapping a type to a declared widget", () => {
  const r = readManifest(withArtifacts([{ type: "arts_chart_snapshot", widget: m.contributes.widgets[0].id }]), "0.1.0");
  expect(r.ok).toBe(true);
  if (r.ok) expect(r.plugin.artifacts).toEqual([{ type: "arts_chart_snapshot", widget: m.contributes.widgets[0].id }]);
});
test("a manifest with no artifacts key yields an empty artifacts list", () => {
  const r = readManifest(plotlyManifest, "0.1.0");
  if (r.ok) expect(r.plugin.artifacts).toEqual([]);
});
test("refuses a built-in artifact type, a duplicate type, and an unknown widget id", () => {
  const wid = m.contributes.widgets[0].id;
  expect(readManifest(withArtifacts([{ type: "chart", widget: wid }]), "0.1.0").ok).toBe(false);
  expect(readManifest(withArtifacts([{ type: "tool-error", widget: wid }]), "0.1.0").ok).toBe(false);
  expect(readManifest(withArtifacts([{ type: "a", widget: wid }, { type: "a", widget: wid }]), "0.1.0").ok).toBe(false);
  expect(readManifest(withArtifacts([{ type: "a", widget: "no-such-widget" }]), "0.1.0").ok).toBe(false);
});
test("refuses an artifact type that breaks the pattern", () => {
  const wid = m.contributes.widgets[0].id;
  expect(readManifest(withArtifacts([{ type: "Bad Type", widget: wid }]), "0.1.0").ok).toBe(false);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/lib/plugins/manifest.test.ts`
Expected: FAIL (`r.plugin.artifacts` undefined; refusals not yet enforced).

- [ ] **Step 3: Implement in `src/lib/plugins/manifest.ts`**

- Add `PluginArtifactDef`, add `artifacts: PluginArtifactDef[]` to `PluginWidgetDef`'s sibling types (`InstalledPlugin` and the `ManifestResult.ok.plugin` `Omit`).
- Add `const ARTIFACT_TYPE = /^[a-z][a-z0-9_-]{0,47}$/;` and `export const BUILTIN_ARTIFACT_TYPES = new Set(["markdown","text","table","chart","html","tool-error"]);`.
- In the `contributes` block, after widgets (and after `seen`/`widgets` are built), parse `c.artifacts` when present: it must be an array; each item an object with `type` matching `ARTIFACT_TYPE` and not in `BUILTIN_ARTIFACT_TYPES`, a `widget` string naming an id present in the parsed `widgets`, no duplicate `type`. Collect errors in the same `errs` string list (one readable message each), matching the file's style.
- Return `artifacts` (default `[]`) on the success `plugin`.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run src/lib/plugins/manifest.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/manifest.ts src/lib/plugins/manifest.test.ts
git commit -m "feat(plugins): read contributes.artifacts into the manifest

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 3: Registry — `resolvePluginArtifact` and backend picker (host)

**Repo:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/lib/plugins/registry.ts`
- Test: `src/lib/plugins/registry.test.ts`

**Interfaces:**
- Consumes: `InstalledPlugin`, `PluginArtifactDef`, `ResolvedPluginWidget` (Task 2).
- Produces:
  - `RegistryState` gains `artifactHandlers: Record<string, { pluginId: string; widgetId: string }>`, filled in `setInstalled` the same way `vizHandlers` is (first installed plugin wins per type).
  - `export function resolvePluginArtifact(type: string | undefined): ResolvedPluginWidget | null`
  - `export function pluginArtifactBackendId(plugin: InstalledPlugin, widgets: readonly { type: string; backendId: string }[]): string | undefined` — the `backendId` of the first `widgets` entry whose `type` is one of `plugin`'s handle types (`plugin.widgets.flatMap(w => w.handles.map(h => h.type))`), else `undefined`.

- [ ] **Step 1: Write the failing tests** in `src/lib/plugins/registry.test.ts`

Extend the existing `widget`/`plugin` factories (give the snapshot a handle-less widget and the plugin an `artifacts` entry).

```ts
test("resolvePluginArtifact answers the widget a plugin declares for an artifact type, else null", () => {
  const p = plugin({ artifacts: [{ type: "arts_chart_snapshot", widget: "fig" }] });
  usePluginRegistryStore.getState().setInstalled([p]);
  expect(resolvePluginArtifact("arts_chart_snapshot")).toEqual({ plugin: p, widget: p.widgets[0] });
  expect(resolvePluginArtifact("nope")).toBeNull();
  expect(resolvePluginArtifact(undefined)).toBeNull();
});
test("a tie between two installed plugins resolves to the first, as widget types do", () => {
  const a = plugin({ id: "a", artifacts: [{ type: "x", widget: "fig" }] });
  const b = plugin({ id: "b", artifacts: [{ type: "x", widget: "fig" }] });
  usePluginRegistryStore.getState().setInstalled([a, b]);
  expect(resolvePluginArtifact("x")!.plugin.id).toBe("a");
});
test("pluginArtifactBackendId returns the first registry widget whose type the plugin handles", () => {
  const p = plugin();                       // handles [{ type: "plotly" }]
  const widgets = [
    { type: "chart", backendId: "b0" },
    { type: "plotly", backendId: "b1" },
    { type: "plotly", backendId: "b2" },
  ];
  expect(pluginArtifactBackendId(p, widgets)).toBe("b1");
  expect(pluginArtifactBackendId(p, [{ type: "chart", backendId: "b0" }])).toBeUndefined();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/lib/plugins/registry.test.ts`
Expected: FAIL (functions not defined).

- [ ] **Step 3: Implement in `src/lib/plugins/registry.ts`**

- Add `artifactHandlers` to `RegistryState`; compute it in `setInstalled` with an `artifactsOf(plugins)` loop mirroring `handlersOf` (for each plugin, each `plugin.artifacts`, first occurrence of a `type` wins).
- `resolvePluginArtifact(type)`: return null for falsy `type`; look up `artifactHandlers[type]`; resolve the plugin and its widget by id as `resolvePluginType` does.
- `pluginArtifactBackendId(plugin, widgets)` per the Interfaces block.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run src/lib/plugins/registry.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/registry.ts src/lib/plugins/registry.test.ts
git commit -m "feat(plugins): resolve an artifact type to its plugin widget and backend

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 4: The snapshot PNG read (host)

**Repo:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/lib/dataClient.ts`
- Test: `src/lib/dataClient.test.ts`
- Modify: `src/lib/plugins/commands.ts`
- Test: `src/lib/plugins/commands.test.ts`

**Interfaces:**
- Produces:
  - `export const SNAPSHOT_PNG_MAX_BYTES = 16 * 1024 * 1024`
  - `export async function fetchSnapshotPng(backend: BackendConfig, path: string, signal?: AbortSignal): Promise<{ status: 200; bytes: Uint8Array } | { status: 404 }>` — `GET {baseUrl}/{path}` with `authHeaders(backend)` and `applyAuthQuery` (credential host-owned); `404` → `{ status: 404 }`; non-ok → throw `describeHttpError`; `content-type` not `image/png` → throw; body read with `readCapped(…, SNAPSHOT_PNG_MAX_BYTES, …)`; else `{ status: 200, bytes }`.
  - `core:backend:call` additionally admits the snapshot path and returns `{ value: { status: 200 }, buffers: [bytes.buffer] }` or `{ value: { status: 404 } }`.
- Consumes: `fetchSnapshotPng` (commands consumes dataClient).

- [ ] **Step 1: Write the failing dataClient tests** in `src/lib/dataClient.test.ts`

Mirror the `fetchDocumentBytes` block (mock `pluginFetch`). Use a backend from `makeBackend`.

```ts
describe("fetchSnapshotPng", () => {
  const path = `charts/${CHART}/snapshots/${SHOT}.png`; // two canonical uuids
  it("returns the PNG bytes with the backend credential attached", async () => {
    vi.mocked(pluginFetch).mockResolvedValueOnce(new Response(new Uint8Array([137,80,78,71]), { headers: { "content-type": "image/png" } }));
    const r = await fetchSnapshotPng(backendWithHeaderCredential, path);
    expect(r).toEqual({ status: 200, bytes: new Uint8Array([137,80,78,71]) });
    const init = vi.mocked(pluginFetch).mock.calls.at(-1)?.[1] as RequestInit;
    expect(new Headers(init.headers).get("x-key")).toBe("secret"); // credential sent
  });
  it("maps a 404 to { status: 404 } without throwing", async () => {
    vi.mocked(pluginFetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(fetchSnapshotPng(backend, path)).resolves.toEqual({ status: 404 });
  });
  it("throws for a non-PNG content type", async () => {
    vi.mocked(pluginFetch).mockResolvedValueOnce(new Response(new Uint8Array([1]), { headers: { "content-type": "text/html" } }));
    await expect(fetchSnapshotPng(backend, path)).rejects.toThrow();
  });
  it("refuses a body whose declared size is over 16 MiB", async () => {
    vi.mocked(pluginFetch).mockResolvedValueOnce(new Response(new Uint8Array([1]), { headers: { "content-type": "image/png", "content-length": String(SNAPSHOT_PNG_MAX_BYTES + 1) } }));
    await expect(fetchSnapshotPng(backend, path)).rejects.toThrow(/16 MB/);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/lib/dataClient.test.ts`
Expected: FAIL (`fetchSnapshotPng` not defined).

- [ ] **Step 3: Implement `fetchSnapshotPng` in `src/lib/dataClient.ts`**

Build the URL as `fetchWidgetPath` does (`joinUrl`, `applyAuthQuery`), `fetch` from `@tauri-apps/plugin-http` with `authHeaders(backend)` and `connectTimeout: CONNECT_TIMEOUT_MS`, catch to `safeNetworkErrorMessage`. Return `{ status: 404 }` on 404 (cancel the body); throw `describeHttpError(res.status, "")` on other non-ok; check the `content-type` media type is `image/png` (cancel + throw otherwise); read with `readCapped`.

- [ ] **Step 4: Write the failing command tests** in `src/lib/plugins/commands.test.ts`

Extend the `vi.mock("../dataClient", …)` to also export `fetchSnapshotPng: vi.fn()`; import it.

```ts
describe("snapshot PNG read", () => {
  const good = `charts/${CHART}/snapshots/${SHOT}.png`;
  const allowed = { ...ctx, permissions: ["core:backend:call"], backend: { id: "charts" } as BackendConfig };
  test("admits the fixed snapshot path and returns the bytes as a buffer", async () => {
    vi.mocked(fetchSnapshotPng).mockResolvedValue({ status: 200, bytes: new Uint8Array([137,80,78,71]) });
    const r = await dispatchCommand(allowed, "core:backend:call", { path: good });
    expect(r.value).toEqual({ status: 200 });
    expect(new Uint8Array(r.buffers![0])).toEqual(new Uint8Array([137,80,78,71]));
  });
  test("passes a 404 through as { status: 404 } with no buffer", async () => {
    vi.mocked(fetchSnapshotPng).mockResolvedValue({ status: 404 });
    await expect(dispatchCommand(allowed, "core:backend:call", { path: good })).resolves.toEqual({ value: { status: 404 } });
  });
  test("refuses parameters on the snapshot path", async () => {
    await expect(dispatchCommand(allowed, "core:backend:call", { path: good, params: { a: "1" } })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("refuses a malformed snapshot path (query, uppercase, traversal)", async () => {
    for (const path of [`${good}?t=1`, good.toUpperCase(), `charts/../${SHOT}/snapshots/${SHOT}.png`])
      await expect(dispatchCommand(allowed, "core:backend:call", { path })).rejects.toMatchObject({ code: "out_of_scope" });
  });
  test("a non-PNG, oversize, or other failure becomes unavailable; no backend is unavailable", async () => {
    vi.mocked(fetchSnapshotPng).mockRejectedValue(new Error("the snapshot is not a PNG"));
    await expect(dispatchCommand(allowed, "core:backend:call", { path: good })).rejects.toMatchObject({ code: "unavailable" });
    await expect(dispatchCommand({ ...allowed, backend: undefined }, "core:backend:call", { path: good })).rejects.toMatchObject({ code: "unavailable" });
  });
});
```

- [ ] **Step 5: Implement the snapshot branch in `src/lib/plugins/commands.ts`**

Add `const snapshotPng = /^charts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/snapshots\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/;`. In the `core:backend:call` case, before the JSON `permitted` lookup, when `snapshotPng.test(path)`: require `ctx.backend` (else `fail("unavailable", …)`); require `params` absent or an empty object (else `fail("invalid_args", "The snapshot path takes no parameters")`); call `fetchSnapshotPng(ctx.backend, path)`; return `result.status === 404 ? { value: { status: 404 } } : { value: { status: 200 }, buffers: [result.bytes.buffer] }`. A thrown error propagates to `dispatchCommand`'s catch and becomes `unavailable` (the existing behaviour). The existing JSON path (chartReads / savedChart) is unchanged.

- [ ] **Step 6: Run both test files**

Run: `pnpm exec vitest run src/lib/dataClient.test.ts src/lib/plugins/commands.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/dataClient.ts src/lib/dataClient.test.ts src/lib/plugins/commands.ts src/lib/plugins/commands.test.ts
git commit -m "feat(plugins): admit the fixed snapshot PNG path in core:backend:call

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 5: Chat view mounts the frame, else falls back (host)

**Repo:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/components/rita/ArtifactView.tsx`
- Test: `src/components/rita/ArtifactView.test.tsx`

**Interfaces:**
- Consumes: `resolvePluginArtifact`, `pluginArtifactBackendId` (Task 3); `isPluginHostPlatform` (`src/lib/plugins/platform`); `useWidgetRegistryStore` (`src/stores/widgetRegistryStore`); `useBackendsStore` (`src/stores/backendsStore`); `PluginRenderer` (`../renderers/PluginRenderer`); `DashboardCard`, `WidgetDef` (`../../lib/types`).
- Produces: `export const ARTS_CHART_SNAPSHOT_SCHEMA = "arts-chart-snapshot/1"` (the one place the base app names the schema).

**Design.** Replace `Body`'s final `return <pre>…</pre>` with `return <PluginArtifact artifact={artifact} />`, a new component in the same file that:
- subscribes to `usePluginRegistryStore((s) => s.plugins)` so an install re-resolves;
- `const resolved = resolvePluginArtifact(artifact.type)`;
- when `resolved && isPluginHostPlatform()`: reads `useWidgetRegistryStore((s) => s.widgets)`, computes `backendId = pluginArtifactBackendId(resolved.plugin, widgets)`, reads `backend = useBackendsStore((s) => s.backends.find((b) => b.id === backendId))`, and renders `<PluginRenderer widget={standInWidget} data={artifact.content} card={standInCard} resolved={resolved} backend={backend} effectiveParams={{}} />` where
  - `standInCard = { id: artifact.uuid, widgetId: resolved.widget.id, backendId: "", params: {} } as unknown as DashboardCard`
  - `standInWidget = { id: resolved.widget.id, type: artifact.type } as unknown as WidgetDef` (unused by `PluginRenderer`; present only to satisfy its prop type — matches the pattern in `PluginRenderer.test.tsx`);
  - the React key is `artifact.uuid`.
- otherwise (no plugin, or no plugin host): if `isRecord(artifact.content) && artifact.content.schema === ARTS_CHART_SNAPSHOT_SCHEMA`, render one line `Install the Art's Charts widget to see this snapshot`; else render the old `<pre>{JSON.stringify(content, null, 2)}</pre>`.

No writable traits are passed and the snapshot widget declares none, so `PluginRenderer`'s `onWrite` never persists — the chat frame issues no dashboard-store write (`PluginRenderer.test.tsx` already proves non-writable traits never write; Step 1 pins the precondition).

- [ ] **Step 1: Write the failing tests** in `src/components/rita/ArtifactView.test.tsx`

Mock `../renderers/PluginRenderer` to a prop-recording stub (`vi.fn`) rendering a marker, and the platform/registry stores.

```ts
// mock isPluginHostPlatform (toggleable) and PluginRenderer (records props)
it("mounts the resolved plugin widget's frame for a plugin artifact type", () => {
  // install a plugin that declares artifacts [{ type: "arts_chart_snapshot", widget: "snap" }]
  // and seed a registry widget of a handled type on backend "b1"
  render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u1", content: snapshotContent }} />);
  const props = pluginRendererSpy.mock.calls.at(-1)![0];
  expect(props.resolved.widget.id).toBe("snap");
  expect(props.data).toBe(snapshotContent);
  expect(props.card).toMatchObject({ id: "u1", params: {} });
  expect(props.effectiveParams).toEqual({});
  expect(props.backend?.id).toBe("b1");          // first connected backend of a handled type
});
it("shows the install hint (not JSON) when no plugin answers but the schema is present", () => {
  usePluginRegistryStore.getState().setInstalled([]);
  render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u2", content: snapshotContent }} />);
  expect(screen.getByText("Install the Art's Charts widget to see this snapshot")).toBeInTheDocument();
  expect(pluginRendererSpy).not.toHaveBeenCalled();
});
it("falls back to the install hint, not a frame, when the platform has no plugin host", () => {
  platform.on = false;                            // isPluginHostPlatform() === false
  render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u3", content: snapshotContent }} />);
  expect(screen.getByText("Install the Art's Charts widget to see this snapshot")).toBeInTheDocument();
  expect(pluginRendererSpy).not.toHaveBeenCalled();
});
it("shows raw JSON for an unknown type with no snapshot schema", () => {
  render(<ArtifactView artifact={{ type: "mystery", uuid: "u4", content: { a: 1 } }} />);
  expect(screen.getByText(/"a": 1/)).toBeInTheDocument();
});
it("the stand-in snapshot widget declares no writable trait, so the chat frame can write nothing", () => {
  // buildTraitState over a data-read-only widget yields writable: []
  expect(buildTraitState(snapshotResolved.widget, baseTraits).writable).toEqual([]);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run src/components/rita/ArtifactView.test.tsx`
Expected: FAIL (plugin branch and `ARTS_CHART_SNAPSHOT_SCHEMA` not present).

- [ ] **Step 3: Implement the `PluginArtifact` component and the fallback in `src/components/rita/ArtifactView.tsx`** per the Design block. Keep all built-in `Body` branches ahead of it unchanged.

- [ ] **Step 4: Run to verify they pass, then the existing suite and typecheck**

Run: `pnpm exec vitest run src/components/rita/ArtifactView.test.tsx && pnpm typecheck`
Expected: PASS; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add src/components/rita/ArtifactView.tsx src/components/rita/ArtifactView.test.tsx
git commit -m "feat(rita): draw a plugin artifact type in the installed widget's frame

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 6: Widget — snapshot widget + render branch (widget)

**Repo:** `/Users/artcashin/Developer/arts-charts-optional-plugin`

**Files:**
- Modify: `client/plugin/plugin.json` (version → `1.1.0`; add the second widget; add `contributes.artifacts`)
- Modify: `client/plugin/entry.tsx` (branch `render` on the `data` trait; snapshot adapter)
- Test: `client/plugin/entry.test.tsx` (add the snapshot-branch cases)
- Modify: `client/plugin/README.md` (one line: the snapshot widget and the 1.1.0 bump)

**Interfaces:**
- Consumes: `ArtsChartsSnapshot` and `configureArtsCharts` from `../src`; `experimental.invoke` and the `data` trait from the host.
- Produces: the installed manifest the host reads (Tasks 2–3) — a widget `arts_chart_snapshot` (no `handles`, no `params`, `data` trait read-only, permission `core:backend:call`) and `contributes.artifacts: [{ "type": "arts_chart_snapshot", "widget": "arts_chart_snapshot" }]`.

**Design.**
- `plugin.json`: `"version": "1.1.0"`; append to `contributes.widgets` a second object `{ "id": "arts_chart_snapshot", "name": "Art's Charts snapshot", "description": "A chart snapshot Rita took in a chat.", "permissions": ["core:backend:call"], "model": { "traits": { "data": { "bind": "data", "access": "read" } } } }` (no `handles`, no `params`, no `grid` — the host defaults grid and `arts_chart_snapshot` is never offered as a card because it has no handle); add `"artifacts": [{ "type": "arts_chart_snapshot", "widget": "arts_chart_snapshot" }]` under `contributes`. Keep the dashboard widget first.
- `entry.tsx`: at the top of `render`, read `const content = model.get("data")`. When `content !== undefined`, take the snapshot branch and return early; otherwise run the existing dashboard `render` unchanged. (The host passes no widget id; the `data` trait is the only signal, per the spec's "Left to the builder".)
- Snapshot branch: build `chartsFetch: ChartsFetch` that calls `invoke("core:backend:call", { path: path.replace(/^\//, "") }, { signal })`, destructures `[value, buffers]`, and returns `new Response(null, { status: 404 })` when `value.status === 404`, else `new Response(<Uint8Array over buffers[0]>, { status: 200, headers: { "content-type": "image/png" } })`. `configureArtsCharts({ chartsFetch } as unknown as ArtsChartsHost)` — the unchanged `ArtsChartsSnapshot` reads only `chartsFetch` and `openChart` (absent), so the cast is runtime-safe. `createRoot(el).render(<ArtsChartsSnapshot content={content} />)`; return a cleanup that unmounts. A rejected `invoke` (e.g. the host's `unavailable` when there is no backend) propagates out of `chartsFetch`, which `snapshotDataUrl` surfaces as the component's failed/Retry state (see Global Constraints spec note).

- [ ] **Step 1: Write the failing tests** in `client/plugin/entry.test.tsx`

Reuse the existing `model` stub shape (`get`/`set`/`on`/`off`/`save_changes`). Use the canonical uuids and small PNG bytes from `ArtsChartsSnapshot.test.tsx`.

```ts
it("draws the snapshot and fetches the PNG by the fixed path when the data trait is a snapshot", async () => {
  const content = { schema: "arts-chart-snapshot/1", chart_id: CHART, snapshot_id: SHOT, title: "Apple daily", symbol: "AAPL", interval: "1d" };
  const invoke = vi.fn(async () => [{ status: 200 }, [new DataView(new Uint8Array([137,80,78,71]).buffer)]]);
  const el = document.createElement("div");
  await act(async () => { widget.render({ model: modelWith({ data: content }), el, experimental: { invoke }, signal: new AbortController().signal }); });
  const img = await within(el).findByRole("img");
  expect(img.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
  expect(invoke).toHaveBeenCalledWith("core:backend:call", { path: `charts/${CHART}/snapshots/${SHOT}.png` }, expect.anything());
});
it("shows 'no longer kept' on a 404", async () => {
  const invoke = vi.fn(async () => [{ status: 404 }, []]);
  const el = document.createElement("div");
  await act(async () => { widget.render({ model: modelWith({ data: snapshotContent }), el, experimental: { invoke }, signal: new AbortController().signal }); });
  expect(await within(el).findByText(/no longer kept/)).toBeInTheDocument();
});
it("fetches nothing for a non-snapshot data trait", async () => {
  const invoke = vi.fn(async () => [{}, []]);
  const el = document.createElement("div");
  await act(async () => { widget.render({ model: modelWith({ data: { schema: "other", url: "https://evil.example/x.png" } }), el, experimental: { invoke }, signal: new AbortController().signal }); });
  expect(within(el).getByText(/not an Art's Charts snapshot/)).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalled();
});
```

(The existing `ArtsChartsSnapshot.test.tsx` already covers loading/shown/purged/failed-Retry/not-connected/not-a-snapshot at the component level; these entry tests pin the render branch and the `invoke`→`Response` adapter only.)

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --dir client test plugin/entry.test.tsx`
Expected: FAIL (the data-trait branch and adapter do not exist).

- [ ] **Step 3: Implement** the `plugin.json` changes and the `entry.tsx` snapshot branch per the Design block; add the README line.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm --dir client test plugin/entry.test.tsx`
Expected: PASS.

- [ ] **Step 5: Typecheck, run the full widget suite, and build the package**

Run: `pnpm --dir client typecheck && pnpm --dir client test && pnpm --dir client build:plugin`
Expected: typecheck clean; all tests pass; `client/dist/plugin/arts-charts-1.1.0.zip` is produced.

- [ ] **Step 6: Commit**

```bash
git add client/plugin/plugin.json client/plugin/entry.tsx client/plugin/entry.test.tsx client/plugin/README.md
git commit -m "feat(plugin): draw arts_chart_snapshot artifacts in a chat frame (1.1.0)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Self-Review

**1. Spec coverage.**
- Host §1 Manifest → Task 2. §2 Registry → Task 3. §3 Chat view → Task 5. §4 Which server → Task 3 (`pluginArtifactBackendId`) + Task 5 (wiring). §5 Picture read → Task 4. §6 Fallbacks → Task 5. Widget §7 Manifest / §8 Entry / §9 Version → Task 6. §10 Carried from v12 → Task 1. All sections map to a task.

**2. Step scan.** Each code step gives a signature or an exact JSON/edit; no "handle edge cases" placeholders. Bodies are omitted where signature + tests determine them (the `fetchSnapshotPng` reads, the command branch, the `PluginArtifact` component).

**3. Type consistency.** `PluginArtifactDef`/`BUILTIN_ARTIFACT_TYPES`/`artifacts` (Task 2) are consumed under the same names by Task 3; `resolvePluginArtifact`/`pluginArtifactBackendId` (Task 3) are consumed under the same names by Task 5; `fetchSnapshotPng`/`SNAPSHOT_PNG_MAX_BYTES` (Task 4 dataClient) are consumed under the same names by Task 4 commands; the host return `{ status, buffers:[bytes] }` matches the widget adapter's `[value, buffers]` read (Task 6). `ARTS_CHART_SNAPSHOT_SCHEMA` (host, Task 5) and the widget's `SNAPSHOT_SCHEMA` (unchanged) are the same string `arts-chart-snapshot/1`.

**4. Review Focus.** Each of the five listed inputs has a test in the task that owns the code (hostile content → Tasks 6/5; params on snapshot path → Task 4; malformed path → Task 4; non-PNG/oversize → Task 4; no plugin host → Task 5).

**5. Proportion.** The spec is ~150 lines; the plan is a few hundred, dominated by test assertions and signatures rather than function bodies — within target.

**Flagged contradiction (surfaced, not silently resolved).** Spec point 4 ("no backend → the widget says it is not connected") conflicts with point 5 ("no backend … is the existing `unavailable` error"), because the component is mounted unchanged and its "not connected" state keys off `host.chartsFetch === undefined`, which the chat adapter never produces. The plan implements point 5 (no backend → `unavailable` → the component's failed/Retry state) and records the discrepancy in Global Constraints for the user's decision.
