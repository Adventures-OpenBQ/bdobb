# Pivot copy profiling: worker ownership helps; borrowing remains mixed

The measured improvement comes from transferring the worker's fresh private view
into its result store, replacing a whole-view copy with a small metadata copy.
This candidate has no calculation cache and still evaluates source formulas.
The separate borrowed-preparation experiment helps aggregate edits but penalizes
corrections and filters. Production source/defaults remain unchanged.

Data-ready milliseconds, median / nearest-rank p95; 20 pairs per case.

### Ownership-only versus current baseline: sourceHeavy10k

| Engine | Action | Baseline median / p95 | Candidate median / p95 | Median Δ |
|---|---|---:|---:|---:|
| chromium | aggregate-edit | 279.8 / 297.8 | 232.6 / 251.3 | -16.9% |
| chromium | source-correction | 280.2 / 284.7 | 220.1 / 225.7 | -21.4% |
| chromium | filter-change | 302.9 / 325.0 | 258.3 / 276.4 | -14.7% |
| playwrightWebKit | aggregate-edit | 410.5 / 429.0 | 304.0 / 321.0 | -25.9% |
| playwrightWebKit | source-correction | 418.5 / 445.0 | 319.5 / 334.0 | -23.7% |
| playwrightWebKit | filter-change | 423.5 / 446.0 | 343.0 / 357.0 | -19.0% |
| nativeWebKit | aggregate-edit | 327.5 / 375.0 | 247.5 / 281.0 | -24.4% |
| nativeWebKit | source-correction | 548.0 / 603.0 | 440.0 / 462.0 | -19.7% |
| nativeWebKit | filter-change | 599.0 / 665.0 | 443.5 / 520.0 | -26.0% |

### Borrowing versus ownership-only: sourceHeavy10k

| Engine | Action | Baseline median / p95 | Candidate median / p95 | Median Δ |
|---|---|---:|---:|---:|
| chromium | aggregate-edit | 237.4 / 248.8 | 194.8 / 202.0 | -17.9% |
| chromium | source-correction | 225.3 / 235.8 | 255.9 / 280.8 | 13.6% |
| chromium | filter-change | 261.5 / 265.4 | 287.6 / 304.1 | 10.0% |
| playwrightWebKit | aggregate-edit | 278.5 / 294.0 | 251.5 / 264.0 | -9.7% |
| playwrightWebKit | source-correction | 299.5 / 312.0 | 337.5 / 354.0 | 12.7% |
| playwrightWebKit | filter-change | 320.0 / 341.0 | 361.5 / 369.0 | 13.0% |

The first comparison also improves all nine simple1k medians across the browser/native engines; exact small-fixture results remain in the summary. Native timings vary within this desktop session; no samples are removed.

| Node heap after 20 edits, median MiB | Baseline | Candidate |
|---|---:|---:|
| Ownership-only vs current | 42.4 | 40.7 |
| Borrowing vs ownership-only | 40.7 | 41.0 |

The primary experiment contains 360 paired timings across three engines; borrowing adds 240 across two browsers. All pairs preserve public outputs. The 24 heap processes use three paired repetitions per fixture/experiment. The 30 instrumented phase pairs are separate and excluded from this timing count.


## Boundary profile

The instrumented Node profile labels native structuredClone calls and preparation
key/account/source work. Five paired observations per case use the same 1k/simple
and 10k/eight-source-formula fixtures. Timed phase capture stops at data-ready;
extra public-output reads/parity checks are outside that capture. These inclusive
instrumented Node phase times are diagnostic, not counter-free browser latency,
and their separate medians should not be summed into a predicted speedup.

On the large aggregate edit, original source evaluation costs about 38 ms, cloning
the reused preparation about 64 ms, and copying the whole result-store view about
76–79 ms. Input cloning is about 5 ms and the preparation key about 0.3 ms. On
misses the original prototype additionally spends about 62 ms retaining a copy and
28 ms accounting its graph. This identifies large copies, rather than public
row-response copying, as the useful first target. Public delivery-copy costs in
this profile are small and remain unchanged.

## Controlled candidates

1. **Ownership-only versus current baseline.** calculateView creates a fresh private
   view from cloned input/definition/selection. The temporary worker overlay
   transfers schema-1 views into a private result store, retaining revision and
   public-response clones. Default createResultStore callers still receive the
   original defensive snapshot copy. Full compilation and source work remain.
2. **Borrowed preparation versus ownership-only.** The optional diagnostic helper
   retains/returns the same preparation graph within an admitted worker, removing
   retained/hit copies. Its conservative identity and logical budget remain, so
   misses still walk the graph for accounting. Both sides already use owned-view
   transfer. This isolates borrowing from the first candidate's benefit.

The ownership-only prototype's executed worker artifact is byte-identical to the
second experiment's baseline, for browser and Node bundles. Native ownership-only
uses the same browser worker artifacts as its browser comparison. No speedup is
attributed to caching when it comes from the result-store ownership change. The
two timing tables use separate paired runs; do not add their deltas or compare
absolute baselines across them.

