# Completed shipping TypeScript benchmark and Rust validation

All six shipping TypeScript conditions now have **20 accepted AB/BA pairs each: 120 pairs / 240 measured replays**, with zero excluded measured pairs in the accepted evidence. The five pending conditions were freshly qualified, then collected serially without another timing-lane interruption. Each has its own discarded warm-up pair, counter passes, final source/artifact checks and completion marker. The earlier Chromium 32-card cohort retains its documented two-block collection and excluded original receipts.

The result is a large, repeatable improvement for equivalent parameter ordering and consistent reductions in unnecessary reads and recomputation. Broader action timings are mixed. This does not establish a general speedup for every table interaction.

## Action medians

Milliseconds, baseline → candidate. Each row is a separate browser/fixture condition; do not pool browsers or fixtures.

| Condition | Equivalent parameter ordering | Title edit | Source Refresh | Cached scroll sequence |
|---|---:|---:|---:|---:|
| Chromium · 32 cards · wide | 1,025 → 33 | 61 → 54 | 1,526 → 1,579 | 145 → 161 |
| Chromium · 8 cards · wide | 913 → 24 | 44 → 33 | 1,401 → 1,396 | 103 → 102 |
| Chromium · 8 cards · long labels | 108 → 19 | 26 → 19 | 299 → 208 | 108 → 110 |
| WebKit · 8 cards · wide | 1,175 → 20 | 20 → 20 | 1,760 → 1,800 | 114 → 119 |
| WebKit · 32 cards · wide | 1,214 → 29 | 27 → 26 | 1,805 → 1,870 | 153 → 151 |
| WebKit · 8 cards · long labels | 126 → 18 | 20 → 20 | 565 → 499 | 397 → 398 |

[All actions, context-cold startup, descriptive sample p95 and median paired ratios](2026-12-02-linked-cumulative-complete-timings.md) retain every measured action. Width drag includes a paced pointer gesture and the real save debounce, so eliminated worker reads do not imply a similarly large visible-time gain. Cached scroll is a five-position sequence after warming, not per-frame latency.

WebKit 32-card source Refresh is slower: median 1,805 → 1,870ms and sample p95 2,078 → 2,432ms. Its cached-scroll median is slightly lower (153 → 151ms), but p95 is worse (194 → 261ms). The earlier Chromium 32-card cached-scroll median is also worse (145 → 161ms). Chromium long-label title-edit p95 rises from 52 → 61ms despite a better median. These are retained observations, not proof of a particular causal regression; further causal profiling would need matched controls. They rule out presenting the change as a universal latency improvement.

A subsequent [interleaved WebKit 32-card A/A and A/B control run](2026-12-02-linked-webkit32-controls.md) did not reproduce a consistent candidate slowdown. The original 20-pair matched median differences were −8.8ms for Refresh and −0.3ms for scrolling; fresh four-pair A/B controls were +3.1ms and −0.6ms respectively, within same-artifact variation. The original separate medians/p95s above remain unchanged. The small control run does not establish a new p95 or rule out occasional stalls.

The separate [Chromium 32-card scrolling controls and traces](2026-12-02-linked-chromium32-controls.md) retain a small directional wall-time difference (+7.8ms matched median in four fresh pairs), but lower candidate script time and nearly unchanged layout time. Identical-build variation overlaps it. Diagnostic traces identify layer construction as a larger shared cost; they do not establish a code-level regression or a validated CSS fix. No product behavior was changed.

A later [browser-only containment spike](2026-12-02-linked-containment-experiment.md) tested the rendering lead. Its four-pair layout/paint pilot improved scrolling, while visibility containment reduced layers but increased measured renderer task time. These experiments are separate from the shipping-source cohort and changed no product CSS.

The subsequent [fresh 20-pair-per-browser paint qualification](2026-12-03-paint-qualification-results.md) did not reproduce that pilot gain; Chromium was unfavorable/order-sensitive and WebKit neutral. The CSS rule is not promoted. These CSS experiments do not change the shipping-source comparison reported here.

