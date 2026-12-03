# Linked-table performance port to current v10

This port starts from public `release/v10` commit `3eccc482`. It brings the production source and regression tests from the earlier linked-table work onto the current release without importing its older chart changes, dependencies, experimental caches or containment CSS.

## Resulting behavior

Width-only edits retain settled local result revisions and cached rows/totals. Pending block reads are coalesced until React publishes them, and expanded groups retain their identities. Table view/parameter subscriptions, card dashboard projections, Copy-to controls, age displays and closed drawers avoid unrelated updates. Coordinator eligibility, model validation, runtime keys and row lookup reuse work within their existing scopes; unused group and preview preparation is skipped.

The release's backend configuration comparisons, Run/draft ownership, backend answer slots, provenance, source/permission checks, linked KPI/Statement rendering and day-chart snapshot display are retained. In particular, `useWidgetData` keeps its seventh dashboard argument and adds the optional age-update switch as the eighth argument. No new general cache or revision protocol is introduced.

## Validation of this port

- Clean release baseline after the pinned WASM build: 606 test files passed, 7 skipped; 11,500 tests passed, 48 skipped. Baseline typecheck passed.
- Focused result/metadata, equivalent source, coordinator, runtime, renderer and subscription checks: 8 files, 154 tests passed.
- Port full suite: 620 test files passed, 7 skipped; 11,704 tests passed, 48 skipped.
- Port typecheck, full lint and production Vite build passed. The build retains its large-chunk warning.
- Scrub and copyright/header checks passed. Generated failure traces from the initial missing-artifact run were removed from the publication tree; their original logs remain local.
- Independent read-only review found no actionable Critical, Important or Minor issues in the integration.

The first baseline attempt omitted the generated WASM prerequisite and failed; it is not counted as a passing baseline. The artifact was then built from this release with Rust 1.98.1 and wasm-bindgen 0.2.128, following CI, before the successful run. A first port typecheck found an unused import left during conflict resolution; it was removed before the passing gates. No product assertion or timeout was relaxed.

Use `pnpm install --frozen-lockfile`, install CI's pinned Wasm glue tool, run `pnpm pivot:build`, then `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, `pnpm build` and `pnpm scrub`. Source/privacy gates also run from the repository Git hooks. Local validation log hashes are retained in the adjacent receipt.

## Historical performance evidence and limits

The earlier browser comparison was `fc0b7136` to `428d9093`, with 120 matched TypeScript pairs across six Chromium/WebKit fixture conditions. Separate counter passes showed width-only row/total requests 1/1 to 0/0 and equivalent source-order acquisition/model requests 1/4 to 0/0. Other timings were mixed. Those measurements describe the original source pair, not a benchmark qualification of this port; no latency or capacity gain is inferred for the current release.

The new tests retain the work-avoidance and correctness assertions on the current APIs. Equivalent inputs, real source changes, explicit Refresh, pending results, selection, deleted owners and newer release acquisition paths remain covered. The old preparation-cache experiments remain excluded. Broader paint-containment qualification did not establish a reliable benefit, so no CSS containment rule is adopted.

Browser timing cohorts, packaged/native rendering and native RSS have not been recollected on this port. This PR is prepared as a draft for review, with CI and release-specific browser/native acceptance still to be completed before merge.
