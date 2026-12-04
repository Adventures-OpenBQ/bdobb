# Pivot preparation benchmark: fewer evaluations did not yield a net win

Keep the current source-preparation prototype experimental. In these paired
synthetic workloads, it generally increases data-ready latency and adds retained
Node heap. Production UI/calculation behavior remains unchanged.

Data-ready time in milliseconds, median / p95. Δ compares medians within one engine.

### simple1k

| Engine | Action | Baseline median / p95 | Prototype median / p95 | Median Δ |
|---|---|---:|---:|---:|
| chromium | aggregate-edit | 29.6 / 31.6 | 30.0 / 32.3 | 1.5% |
| chromium | source-correction | 24.0 / 25.3 | 28.3 / 29.1 | 17.7% |
| chromium | filter-change | 34.7 / 36.2 | 35.4 / 37.7 | 2.0% |
| playwrightWebKit | aggregate-edit | 26.0 / 27.0 | 28.0 / 30.0 | 7.7% |
| playwrightWebKit | source-correction | 27.0 / 29.0 | 31.0 / 33.0 | 14.8% |
| playwrightWebKit | filter-change | 28.0 / 29.0 | 32.0 / 34.0 | 14.3% |
| nativeWebKit | aggregate-edit | 24.0 / 26.0 | 25.0 / 27.0 | 4.2% |
| nativeWebKit | source-correction | 24.0 / 28.0 | 27.0 / 30.0 | 12.5% |
| nativeWebKit | filter-change | 25.5 / 27.0 | 28.0 / 32.0 | 9.8% |

### sourceHeavy10k

| Engine | Action | Baseline median / p95 | Prototype median / p95 | Median Δ |
|---|---|---:|---:|---:|
| chromium | aggregate-edit | 283.3 / 292.0 | 307.1 / 324.5 | 8.4% |
| chromium | source-correction | 291.7 / 305.7 | 361.8 / 378.7 | 24.0% |
| chromium | filter-change | 314.6 / 339.3 | 403.9 / 439.7 | 28.4% |
| playwrightWebKit | aggregate-edit | 375.5 / 398.0 | 412.0 / 427.0 | 9.7% |
| playwrightWebKit | source-correction | 401.0 / 431.0 | 468.0 / 505.0 | 16.7% |
| playwrightWebKit | filter-change | 409.0 / 442.0 | 487.5 / 519.0 | 19.2% |
| nativeWebKit | aggregate-edit | 348.5 / 417.0 | 378.5 / 410.0 | 8.6% |
| nativeWebKit | source-correction | 1106.0 / 1316.0 | 1223.0 / 1499.0 | 10.6% |
| nativeWebKit | filter-change | 1150.5 / 1355.0 | 1535.0 / 1681.0 | 33.4% |

Post-GC Node heapUsed after 20 edits, median across three isolated processes per variant:

| Fixture | Baseline MiB | Prototype MiB | Additional MiB |
|---|---:|---:|---:|
| simple1k | 8.9 | 10.3 | 1.4 |
| sourceHeavy10k | 42.4 | 71.9 | 29.6 |

Native timings show substantial within-run variation, especially the later source-correction/filter cases. The large aggregate baseline includes a 1,290 ms maximum; its p95 is 417 ms versus 410 ms for the prototype even though its median is lower. All observations are retained; no timing outlier was removed. These results support withholding this implementation, not a universal claim about caching or all pivot formulas.


## What was measured

The baseline uses the current TS worker without preparation reuse. The candidate
uses the admitted-input prototype with a 256 MiB logical retained-payload limit.
Both are matched ES2022 bundles of production source in an isolated benchmark
host; neither is the complete production Vite/React frontend. Bundles are
unminified with esbuild dependency defaults. The native host is a release Tauri
app containing those same worker bundles, not the full BDOBB UI.

Fixtures: 1,000 rows with one source formula; 10,000 rows with eight dependent
source formulas. Both use ten region groups, Revenue/Cost measures and
Profit → Margin → Percent, plus an unrelated aggregate. Source formulas copy
Revenue through bound add-zero ASTs. These are deliberately simple synthetic
calculations, not a survey of all financial/fiscal expressions.

Each workload has aggregate edit, source correction and effective source-filter
change cases. Each case has 20 paired observations per engine, alternating AB/BA
order. Every observation gets a fresh worker and two full acquire/apply warmups,
re-registering input so both variants evaluate source twice. Worker construction,
module fetch and warmups are outside the timed block; this is not cold-load time.