## Isolation review and guarded audit

Review reproduced a real boundary regression in the initial experiment: worker
error envelopes retained completeness/diagnostics references into the newly owned
view. Direct handler error-response mutation changed later stored totals metadata.
A separate small clone of that metadata fixes the alias, while the large view is
transferred. This fix precedes all retained final timing runs. It preserves stored
result isolation without deleting broad defensive copies globally.

The guarded baseline/borrowed comparison passes 17 scenarios: unchanged and
aggregate/source edits; source filter, checklist, Page, member scope, cycle and
result filter; disabled model; viewer/group runtime controls; new input, same-revision
correction, null/error input and renamed schema. It checks repeated model application,
mutated result packets and error metadata, held old responses, committed selection
and selected export, default-constructor caller isolation, and disposal counters.
The public default constructor's copy contract is explicitly retained.

Audit mode recursively freezes ordinary data and blocks ordinary Map/Set mutators.
This catches downstream writes in the tested paths; it is an audit aid, not a
formal immutability/security proof. Native prototype mutator calls can bypass
those overrides; none were found in inspected calculation consumers. Timing and
heap runs disable this guard. Fiscal/temporal, sorting, complex hierarchy and
legacy/statement transitions need broader qualification before adopting borrowing.
It still holds one bounded strong cache entry and may retain unused preparation
across paths that do not evaluate analytical source data.

## Measurement limits

As in the preceding benchmark, these are unminified ES2022 production-source
bundles with esbuild dependency defaults and minimal correlated RPC, not the full
production Vite/React frontend. Browser trials use real Workers; each observation
gets a fresh worker and two full registered-input warmups. Order alternates AB/BA.
Key, accounting, clone and transport costs are included in data-ready latency;
request construction and extra oracle reads are outside timing. Every paired action
matches complete public outputs and independent correction/filter value/membership
assertions. No operation counters or graph guards run inside the retained timings.

Native qualification proves visible packaged Tauri/WebKit identity, isolated
profile and binary/worker hashes. Single-session native timing variation and
worker churn remain; no outliers are removed. Compare variants within a run,
not absolute times between this and the older benchmark. No confidence intervals,
full application paint/jank, steady-state throughput, device capacity or native
heap improvement is claimed.

Heap readings are post-GC Node heapUsed in fresh processes (three paired repeats
per fixture), with the original fixture held live, after 20 alternating aggregate
edits. They exclude browser transport and are not peak RSS or a leak proof.
Borrowing's logical byte accounting includes the shared graph and is not its
additional physical heap. Disposal clears entry/account/admission counters in
all trials. External/default result-store API behavior stays copied.

## Recommendation

Prefer a narrowly scoped production implementation of worker-owned view transfer
for qualification: it produces the measured improvement without a cross-revision
calculation cache. Port the metadata-alias regression and constructor/response
isolation tests to production tests, preserve unsupported fallback paths, and
validate full frontend/Tauri workflows before adopting it. This experiment applies
transfer only to plain schema-1 calculations; fallback paths retain their full view
copy and are not performance-qualified here.

Keep borrowing experimental. Sharing removes its earlier large retained-copy cost,
but miss-path accounting and invalidation still make common actions slower than
ownership-only. Broader immutability/lifetime coverage and a measured admission
policy are prerequisites for promoting that cache. No framework/Bonsai integration,
UI replacement or shipping behavior is changed by these prototype flags.

## Evidence and reproduction

Adjacent summary/raw gzip include final instrumented profiles, the guarded audit,
all paired observations and oracle snapshots, heap stages, exact source/overlay
hashes and the native binary identity. Two-pair pilots and the pre-fix error-alias
iteration are excluded. Twenty-one focused tests, lint and shipped Wasm freshness
pass; staged checks inspect decoded evidence as well as source and artifact hashes.

```sh
node scripts/profile-pivot-copy-costs.mjs <scratch>/profile.json
PIVOT_BENCH_PROTOTYPE_MODE=borrowed PIVOT_BENCH_GUARD=1 node scripts/audit-pivot-preparation-ownership.mjs <scratch>/audit.json
PIVOT_BENCH_PROTOTYPE_MODE=ownership PIVOT_BENCH_PAIRS=20 node scripts/benchmark-pivot-preparation.mjs <scratch>/owned.json
PIVOT_BENCH_PROTOTYPE_MODE=ownership PIVOT_BENCH_PAIRS=20 PIVOT_BENCH_NATIVE_CACHE=<existing-target> node scripts/benchmark-pivot-preparation-native.mjs <scratch>/owned-native.json
PIVOT_BENCH_PROTOTYPE_MODE=borrowed PIVOT_BENCH_BASELINE_OWNED=1 PIVOT_BENCH_PAIRS=20 node scripts/benchmark-pivot-preparation.mjs <scratch>/borrowed.json
```

Keep heavy runs sequential. The parent's earlier backend timing hold was honored;
no new dependencies are installed. Native runs require the existing macOS cache
and an unlocked session. Default diagnostic mode remains copied; new options do
not affect product source or application defaults. Local commit only.
