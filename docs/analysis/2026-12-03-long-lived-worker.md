# Long-lived analytical Worker: startup, burst and paced updates

The original **spread** category-copy experiment is promising for typical wide-table update time in a retained Worker. It wins every paired burst/paced phase-action session median in both Chromium and WebKit. The **key-loop** alternative still regresses Chromium and is rejected. Neither ships: first-calculation controls vary substantially, and observed paced-update tails remain higher with spread. Borrowing remains experimental and disabled; product code is unchanged.

## Clean collection and correctness

Current release was pinned to `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`. Every accepted Worker bundle matches the preceding experiment's exact baseline/spread/key-loop bytes. The source hashes were verified during collection. The experimental overlays only change category-row construction on private normalized source values; the generic API and ownership boundaries remain as in the preceding experiments.

After all identified backend, arts-charts, portfolio and MapLibre owners acknowledged cleanup and a hold, collection ran in the reserved **December 3, 2026, 4:55–5:07 p.m. Eastern** window and finished early at approximately **5:03 p.m.** Each cohort passed a 30-second quiet preflight. Accepted collection has **409 periodic/action-boundary host samples plus 21 preflight samples, with zero recognized competing build, test, collector or publication-hook jobs**. Desktop/background services remained active; this is coordinated quiet, not exclusive hardware or thermal isolation. Metadata sampling cannot exclude short unsampled or unrecognized work.

Four earlier receipts remain separate: one partial smoke run interrupted by foreign Vitest activity and three preflight-only blocks from later tests/builds/hooks. None contributes to accepted timing or correctness totals. No foreign process was interrupted. No accepted cohort was repeated, and no adverse observation was excluded.

| Accepted cohort | Worker sessions | Checked actions | Purpose |
|---|---:|---:|---|
| Smoke | 12 | 60 | Both engines/fixtures/all arms; short functional sequence |
| Identical-code A/A | 16 | 272 | Four wide-fixture opposite-order pairs per engine |
| Main | 72 | 1,224 | Six three-arm permutation blocks per fixture/engine |

All **1,556 actions** passed independent totals and per-region facet-count oracles, advancing revision envelopes, and exact paired public outputs including JSON key order. The checks cover ready metadata, rows, totals, facets, warnings, chart data and presented export. Every session rejected both store and input reads after disposal, had zero pending client requests, and terminated its Worker. Browsers, HTTP servers, samplers and collectors closed. These are functional lifecycle checks, not retained-heap or leak measurements.

## What was timed

Each main/control session keeps one Worker for **17 actions**: its first registration/calculation, eight serialized burst updates without an intentional idle delay, then eight updates with a minimum 250 ms delay after the previous audit. Updates alternate source corrections and effective cost filters. Corrections accumulate in row zero and clear the filter; filter thresholds alternate 5000/10000. Both inputs and calculation revisions advance where appropriate.

Request construction is outside elapsed timing. Initial timing includes Worker construction/module startup; all timings include registration when needed, model application, rows and totals. Full output audits follow each action outside its reported interval, influencing subsequent heap/GC state. The unused common benchmark-telemetry message shim is identical across arms; no synthetic zero counters are used as evidence. No calculation/GC profiling, layout probe, sort-reuse or borrowing hook is enabled.

The paired unit is each **session's median for a phase/action**, with six paired blocks per cell. The four corrections or filters inside a phase are repeated observations, not independent trials. All six three-arm permutations balance positions and relative order. Engines and fixtures run sequentially; absolute cross-engine comparisons are not controlled platform rankings.

These are short retained-Worker sequences, not an hours-long lifecycle soak. First calculation in a new Worker is not a cold browser/OS/cache experiment. Burst means sequential validated updates, not concurrent overload. Paced updates are not a 4 Hz capacity test: calculation and audit time also separate arrivals. Phase order is fixed, so Worker age, cumulative updates and pacing are confounded.

## Wide fixture results

Wide input has 2,000 rows, 32 source-formula steps and 64 extra columns. Table entries are paired median elapsed deltas versus current v10, in milliseconds; negative is faster. Wins are out of six sessions. See the summary for both relative orders and every block.

| Engine / phase-action | Spread delta (wins) | Key-loop delta (wins) |
| chromium / startup/initial | -1.45 (3/6) | +12.35 (1/6) |
| chromium / burst/source-correction | -4.53 (6/6) | +10.62 (0/6) |
| chromium / burst/filter-change | -4.90 (6/6) | +10.10 (0/6) |
| chromium / steady/source-correction | -5.25 (6/6) | +10.65 (0/6) |
| chromium / steady/filter-change | -3.92 (6/6) | +10.40 (0/6) |
| webkit / startup/initial | -10.50 (6/6) | -1.00 (3/6) |
| webkit / burst/source-correction | -9.25 (6/6) | -2.25 (5/6) |
| webkit / burst/filter-change | -8.00 (6/6) | -2.50 (5/6) |
| webkit / steady/source-correction | -7.75 (6/6) | -3.00 (5/6) |
| webkit / steady/filter-change | -7.75 (6/6) | -3.50 (6/6) |

Spread wins both relative-order groups for all wide burst/paced phase-action cells. The first burst correction itself is also faster in 6/6 pairs: −3.0 ms Chromium and −8.5 ms WebKit. Thus the prior first-correction slowdown is not reproduced in this particular retained-Worker sequence. **This does not fix or invalidate the earlier two-warmup fresh-Worker result**: sequence, definition history and allocation/GC state differ.