A minimal correlated RPC driver replaces application-level provider/coordinator
scheduling. Production client-side scheduling and complete React UI work are
outside this boundary. Fresh-worker churn and two reacquisitions per observation
may affect GC; this is not a long-lived steady-state worker throughput trial.

The primary timer begins before action requests and ends after applyReady followed
by sequential root rows and totals. Source-correction acquisition/registration
transport is included; constructing its corrected request payload is outside the
timer. Candidate key creation, logical retention accounting and private cloning
are included. Operation counters and key-row audits are disabled. Apply-ready and
data-ready observations remain separately available in the raw receipts.

Full public-output parity runs outside timing after every pair: ready metadata,
rows, totals, facets, warning inspection, chart data and presented export. Object
key order is immaterial; array order, missing fields and signed zero remain
significant. Independent assertions require the corrected source to add 700 to
Revenue/Profit, and the filter to exclude the first 99 rows and change totals.
All timed candidate preparations fit the budget, and entries/accounted bytes/
admissions return to zero after each worker disposal.

Median and nearest-rank p95 are descriptive statistics from 20 observations, not
confidence intervals or capacity estimates. Workloads run sequentially, with the
parent holding its CPU-sensitive benchmark jobs during this window. This is a
single desktop session with normal OS/background variation, not an isolated lab.

## Native and memory boundaries

The native run verifies Tauri app name/version, isolated app-data identifier,
embedded binary identity, tauri asset origin, AppleWebKit user agent and visible
webview. Native scripts use a cloned existing build cache and offline/locked
builds. A private marked profile prevents real-profile migration; cleanup waits
for owned process termination. Browser WebKit and packaged native WebKit results
are recorded separately.

Heap trials use separate Node --expose-gc processes, three alternating pairs per
fixture, with the same real handler and no browser transport. Stages are loaded
modules/fixture, prepared result, 20 alternating aggregate edits, and disposal;
each stage observes heap after three explicit GC/yield passes. Public output hashes
match across variants. The original fixture stays live in both variants. These
are post-GC V8 heap observations, not peak RSS, a heap leak proof or native/WebKit
worker heap measurements. Logical cache-byte counters remain separate.

Host RAF intervals are retained only as synthetic-host diagnostics and stop at
data-ready. They do not establish BDOBB React paint time or dropped frames. Actual
application edit-to-visible latency, full production frontend qualification and
native retained heap remain unmeasured in this batch.

## Interpretation and next step

The operation-count result was real: the admitted prototype skips source
calculation for fixed-input aggregate edits. That alone did not improve these
end-to-end worker measurements. The implementation retains a private preparation
copy and clones it on a hit; misses also account and copy the new preparation.
The extra graphs are consistent with the higher measured retained heap. Timing
attribution between cloning, key checks and the remaining calculation stages still
requires profiling; this batch does not identify a measured single-function cause.

Do not adopt this prototype as an application optimization on the strength of
skipped-evaluation counts. The next bounded investigation should examine whether
existing worker/result-store ownership can provide safe immutable preparation
reuse with fewer copies, then repeat these same cases and add expensive real
source expressions. Such a change needs mutation/aliasing proof and complete-output
validation. No new product cache, framework, Bonsai integration or UI replacement
is introduced by this benchmark work.

## Evidence and reproduction

Adjacent summary and compressed raw receipts retain chronological observations,
one complete oracle snapshot per case, retained-entry telemetry, heap stages,
source/overlay hashes, browser identities and the native binary hash. Final
receipts exclude the two-pair Chromium/native pilot runs. Review added independent
action oracles and bounded owned-process cleanup before final timing collection.
Six focused benchmark/process tests, lint, source/receipt verification and staged
header/privacy checks accompany the final artifacts. No product suite or app UI
build is claimed by these diagnostic checks.

```sh
PIVOT_BENCH_PAIRS=20 node scripts/benchmark-pivot-preparation.mjs <scratch>/browser-and-heap.json
PIVOT_BENCH_PAIRS=20 PIVOT_BENCH_NATIVE_CACHE=<existing-native-target> node scripts/benchmark-pivot-preparation-native.mjs <scratch>/native.json
```

No dependencies are installed. Native qualification requires the existing macOS
cache/toolchain and an unlocked, visible session. Temporary assets are removed
unless PIVOT_BENCH_KEEP=1 is explicitly set. Run the heavy batches sequentially.

Follow-up: [copy profiling and ownership comparisons](2026-12-02-pivot-copy-profile.md)
identify a separate no-cache improvement from transferring the worker's private
view instead of copying it again. Borrowed preparation has mixed results. The
original copied-preparation prototype's negative findings above remain unchanged.
