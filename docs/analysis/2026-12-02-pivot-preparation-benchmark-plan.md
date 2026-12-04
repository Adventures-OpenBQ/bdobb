# Pivot preparation paired timing and retention benchmark

Benchmark the admitted diagnostic prototype against the current TS worker. No
product code or default behavior changes. Disable operation counters and row-audit
instrumentation; include key creation, logical accounting and private clone costs.

Use real browser Workers with identical synthetic 1k/simple and 10k/eight-source-
formula fixtures. Measure aggregate edit, source correction (including acquisition)
and filter changes. Alternate baseline/prototype order per pair; fresh workers with
two full registered-input warmups. Time request through applyReady, root rows and
totals. Full public-output parity after each measured action is outside its timer.
Twenty paired observations per case; report raw order, median and nearest-rank p95.
This is worker/data-ready latency, not actual BDOBB React edit-to-visible paint.

Use actual Playwright Chromium/WebKit and attempt the same worker page in an
isolated packaged Tauri/WebKit app using existing native build facilities. Native
visibility/identity must be proven. Do not silently substitute browser WebKit for
native WebKit. Main-thread frame intervals on the synthetic host are diagnostics,
not BDOBB dropped-frame evidence. Record unavailable measurements explicitly.

For retained heap, use fresh --expose-gc Node processes, one variant per process,
three paired repetitions per fixture. Same production handler, with browser
transport excluded and clearly labeled. Measure post-GC heap after loading modules,
registered initial result, repeated edits and disposal. Logical cache accounting
is separate from observed Node heap; no native worker heap claim.

Freeze source bytes for both builds; reject drift; save overlays, hashes, fixtures,
raw observations and summary. Bound each observation and fail closed on parity,
worker error or source drift. Run heavy commands sequentially; review the harness,
verify source/receipt hashes, lint and staged privacy checks; local commit only.

Final ledger: Chromium, Playwright WebKit and visible packaged Tauri/WebKit each
complete six cases with 20 pairs (360 pairs / 720 individual timings total), with
all paired public outputs exact. Independent correction/filter value and membership
assertions pass. Twelve isolated Node processes (three paired repetitions per
fixture) match output hashes and release cache/admission counters on disposal.
The candidate generally increases medians; large-fixture post-GC Node heap rises
42.4 → 71.9 MiB. Native timings have wide tails and a 1,290 ms baseline outlier,
all retained. No application UI paint or native heap claim is made.

Two-pair pilots are excluded. Review's independent action checks and bounded,
awaited process cleanup were applied before final collection. Six focused tests,
lint, shipped Wasm freshness, exact source/artifact hashes and recomputed statistics
pass. The report documents unminified source bundles, minimal RPC, worker churn
and single-session limits. Staged decoded-evidence privacy/header checks precede
a local commit. The prototype stays unadopted; future ownership/copy investigation
must repeat these cases and cover long-lived workers and application paths.
