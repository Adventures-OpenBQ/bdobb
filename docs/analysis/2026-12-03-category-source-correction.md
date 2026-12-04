# Category source-correction investigation

No copy variant qualifies for adoption. Production remains unchanged from v10 `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`; borrowing remains experimental and disabled. The original spread experiment saves allocations but has an early Chromium source-correction regression. A new key-loop variant preserves smaller allocation savings and encouraging WebKit observations, but introduces an adverse Chromium filtering result. No source patch, cache or scheduling change ships with this report.

## Reproduction and diagnosis

The original private-data spread variant reproduced at a paired **+12.25 ms** on Chromium wide source correction (8 pairs; 4 candidate wins). Registration medians were 8.1 ms for both variants; the difference was within calculation/application before ready, rather than input registration or later row retrieval.

Heavy CDP CPU profiles materially disturbed execution, with action times reaching approximately 422 ms. Their sample totals include idle and stop-boundary work outside the measured action. They are retained for call discovery, not action CPU attribution or a compiler-causality claim.

A separate lightweight trace retained the bimodal behavior: +12.9 ms paired, 3/6 candidate wins. Trace/host clock offset drift was at most 218 microseconds; host end timestamps still have millisecond rounding. Clipping and unioning complete Worker GC intervals within the inferred action avoids double-counting nested events. Observations below 90 ms had median data-ready 70.1 ms and GC union 3.658 ms (5 observations); the other 7 had medians 109.5 ms and 17.360 ms. Incremental marking medians were 0.065 and 12.897 ms. **This is association, not a complete causal explanation**; mutator, barriers and tiering remain unisolated.

A separate 250 ms post-warmup settling control changed the distribution: paired −4.5 ms, 5/8 wins, but baseline-first order still had +3.2 ms median. Waiting is not proposed as a product fix, and this control does not replace the no-idle measurements.

Probe-only builds inspected actual retained Worker values using V8 intrinsics. At the inspected warm and corrected points, all three fixtures had fast properties, ordinary prototypes and equal maps across the baseline, spread and normalized-key reconstructions. This rules out a simple retained-output dictionary/map explanation at those points. It does not rule out transient shapes, inline caches or runtime feedback. No forced dictionary representation or source-adapter arity patch was attempted. V8's [property representation explanation](https://v8.dev/blog/fast-properties) supplies concepts, not proof about this execution.

## One follow-up variant

The private-keys variant copies the trusted normalized row with `Object.keys` and safe `Object.defineProperty` calls, reusing a descriptor locally. It retains fresh row/value containers, original nested-cell ownership, symbol omission, key order and special-key safety. The generic/default category API stays unchanged. The hypothesis concerns construction/allocation cadence; the probes do not support a map-change explanation.

All **198 labeled differential comparisons** passed, including source entry budgets, ownership, getters/proxies on generic inputs, special keys, ordering, errors and fiscal/sort fields. There were 320 main observations (16 opposite-order pairs per case), plus 80 identical-code A/A observations. Each action checked independent totals/membership and full paired public output/serialization order. Cleanup required rejection of reads after disposal, zero pending client requests and Worker termination. Synthetic telemetry zeros are not memory or cleanup evidence.

Paired elapsed deltas below are candidate minus current v10; negative is faster. These are **shared-host observations**, not isolated performance qualifications.

| Engine | Fixture/action | Delta ms | Candidate faster /16 | A/A delta ms |
|---|---|---:|---:|---:|
| chromium | wideSource2k / source-correction | -10.10 | 8 | +6.35 |
| chromium | wideSource2k / filter-change | +9.75 | 0 | -0.85 |
| chromium | sourceHeavy10k / source-correction | +2.50 | 7 | +16.45 |
| chromium | sourceHeavy10k / filter-change | +8.30 | 2 | +1.45 |
| chromium | simple1k / filter-change | +0.40 | 7 | -0.25 |
| webkit | wideSource2k / source-correction | -6.50 | 13 | -5.50 |
| webkit | wideSource2k / filter-change | -1.00 | 12 | -3.00 |
| webkit | sourceHeavy10k / source-correction | -3.00 | 10 | -7.50 |
| webkit | sourceHeavy10k / filter-change | -3.00 | 9 | +0.50 |
| webkit | simple1k / filter-change | -0.50 | 8 | +1.00 |

