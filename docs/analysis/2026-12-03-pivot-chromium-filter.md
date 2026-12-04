# Chromium wide-filter slowdown investigation

The slowdown reproduced. It is still unresolved; neither throwaway evaluator-isolation experiment qualified as a fix. Product and benchmark-harness source remain at fba8243e. Borrowed calculation data remains experimental and disabled. Nothing was pushed, merged or deployed.

## Confirmed measurements

Collection began only after the explicit backend timing release. The fixed sequence ran serially and released the lane after cleanup: 80 counter-free pre-reuse/current pairs, 20 identical-code control pairs, 46 instrumented/engine diagnostic pairs and 80 throwaway-overlay pairs. All 226 pairs passed exact public-result and disposal checks. No slow sample was removed. Source hashes stayed stable across all ten cohorts. The fresh Node harness suite passes 27 tests, including private-result/ordered-metadata parity for current code. The full application suite was not rerun because product/harness code did not change; prior qualification is not a fresh result here.

The repeat uses a6de8006 as pre-reuse reference and fba8243e as current. Only the aggregate evaluator differs; the reference worker, store and calculate.ts match current source. Fresh real Workers perform two full acquire/apply warmups. Each condition has 20 alternating AB/BA pairs. Filtering ran first and Chromium before WebKit, reversing the previous cohort's condition/engine order. The timed boundary is action through ready, root rows and totals; independent totals, facets, warnings, chart, export and per-pair snapshot checks follow. This is a synthetic worker host, not full React UI paint.

Data-ready elapsed milliseconds, median / nearest-rank p95:

| Engine | Action | Pre-reuse | Current reuse | Signed paired median |
|---|---|---:|---:|---:|
| Chromium | Filter | 93.05 / 107.30 | 116.30 / 122.10 | +23.00 |
| Chromium | Source correction | 95.00 / 161.10 | 95.10 / 116.20 | −9.05 |
| Browser WebKit | Filter | 113.00 / 118.00 | 81.50 / 85.00 | −32.00 |
| Browser WebKit | Source correction | 120.00 / 126.00 | 90.00 / 95.00 | −29.00 |

Chromium filtering has 13 slower and seven faster pairs; both order strata have positive paired medians (+16.6 / +23 ms). This repeat therefore strengthens the regression evidence beyond the prior cohort's mixed order effect. WebKit improves in all 40 pairs, retaining roughly 25–28% lower medians. Signed paired medians differ from differences between marginal medians; neither should be substituted for the other.

An identical-artifact current/current Chromium control also spans fast (~68–70 ms) and slow (~113–117 ms) samples. Its two arm medians are 113.40 / 113.30 ms, with ten pairs faster in each direction. Thus labels do not explain the split. This control demonstrates runtime variation; it does not dismiss the relative regression.

## Where the time goes

Twelve instrumented Chromium pairs reproduce the split while retaining exactly 77 pre-reuse versus 33 current aggregate-input evaluations and 11 totals evaluations per calculation. The reuse shortcut still removes repeated aggregate work.

Current observations separate naturally into two samples below 95 ms and ten above it, with no samples between 70.7 and 114.0 ms. This split is descriptive; every sample remains in the receipt. Inclusive elapsed phase medians:

| Phase | Fast current (2 samples) | Slow current (10 samples) |
|---|---:|---:|
| Entire source-evaluation stage | 24.25 | 52.55 |
| Source row evaluation | 14.30 | 35.85 |
| Source categories | 9.60 | 15.90 |
| Grand totals | 7.25 | 15.85 |
| Grouped layout, including its totals | 21.15 | 28.10 |
| Aggregate input row region | 8.70 | 21.15 |

Most of the fast/slow offset is already present in source evaluation, before the aggregate measure cache is consulted. Aggregate evaluation also varies. Delivery after ready is small in the earlier cohort, and this phase run puts the offset inside calculation. These are inclusive instrumented regions, not exclusive CPU samples; nested spans must not be added.

## Runtime diagnostics and rejected experiments

A separate Chrome/V8 trace records compilation, optimization and deoptimization events, with host action markers. A six-pair verbose V8 run observes deoptimization in both evaluate and evaluateSourceFormulas, including keyed-access, feedback and object-map reasons. Bytecode diagnostics map one source-evaluator deoptimization offset to an array map access. The logs do not establish which event causes the slow band: similar events occur in fast samples, and logging changes runtime behavior. Exact causal attribution remains open.

A ten-pair diagnostic with concurrent recompilation disabled does not resolve the split (current filter median 117.90 ms). Six pairs with JIT disabled favor reuse in every pair, 262.65 → 164.10 ms by median, consistent with the reduced algorithmic work. This is a different, generally slower runtime configuration, not a product fix, recommended browser flag or counter-free qualification.

Two overlays compared only against current fba8243e, keeping the measure reuse in both arms. They touched temporary emitted bundles and never product source:

- Two factory-created instances of the same recursive evaluator: Chromium filter marginal medians 69.75 → 90.25 ms, paired median +2.30 ms; source correction 77.40 → 80.75 ms. It did not remove the split. WebKit medians were roughly flat, with filtering p95 84 → 88 ms.
- Two independent evaluator function bodies, to test stronger source/aggregate feedback separation: Chromium filter 117.65 → 115.10 ms but still bimodal; source correction regressed 78.35 → 107.55 ms (paired median +10.60 ms). WebKit marginal medians fell slightly but p95 increased for both actions, with source correction 129 → 136 ms. This is diagnostic duplication, not a maintainable production design.

Both experiments are rejected. Their ten-pair conditions, every mixed observation, full evaluator overlays and builder/driver generation sources remain in the archive. These do not show a safe fix that preserves both engines' behavior/performance.

One temporary-driver setup exited before any observation because Playwright could not resolve from the scratch directory. That failure log is retained; local import paths were corrected before the complete experiment. It is not included in timing statistics. No timing cohort was interrupted or replaced.

## Decision and next focused work

Keep current product code and the established WebKit gains; keep the Chromium wide-filter caveat open. No JIT flags, duplicate interpreter or borrowed calculation data are promoted. No new native run was required for a rejected overlay, and no new native performance claim is made.

The next useful experiment is to isolate source-row allocation/property definition, expression interpretation and category derivation inside the source stage, then correlate those regions with slow-worker runtime traces. The current row region combines all of those operations; naming all of it interpreter or copying CPU would be unsupported. A source-only improvement must be checked against current reuse and pre-reuse, including cold/fresh workers, error/single-use controls and WebKit, before it can qualify as the fix.

[Summary and hashes](2026-12-03-pivot-chromium-filter-summary.json), [raw reports, logs and temporary sources](2026-12-03-pivot-chromium-filter-raw.json.gz), [full redacted V8 trace](2026-12-03-pivot-chromium-filter-v8-trace.json.gz). Checkout/home path redaction is recorded with original and public-content hashes. All observations remain descriptive results from one interactive desktop session; no CPU, heap, capacity, steady-state or full UI-paint claim follows.