The key loop's wide Chromium penalty persists across both update phases, despite its WebKit gains. It remains rejected. Spread's typical-update benefit is a reason for further qualification, not permission to promote it.

## Startup variation and tails

Identical-code A/A startup has Chromium paired median **−22.8 ms**, replica faster in all four pairs, with deltas −40.0 to −2.7 ms. WebKit A/A startup median is +0.5 ms, range −14 to +6 ms. Startup observations are therefore too variable to qualify an improvement; no cache/compiler cause is established. Chromium main spread startup ranges from −76.3 to +87.8 ms paired, despite its small median. First-calculation timing needs a stronger separate control before any startup claim.

| Engine / phase-action | Identical-code paired delta ms | Replica wins /4 |
| chromium / startup/initial | -22.80 | 4/4 |
| chromium / burst/source-correction | +0.08 | 2/4 |
| chromium / burst/filter-change | +0.97 | 0/4 |
| chromium / steady/source-correction | +0.20 | 2/4 |
| chromium / steady/filter-change | +0.30 | 1/4 |
| webkit / startup/initial | +0.50 | 1/4 |
| webkit / burst/source-correction | -1.50 | 3/4 |
| webkit / burst/filter-change | +0.00 | 2/4 |
| webkit / steady/source-correction | +1.50 | 0/4 |
| webkit / steady/filter-change | +0.50 | 1/4 |

A descriptive check of the **48 individual wide updates per engine/phase**, nested in six sessions, exposes an unresolved tail tradeoff. These pooled percentiles are exploratory summaries, not independent tail-latency qualification or confidence intervals.

| Engine / phase | Current p95 / maximum ms | Spread p95 / maximum ms |
|---|---:|---:|
| Chromium burst | 79.7 / 82.0 | 72.3 / 77.7 |
| Chromium paced | 79.5 / 89.0 | **84.4 / 108.0** |
| WebKit burst | 98 / 103 | 90 / 91 |
| WebKit paced | 90 / 101 | **92 / 112** |

Not every individual update improves. For example, Chromium's third paced update (a correction) has +4.1 ms paired median and only 3/6 wins. No trace was collected in this counter-free run, so it cannot attribute these events to GC. The earlier GC association remains a hypothesis for targeted diagnostics, not an explanation proved by these data.

## Source-heavy guard

The 10,000-row/eight-source-step fixture is less conclusive. It has no fixture-specific A/A cohort in this bounded protocol. Spread's Chromium burst correction/filter medians win only 3/6 pairs each; WebKit startup is +4 ms with 3/6 wins. Do not generalize the wide-fixture result into a universal improvement.

| Engine / phase-action | Spread delta ms (wins /6) | Key-loop delta ms (wins /6) |
| chromium / startup/initial | -1.20 (4/6) | +11.50 (0/6) |
| chromium / burst/source-correction | -0.67 (3/6) | +2.83 (1/6) |
| chromium / burst/filter-change | -1.62 (3/6) | -2.88 (3/6) |
| chromium / steady/source-correction | -3.95 (4/6) | -2.85 (4/6) |
| chromium / steady/filter-change | -2.82 (5/6) | +6.60 (2/6) |
| webkit / startup/initial | +4.00 (3/6) | +3.50 (2/6) |
| webkit / burst/source-correction | -3.50 (4/6) | -5.25 (5/6) |
| webkit / burst/filter-change | -5.75 (5/6) | -5.25 (5/6) |
| webkit / steady/source-correction | -5.00 (5/6) | -1.25 (4/6) |
| webkit / steady/filter-change | -8.00 (5/6) | -2.75 (3/6) |

## Disposition and reproducibility

Keep the original spread variant as the next research candidate; reject the key loop. Before any production qualification, examine the paced spread outlier events and first-calculation controls, then test a realistically longer retained-Worker sequence. Do not add another copying variant or enable borrowing on the strength of these results. No new measurement is included beyond the frozen protocol.

Main sessions lasted approximately **3.2–5.2 seconds**, with observed paced waits at least 250 ms. This test distinguishes retained-worker update phases; it does not establish hour-scale retention, sustained production capacity, stable p95 behavior or a pacing-only causal effect. Allocation savings belong to the [previous category experiment](2026-12-03-category-row-experiment.md), not a new allocation measurement here. The [preceding investigation](2026-12-03-category-source-correction.md) retains the older regressions and diagnostic traces rather than replacing them with this favorable sequence.

Runtime: Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Chromium 151.0.7922.34, WebKit 26.5. These are headless browser calculations, not packaged Tauri, physical iPad, simulator or renderer-frame measurements. No dependencies were installed and no product source, framework or general cache changed.

The raw receipt contains the three accepted cohorts, all four failed/blocked receipts, waiting/pre-reservation host metadata, the reservation, exact experimental overlays, source/artifact/harness hashes, emitted bundles, drivers and analyzer. It retains first-block complete public snapshots and every session's exact public-output SHA-256; full paired equality/order was enforced live for every action. Stored text normalizes private paths and scanner-sensitive comment patterns, with separate original/stored digests. Original scratch artifacts remain private for byte-level comparison. Restore the harness alongside the pinned repository/runtime and run `LONG_COHORT=smoke`, `aa`, then `main` with `node collect.mjs` from that repository root; a newly coordinated quiet window is still required. Never reuse the expired reservation.

[Summary](2026-12-03-long-lived-worker-summary.json) · [Raw receipt](2026-12-03-long-lived-worker-raw.json.gz). Raw archive SHA-256: `055523fa1afd86000bc74f7d555ac0eb22be6b35aaaa89b06d71f399c4101672`.