The Chromium wide correction median improved, but only 8/16 pairs won and order medians differed substantially (+8.8 ms baseline-first versus −26.05 ms candidate-first). Wide filtering was +9.75 ms with 0/16 wins. Neither is a reliable cross-workload improvement.

### Host activity audit

No observations were excluded or replaced. A/A had zero matching runner samples. Main collection had 42/61 samples containing external build-pattern processes: mostly idle Tauri iOS launcher nodes, plus an active Vite build reaching 293.4% sampled CPU. The two wide Chromium case windows and source-heavy correction window had no matching samples, including a two-second margin. Source-heavy filter and simple Chromium windows overlapped active Vite samples; WebKit wide correction also had active samples. Other WebKit windows contained idle launchers. Periodic executable-filtered sampling cannot exclude other native or unsampled activity, so the complete cohort remains shared-host evidence. It cannot establish isolated WebKit gains or quantify the affected regressions. The adverse wide Chromium filter result is retained and warrants rejection, rather than selecting only favorable results.

### Allocation diagnostic

Eight separate Chromium sampling profiles reused the exact main bundles. At 32 KiB sampling, including collected minor/major objects, wide category median sampled bytes fell 28.53→19.15 MB (**32.9%**); total sampled bytes fell 167.03→152.68 MB. Source-heavy category bytes fell 16.81→10.93 MB (**35.0%**), while totals were 312.52→309.69 MB. Unmapped stack-node samples remain explicitly unattributed. These are two-pair sampling estimates, not retained/peak memory, object counts, GC time or WebKit allocation coverage.

The prior spread experiment's approximately 77% category allocation reduction is a separate diagnostic, not a figure to combine with this candidate. Allocation reduction alone does not qualify either implementation for release. The [CDP protocol schemas](https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/js_protocol.json) define the sampling controls; they do not turn sampled allocation into retained heap.

## Method and disposition

The wide fixture is 2,000 rows, 32 formula steps and 64 extra columns; the other analytical fixture is 10,000 rows and 8 steps. The harness bundles the real Worker from frozen current-release modules, verifies imported source hashes and has no borrowing/preparation overlay. Each fresh Worker receives two registration/application warmups. Correction changes row-zero revenue by 700; filtering adds an effective cost filter. Time includes ready plus row/total retrieval; later facet/chart/export audits are untimed. This is an enabled analytical-output calculation benchmark, not a full paced UI interaction.

Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Chromium 151.0.7922.34 and WebKit 26.5 were used. Representation intrinsics occur only in probe builds. Main bundles contain no layout/preparation probe hooks. Original spread bundles match the prior frozen experiment; main and A/A baseline bytes match. Raw receipts retain all cohorts, logs, emitted bundles, profiles, trace clocks and per-order summaries. Privacy-normalized stored text has separate original/stored hashes; no measured numeric rows are redacted.

Backend and RPC chats explicitly released their timing windows before collection. Final owned browser/server/collector cleanup is complete; no further timing is planned. Headless WebKit is not packaged Tauri, physical iPad or simulator coverage.

Stop blind copy variants here. A useful next experiment would measure a long-lived Worker under explicit startup, burst and steady paced updates, with allocation/GC diagnostics separate from counter-free timings. This could test phase sensitivity without dismissing the reproduced early-update cost. Until a candidate improves both representative engines and preserves correctness, current production copying stays in place.

[Summary](2026-12-03-category-source-correction-summary.json) · [Raw receipt](2026-12-03-category-source-correction-raw.json.gz). Raw archive SHA-256: `a38fb5cb7f0c16d33d68e70dd5c4411cd419dffe5f5bca64fab5c04ef48c1b78`.
