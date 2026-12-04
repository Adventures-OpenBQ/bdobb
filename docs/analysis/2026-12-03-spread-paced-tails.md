# Spread paced-update tail investigation

The original spread variant retains its typical wide-fixture update gains: paired paced medians improve **4.6 ms in Chromium** and **8.5 ms in WebKit**, with 4/4 wins in each engine. WebKit's previous tail regression does not repeat. Chromium's session p95 remains mixed. Diagnostics locate its largest excesses inside calculation, predominantly before category construction; they do not identify the category copier or result store as the main stalled interval.

No product change or borrowing activation follows from this run. One upstream source-failure allocation candidate was subsequently tested in a separate clean comparison and did not qualify as a reliable tail fix; see the [follow-up results](2026-12-03-source-failure-allocation.md). This report's five cohorts remain frozen and are never pooled with that later candidate run.

## Frozen collection

Pinned v10 source `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`, exact prior counter-free baseline/spread Worker bytes. Coordinated reservation December 3, 2026, **9:14–9:26 p.m. Eastern** (December 4, 02:14–02:26 UTC); all collection and owned cleanup completed around 9:24 p.m. All known owners acknowledged the hold. No failed or partial cohort was repeated in this lease.

| Cohort | Worker sessions | Checked actions | Role |
|---|---:|---:|---|
| Smoke | 8 | 40 | Both fixtures/engines, short functional sequence |
| Diagnostic | 8 | 328 | Both engines' Worker clocks; Chromium-only lightweight GC trace |
| Identical-code A/A | 8 | 328 | Two opposite-order wide pairs per engine |
| Main | 16 | 656 | Four opposite-order wide pairs per engine |
| Guard | 8 | 136 | Two opposite-order 10k pairs per engine |

All **48 sessions / 1488 actions** passed exact public output/key-order parity, independent totals and per-region facets, advancing revisions, store/input rejection after disposal and pending0 checks. Owned Workers terminated, browsers/HTTP servers/samplers/collectors closed. **490 periodic/boundary/preflight samples** contain zero recognized competing build/test/collector/hook jobs. Each cohort includes a 30-second quiet preflight. Background desktop services and unrecognized/unsampled work remain limitations; this is not exclusive-host isolation. No physical device, simulator, packaged Tauri or renderer-frame coverage is claimed.

Wide input: 2000 rows, 32 source steps, 64 extra columns. Each main/control/diagnostic Worker runs first calculation, eight serialized burst updates, then **32 paced updates**, alternating visible source corrections and effective filters, with at least 250 ms after the preceding audit. Guard retains eight paced updates on 10000 rows/eight source steps. Input construction is untimed; transport/registration, application, rows and totals are timed. Full output audits follow outside the elapsed interval but affect later state. Fixed phase order and changing Worker age prevent pacing-only causal claims.

Primary units are **session-level** paced median/p95/maximum, not pooled independent updates. Main n4 and A/A n2 are small follow-up samples. Diagnostic clocks, console markers and tracing may change allocation/timing and never enter counter-free comparisons. No forced GC or scheduling workaround is used.

## Counter-free results

Entries are paired candidate-minus-current median deltas; negative is faster. A/A uses byte-identical Workers. Every block and relative order remains in the machine receipt. Median deltas are computed from paired differences, not differences between marginal medians.

| Cohort / engine | Paced median ms (wins) | Session p95 ms (wins) | Session maximum ms (wins) |
|---|---:|---:|---:|
| A/A Chromium | +0.08 (1/2) | −3.25 (1/2) | −7.70 (1/2) |
| A/A WebKit | −2.75 (2/2) | +4.50 (0/2) | +5.00 (0/2) |
| Main Chromium | **−4.60 (4/4)** | +6.45 (2/4) | +11.25 (2/4) |
| Main WebKit | **−8.50 (4/4)** | **−7.50 (4/4)** | **−10.50 (4/4)** |
| Guard Chromium | −0.85 (1/2) | +2.70 (0/2) | +2.70 (0/2) |
| Guard WebKit | −3.00 (2/2) | +5.50 (1/2) | +5.50 (1/2) |

