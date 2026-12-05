# MapLibre Maps Add-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. No delegation is requested.

**Goal:** Render the updated reference map widgets in BDOBB through one installable MapLibre add-in.

**Architecture:** A separate Anywidget/FINOS package consumes raw payloads, read-only widget metadata and effective parameters. The native host keeps credentials and performs tightly scoped resource reads. Existing parameter-group and plugin state paths handle interactions and persistence.

**Tech Stack:** TypeScript/JavaScript, MapLibre GL JS 6.20.0, existing Vitest/Playwright and native Tauri bridge. Separate pinned KML/GPX/KMZ/Shapefile readers.

**Spec:** `docs/superpowers/specs/2026-12-03-maplibre-addin-design.md`

## Global constraints

- Preserve backend `type: map`, widget IDs, `data.map` fields, and current endpoints.
- Preserve `connect-src 'none'` and opaque-origin plugin isolation; never pass backend credentials to the frame.
- Worktree base is release/v3 0e19db478d79329c35800275a9bd7218997a6f9d. Native production source remains unchanged until tests pass.
- Updated reference source is PR1 f4feda902a60df9ef8b89ba8304d9bedcdbcb713. Reference baseline and candidate results remain distinct.
- No passing claim for raw JSON, inventory-only checks, browser-only tests presented as native, or desktop-only tests presented as iPad.

## Review focus

1. Host resource capability cannot fetch undeclared/sensitive URLs, follow an off-origin redirect, or expose authentication.
2. A slow response after changing parameters or removing a card cannot mutate the new map.
3. Grouped table/map edits must update the shared value rather than stale card parameters.
4. Invalid coordinates/geometries and missing values cannot silently become zeros or corrupt another layer.
5. A package integrity failure or worker/WebGL failure must show a useful error and leave other cards usable.

### Task 1: Host metadata and grouped parameter contract

**Files:** Modify `src/lib/plugins/traits.ts`, `src/components/renderers/PluginRenderer.tsx`, `src/components/WidgetCard.tsx`; extend their existing tests. Also retain non-native metadata in `widgetsJson.ts` so discovery before installation does not lose it.

**Interfaces:** Read-only `BaseTraits.widgetData: unknown`; `PluginRenderer` receives effective parameters and an `onApplyParams(edits: Record<string,string>): Promise<void>` callback implemented with existing splitParamEdit/apply. Never expose BackendConfig as a trait.

- [x] Add failing tests: read-only metadata arrives, unknown writes rejected, an effective grouped state differs from stale card.params, selection changes its group and sibling card.
- [x] Run targeted tests and retain RED output.
- [x] Implement the additive trait and shared edit callback.
- [x] Run plugin traits/renderer/WidgetCard and grouping tests; retain GREEN output and commit only this task.

### Task 2: Bounded map resource capability

**Files:** Create `src/lib/plugins/mapResources.ts` and `.test.ts`; modify `src/lib/plugins/commands.ts` and renderer command context.

**Interfaces:** `resolveMapResource(widgetData, backendBaseUrl, request)` returns a validated declared resource; `fetchMapResource(context, request, signal)` returns `{ contentType, attribution, bytes: ArrayBuffer }`. Request identifies resource ID and bounded tile z/x/y, never an arbitrary URL. Pin byte/count limits from actual fixtures before implementation.

- [x] Test undeclared IDs, traversal/encoded traversal, sensitive paths, cross-origin URLs/redirects, bad tiles, oversized bodies, cancellation, and error sanitization; observe failures.
- [x] Implement host-only GET transport, exact declaration lookup, cancellation and bounded response; dispatch as `core:map:resource` only with its manifest permission.
- [x] Verify all refusal tests, valid synthetic raster/DEM/GeoJSON/image cases and unchanged existing command behavior; commit.

### Task 3: Installable MapLibre package and payload adapter

**Files:** Create `plugins/maps/package.json`, lockfile, `plugin.json`, `build.mjs`, `src/model.ts`, `src/normalize.ts`, `src/render.ts`, `src/resources.ts`, and focused node/browser tests.