## Work avoided and memory coverage

Separate counter passes in every TypeScript condition agree: width-only edits request rows/totals **1 / 1 → 0 / 0**; equivalent key ordering acquires source input **1 → 0** and applies worker models **4 → 0**. Counts are attempted main-thread function calls and outgoing worker RPC requests, not native instructions. All cached-scroll diagnostic sequences issue zero worker requests. Real filter/source changes still propagate and are checked for current revisions and exact results.

| Chromium condition | Median summed renderer TaskDuration, ms | Diagnostic post-GC page + worker JS used heap, MiB |
|---|---:|---:|
| Chromium · 32 cards · wide | 2,191 → 2,058 | 231.2 → 230.9 |
| Chromium · 8 cards · wide | 1,042 → 938 | 87.6 → 87.4 |
| Chromium · 8 cards · long labels | 755 → 702 | 103.4 → 103.7 |

TaskDuration sums action-plus-quiet intervals and excludes worker CPU; it is not total application CPU. Heap is one separate counter-pass observation per variant, excludes native RSS, and follows correctness reads. WebKit CDP task-time/heap measurements are unavailable and remain null with explicit reasons. No native-memory or capacity conclusion follows.

## Correctness, scope and provenance

Every accepted measured replay verifies exact logical results, current active/requested/source revisions, one selected row, fixture-specific filtered totals (2,001,000 for 2,000 rows; 524,800 for 1,024 rows), no page errors, and zero workers after disposal. Full typed public-result hashes match after every action in each condition's separate baseline/candidate diagnostic passes. Wide-definition fixtures have 18 actions; long-label fixtures have 17 because their single category needs no Saved-definition paging action. Timing passes do not issue oracle row reads inside timed actions.

An independent post-collection audit recomputed each stored summary from raw samples, checked 20 complete pairs per condition with ten baseline-first and ten candidate-first pairs, matched all diagnostic phase hashes, checked fixture controls/cleanup and verified identical harness/dependency hashes across cohorts. No collection source or artifact change was accepted.

Whole-source comparison remains **fc0b7136 → 428d9093**, covering the 29 later commits. The original 2c4062ee baseline failed prerequisite healthy-render qualification; its failure and the earlier component evidence remain separate. Wide roots store 128 category and 25 formula definitions with pivot output disabled; this is not a benchmark of 25 calculated formulas. Long-label cases use 1,024 rows; wide cases use 2,000. These browser fixtures use in-memory filesystem shims on an interactive Mac. Results do not establish packaged Tauri acceptance, backend/chart performance, production SLOs, confidence intervals, or supported user/chart/table capacity.

[Combined receipt and per-file byte hashes](2026-12-02-linked-cumulative-complete-evidence/receipt.json), [independently recomputed summary](2026-12-02-linked-cumulative-complete-evidence/summary.json), [qualification receipts](2026-12-02-linked-cumulative-complete-evidence/qualification-receipt.json), [task-time coverage](2026-12-02-linked-cumulative-complete-evidence/task-time.json), and copied build manifests preserve the evidence. Compressed raw samples, separate diagnostics, metadata, summaries and completion markers are archived per condition. Runtime-object digests differ from raw JSON byte hashes. Full typed per-action oracles and frozen builds remain in the local paths recorded by the receipts; this is not a self-contained portable build bundle. The [runbook](2026-12-02-linked-cumulative-runbook.md) gives the parameterized reproduction command.

## Rust coverage

All four requested large Rust browser/variant combinations have passing diagnostic evidence. The original batch passed Chromium baseline/candidate and WebKit candidate; WebKit baseline hit a 60-second startup-readiness timeout before actions. A fresh baseline retry passed under the unchanged guard, with matching fixture/browser/result hashes and zero workers after disposal. The original failed batch remains incomplete and unmodified. See [Rust results and separate retry receipts](2026-12-02-linked-rust-large-results.md). These are single diagnostic replays, not repeated Rust latency/p95 estimates.
