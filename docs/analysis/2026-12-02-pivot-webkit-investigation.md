# WebKit pivot slowdown investigation

The prepared-lookups implementation remains unchanged. This investigation did
not establish a consistent evaluator regression that would justify risking the
Chromium gains. It did establish substantial variation in fresh WebKit-worker
timings, including comparisons of identical emitted JavaScript. Borrowing stays
experimental; no calculation cache or product-code change was added.

## What the saved results showed

The preceding wide-filter WebKit result had a +7.5 ms paired median, but split
into -2.5 ms in baseline/prototype order and +17 ms in prototype/baseline order.
The small source-correction paired median was 0 ms despite a higher marginal
candidate median. That made order controls and actual JSC phase measurements
necessary before changing the evaluator.

All new profiling/benchmarking began after an explicit shared-lane release.
Collection was sequential, with no excluded observations or failed cohort.
There are 200 analysis pairs and two additional emitted-probe smoke pairs.
All preserve exact public outputs. Instrumented, counter-free and A/A results
are separate; their observations must not be pooled into one effect estimate.

## Identical-code controls

Both emitted browser and Node worker hashes were verified identical. Fresh
workers still used separate baseline/prototype URLs, as in the A/B harness.
This controls JavaScript content, not JIT tier, allocator state or browser state.

| WebKit A/A cohort | Action | Baseline median ms | Prototype median ms | Median paired delta ms |
|---|---|---:|---:|---:|
| Eight pairs | Source correction | 304.0 | 270.0 | -29.5 |
| Eight pairs | Filter change | 283.0 | 282.0 | -7.0 |
| Twenty pairs | Source correction | 297.5 | 293.0 | -3.0 |
| Twenty pairs | Filter change | 286.0 | 281.0 | 0.0 |

The twenty-pair filter control still split into -12.5 ms and +1 ms paired medians
by order. These are differences with no evaluator change. They demonstrate
measurement variability; they do not prove that every A/B difference is noise.
Do not subtract an independent A/A median from an A/B effect.

## Matched source and worker phases

Temporary probes measure validation, calculation, source preparation/rows/
categories/finalization, store/ready and sender-side postMessage work. They
preserve normal response packets and return diagnostics through separate
telemetry. Missing/stale revisions, missing spans or repeated calculation spans
fail the diagnostic. Disposal clears its bounded metadata.

Eight pairs per action/engine compare ownership-only d98834d8 against prepared
lookups 7ca937d4 using matched dependencies. Instrumented browser WebKit medians:

| Action | Measure | Ownership only ms | Prepared lookups ms |
|---|---|---:|---:|
| Source correction | Source rows | 31.5 | 14.0 |
| Source correction | Full calculate | 294.0 | 294.0 |
| Source correction | Calculate remainder | 252.5 | 270.0 |
| Filter change | Source rows | 32.5 | 14.0 |
| Filter change | Full calculate | 290.0 | 302.5 |
| Filter change | Calculate remainder | 247.5 | 277.5 |

The row phase improves, while more time can appear elsewhere inside calculation.
The remainder is calculated per observation before taking its median; it is not
an identified function, a CPU-time measurement or a GC diagnosis. It also
contains unmarked source-function overhead. Separate medians should not be added.
Native probes also show lower source-row times, roughly 30–31 to 14–15 ms.

Probe limits matter: performance.now measures elapsed wall time; instrumentation
can affect optimization. source.categories includes originalValues indexing;
source.finalize excludes the final return spread. postMessageMs covers only
synchronous sender cloning/enqueue, not receiver deserialization or full transport.
The probe supports these synchronous sequential register/apply requests, not
asynchronous imports or overlapping handlers. Its timings are not counter-free
latency estimates.

## Counter-free comparisons

All cases use 2,000 rows, 32 source formulas and 64 extra columns. Each observation
gets a fresh worker and two complete acquire/apply warmups. Registration for a
source correction is included in data-ready time; request preparation and extra
facets/inspection/chart/export oracles are outside timing. Both variants retain
the ownership improvement. Only the evaluator is reference-overlaid.

Data-ready milliseconds, marginal median / nearest-rank p95:

| Engine | Pairs | Action | Ownership only | Prepared lookups | Paired median delta |
|---|---:|---|---:|---:|---:|
| Browser WebKit | 20 | Source correction | 310.5 / 343.0 | 310.0 / 325.0 | -15.5 |
| Browser WebKit | 20 | Filter change | 291.0 / 321.0 | 296.0 / 318.0 | +2.0 |
| Chromium | 20 | Source correction | 254.1 / 279.0 | 221.05 / 227.7 | -39.5 |
| Chromium | 20 | Filter change | 215.85 / 221.7 | 197.9 / 208.4 | -17.05 |
| Native Tauri/WebKit | 8 | Source correction | 270.5 / 290.0 | 259.0 / 291.0 | -5.5 |
| Native Tauri/WebKit | 8 | Filter change | 258.5 / 270.0 | 242.0 / 279.0 | -13.5 |

Chromium gains remain evident in these targeted controls. Browser WebKit stays
mixed and order-sensitive: the twenty-pair filter result splits into -2 ms and
+10.5 ms paired medians by order. Native medians improve about 4–6%, with worse
p95s. At eight observations per variant, nearest-rank p95 is the maximum; those
native tails are especially uncertain. These are descriptive desktop runs, not
confidence intervals, steady-state throughput or capacity estimates.

The native comparisons use a visible isolated release Tauri host with real
WebKit Workers and verified application/profile identity. This is a synthetic
worker host, not React UI paint or OS pointer-to-paint latency. Both owned app
processes, private profiles and scratch directories were cleaned; the reusable
native target cache was preserved. No native heap claim is made.

## Decision and durable tools

Keep the existing calculation implementation and Chromium gains. The data does
not support undoing prepared lookups, attributing the variation to JSC internals,
or adding shared/borrowed calculation data. If further performance work is
prioritized, separate compilation, eligibility and aggregate/totals work within
the unattributed calculation remainder before proposing a fix.

The maintained harness now supports bounded workload/action selection, signed
paired/order summaries, conservative wall-clock overlap envelopes, an emitted
artifact equality guard and opt-in worker/source probes. Default builds contain
no phase probes. Eighteen Node harness tests and the real emitted-worker/native
smoke and parity checks pass. Scoped lint also passes. Product source files are unchanged.

Adjacent summary/raw gzip preserve original saved-data order analysis, all seven
new reports, all observations, exact source/reference/artifact hashes and collection-command
outcomes. The two A/A cohorts remain distinct. All measured jobs completed in
the released lane; no failed or partial cohort was dropped.

Example bounded control:

```sh
PIVOT_BENCH_PROTOTYPE_MODE=production PIVOT_BENCH_REFERENCE_REVISION=7ca937d4 PIVOT_BENCH_IDENTICAL_CONTROL=1 PIVOT_BENCH_HEAP=0 PIVOT_BENCH_WORKLOADS=wideSource2k PIVOT_BENCH_ACTIONS=source-correction,filter-change PIVOT_BENCH_BROWSERS=webkit PIVOT_BENCH_PAIRS=20 node scripts/benchmark-pivot-preparation.mjs CONTROL.json
```

For phase diagnostics use reference d98834d8, clear IDENTICAL_CONTROL and set
PIVOT_BENCH_PHASES=1. Keep HEAP=0; phase-instrumented results are explicitly not
counter-free. Native diagnostics use the existing private-profile driver and
native target cache. No dependencies were installed; no push, merge or deployment.