**Interfaces:** `normalizeMap(payload, mapping, params)` returns source/layer/view/timeline descriptions with preserved properties; Anywidget `render({ model, el })` mounts MapLibre and returns disposal. `resources.ts` bridges only declared resource and local asset reads.

- [x] Add fixtures from actual reference data: coordinate points, state regions, lines/flows/arrows, GeoJSON polygons, heat/clusters/columns, categories and mixed layers; reject malformed and unknown variants explicitly.
- [x] Run RED tests, implement normalizers with deterministic source/layer IDs, then run GREEN tests.
- [x] Build MapLibre with local worker/CSS/assets and notices; test the package manifest and integrity through the existing host's validator.
- [x] Browser tests must assert visible geometry and feature counts, layer toggles, bounds/pitch, resizing and worker/WebGL failure messages. Commit.

### Task 4: Formats, time, source declarations and linked interaction

**Files:** Create `plugins/maps/src/formats.ts`, `timeline.ts`, `interaction.ts` and tests; extend render/resources modules.

**Interfaces:** `readMapFile(bytes, contentType, format)` returns attributed GeoJSON preserving strings/properties. Timeline filters the current payload and stores only bounded UI state. Map selection writes declared parameters through model bindings.

- [ ] Test actual KML, GPX, KMZ and zipped Shapefile fixture variants, archive traversal/bomb limits, unavailable named locations, stale asynchronous responses and disposal.
- [ ] Pin reader versions/licenses; implement conversions, declared source layers, time controls, location lookup policy and selection.
- [ ] Verify all reference dropdown variants and matching table/map selection. Preserve missing data and original attributes. Commit.

### Task 5: Native qualification, documentation and carry-forward

**Files:** Add `plugins/maps/README.md` and a repeatable reference acceptance runner; record results outside product source in the overnight run.

- [ ] Build the package and isolated native V3 QA client; install through the real package path, verify native rendering of all 11 maps and the linked table, switch options, resize and restart.
- [ ] Verify packet/source refusals with the real host and confirm sandbox policy and credential isolation remain intact.
- [ ] Run targeted tests, typecheck/lint/scrub and license/notices checks appropriate to changed files; then perform independent final review as authorized, or record self-review if no delegation is authorized.
- [ ] Record the precise desktop-only limitation. Add physical iPad coverage only after a working mobile host/install flow exists.
- [ ] Record which V4–V10/main branches have the host changes; retest affected behavior after integration. Do not push/merge/retag as part of this plan.

## Execution state

Task 1 is implemented and covered by unit/integration tests: read-only widget declarations, effective group values, declared-parameter callbacks, sibling propagation and rapid reversal. Discovery retains non-native metadata before add-in installation. Task 2 now implements the permission-gated declared-resource command: full backend path prefixes, host-only authentication, redirect refusal, 8 MiB/resource, 8 requests/card, the shared 4-per-origin queue, 32 sources, zoom 0–22 plus declaration bounds, and an 8-second deadline including queue time. Input generation changes cancel old responses. Synthetic HTTP integration proves authenticated reads and zero off-origin redirect forwarding. Native transport/install/rendering, the Maps package and mobile hosting remain pending. The main overnight regression remains active.

Task 3 package/build and pure adapters are implemented. Fifty-nine pinned synthetic reference cases cover all eleven map widgets and dynamic state options. Browser qualification covers coordinate points, ranked/category markers, lines/arrows, footprints/extrusions, heat/clusters and a mixed tilted view. Named geography, flow endpoints, declared sources, file conversions and time/linked persistence remain Task 4; the package reports missing adapters explicitly. An actual host package install test verifies the built entry and worker and refuses tampered worker bytes. Native acceptance remains Task 5.

Ruling: adapt only the pinned MapLibre worker factory at build time to construct its verified classic blob worker directly. The upstream factory attempts a blob fetch/data worker under opaque origins, which the unchanged host CSP refuses. The original function hash is checked; opaque-frame browser RED/GREEN confirms the cause and fix. Cost if wrong: a MapLibre update or worker behavioral difference can break rendering; the pinned hash and browser worker/WebGL checks gate that change.