Chromium main p95 deltas by block are **+16.3, +28.5, −3.4, −5.6 ms**. Both orders occur among the early adverse and later favorable blocks. This is persistent evidence of occasional Chromium spikes, not a uniformly slower spread path. WebKit main p95 deltas are −14, −3, −4, −11 ms; its previous pooled tail increase does not reproduce here. Neither the small controls nor the mixed 10k guard supports universal p95/capacity qualification. Individual outliers and earlier adverse receipts remain retained.

Source/filter medians also retain the wide gains: Chromium burst −4.68/−6.03 ms and paced −4.08/−5.75 ms; WebKit burst −6.00/−5.50 ms and paced −9.00/−8.00 ms. All these cells win 4/4 except WebKit burst filter, 3/4. Startup remains recorded but is not a qualified improvement target.

## Diagnostic localization

Diagnostic-only wrappers correlate each request with Worker handler/posting clocks and calculation/category/store boundaries. Host-minus-handler time combines queueing, cloning/deserialization, precision and host scheduling; it is not pure IPC. Chromium request/phase trace markers identify the Worker thread. Complete-X GC-labelled intervals are clipped and unioned rather than summing nested events. These are lower-bound elapsed overlaps, not CPU samples or proof that one allocation caused GC. WebKit has clocks but no GC attribution.

Three largest paced Chromium spread diagnostic events:

| Data ready ms | Handler ms | Calculation ms | Category ms | Store ms | Pre-category GC union ms | Category GC union ms |
|---:|---:|---:|---:|---:|---:|---:|
| 124.8 | 113.6 | 112.8 | 3.9 | ~0 | 18.53 | 0 |
| 110.1 | 100.1 | 99.5 | 3.1 | ~0 | 14.73 | 0 |
| 102.4 | 93.1 | 92.6 | 5.4 | 0.1 | 11.91 | 0.57 |

Their host-minus-handler application residuals are 2.6/0.5/0.5 ms; response posting is at most 0.1 ms in these events. Baseline also has correction spikes with pre-category GC overlaps 12.11/13.25/13.66 ms. Thus a general upstream preparation/allocation issue is plausible, while a category-copy/store/transport-only fix is unsupported. GC overlap does not explain the entire excess. The pre-category interval includes input cloning, model validation/compilation and source evaluation; finer allocation-site attribution is not available from these boundaries.

WebKit's largest spread paced diagnostic event is 94 ms with 77 ms handler, 76 ms calculation, 3 ms category, ~0 store and 1 ms host residual. Its earlier 112 ms filter spike did not recur in this diagnostic sequence. No WebKit GC inference is made.

## Next targeted experiment

[Source evaluation](../../src/lib/tableModel/formulaEvaluation.ts) currently extracts per-row failures using `new Map([...cells].filter(...).map(...))`, even when all source formulas succeed. That creates avoidable success-path materialization before category derivation. The prepared candidate changes only this extraction to synchronous `cells.forEach` with a failure map allocated on the first failure. Its rationale is allocation reduction in a plausible region, **not a proved allocation-site cause**. It preserves the original spread, cell evaluation, error objects/order, dependency metadata and ownership; no cache, borrowing or row/category mutation.

See [candidate protocol](2026-12-03-source-failure-allocation-plan.md). The subsequent [three-arm results](2026-12-03-source-failure-allocation.md) passed functional error/order/alias controls and the deterministic materialization budget, but do not establish a reliable tail improvement over spread alone. No further copying variants or ad hoc cohorts are part of this completed diagnostic run.

Runtime and retained evidence: Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Chromium 151.0.7922.34, WebKit 26.5. Counter-free and diagnostic artifacts/source hashes, all session observations/public snapshot digests, first-block snapshots, host metadata and the original Chromium trace are retained separately. Published stored text normalizes private paths and scanner-sensitive patterns, with distinct original/stored hashes; private originals remain retained for byte comparison. Production source and dependencies remain unchanged.

[Summary](2026-12-03-spread-paced-tails-summary.json) · [Raw receipt](2026-12-03-spread-paced-tails-raw.json.gz). Raw archive SHA-256: `12bba44e932134a657dd2cdda201931c47013363c61c2acb57246e6579abfbf4`.
