# Invocation-local provenance-key reuse experiment

## Decision

Keep this candidate experimental. Application source has been restored byte-for-byte to `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`; no change was pushed, merged or deployed. Canonicalization work falls substantially, and 10k-row cases improve in both browsers, but two wide 2k Chromium cases regress in both order strata. A general promotion is not qualified.

The candidate and four regression tests are preserved in `docs/analysis/2026-12-03-provenance-key-reuse-evidence/candidate.patch`, with readable `.txt` source/test snapshots beside it. Applying the patch to the recorded base reconstructs the tested application change. Executed harness sources are retained in the compressed evidence; the original diagnostic workspace remains separate. Application tests were restored to the original production path.

## Change and correctness

A lazy exact-object key map lived only inside one synchronous `evaluateAggregateFormulas` call. The merger moved into that invocation; the original semantic key function and its fields remained unchanged. Distinct scopes still used canonical strings for semantic equality. No results, source indexes, borrowing, dependencies or public interfaces were changed.

Read-only call-path review found normal internal scope contents stable during an invocation; member resolution publishes new scopes. Arbitrary user getters/proxies mutating scopes during evaluation were not claimed immutable. Between-call mutations remained observable because the map was recreated. Tests covered one canonicalization per stable scope, nested company/record-set mutation between calls, separately resolved equivalent scopes with different insertion order, unequal constraints selecting identical records, and independent provenance arrays. The budget regression failed on the original implementation (five enumerations instead of one) before passing with the candidate.

Separate detailed diagnostics confirmed **132 to 11 key computations** and **240,000 to 20,000 record-ID visits** in the unfiltered 10k fixture in both engines. These are work counts, not wire bytes, distinct records, retained memory or capacity.

## Counter-free results

Each primary case used 16 balanced AB/BA pairs (eight per order), fresh Workers, two reacquisition/calculation warmups and one measured compound action. Source correction and filter changes also edit the margin formula. Deltas are candidate minus baseline; percentages are medians of per-pair percentage changes, not percentages derived from separate medians. Negative values indicate lower data-ready elapsed time.

| Engine | Case | Paired median delta (ms) | Median pair change | Candidate faster |
|---|---|---:|---:|---:|
| chromium | wideSource2k/aggregate-edit | +31.45 | +48.4% | 6/16 |
| chromium | wideSource2k/source-correction | -12.45 | -10.0% | 9/16 |
| chromium | wideSource2k/filter-change | +23.50 | +31.0% | 5/16 |
| chromium | sourceHeavy10k/aggregate-edit | -24.00 | -18.9% | 16/16 |
| chromium | sourceHeavy10k/source-correction | -22.10 | -15.7% | 16/16 |
| chromium | sourceHeavy10k/filter-change | -17.45 | -10.5% | 13/16 |
| webkit | wideSource2k/aggregate-edit | -6.50 | -8.7% | 15/16 |
| webkit | wideSource2k/source-correction | -8.50 | -9.5% | 14/16 |
| webkit | wideSource2k/filter-change | -8.50 | -9.6% | 12/16 |
| webkit | sourceHeavy10k/aggregate-edit | -34.50 | -20.6% | 16/16 |
| webkit | sourceHeavy10k/source-correction | -36.00 | -19.6% | 15/16 |
| webkit | sourceHeavy10k/filter-change | -32.00 | -16.3% | 15/16 |

Chromium wide aggregate-edit order medians were +31.45 ms and +15.20 ms; filter-change order medians were +23.60 ms and +12.10 ms. The regressions cannot be dismissed as order alone. Chromium 10k cases won 45/48 pairs; WebKit 10k cases won 46/48.

Identical-baseline controls were +0.55 ms paired median in Chromium and +7.50 ms in WebKit (four pairs each). They are small noise controls, not a confidence bound for unrelated cases. Three 1k controls (single-use/literal, errors, object-first) used four pairs per engine; their paired medians ranged from -2.40 to -0.85 ms in Chromium and -5.50 to 0 ms in WebKit. Controls do not erase the wide-case regressions. No tail, SLO, universal speedup or capacity claim is made.

## Qualification and environment

- 532 fresh Worker observations / 1,596 calculations including warmups. Accepted: 192 primary pairs, 24 control pairs, eight identical-code pairs and four separate detailed-diagnostic pairs. Warmups and diagnostic timings are not pooled into counter-free results.
- Exact serialized public output/key order, independent totals/filter oracles, revision envelopes, disposal/read rejection and zero pending requests passed for every replay. All collectors, browsers, HTTP server and sampler exited with no cleanup errors.
- Candidate full application suite: **11,837 passed, 48 skipped**; typecheck, scoped lint, production build and read-only code/harness review passed. Build emitted existing large-chunk warnings; JSDOM canvas warnings also appeared in the baseline run.
- Initial baseline: 11,833 application checks passed, with two failed Vitest suites caused by discovering untracked Node-only profiling contracts. Final full application gate used additive CLI exclusions for the two diagnostic script directories; their contracts ran separately. No application configuration was weakened.
- Node diagnostic/observer contracts: 29 passed after prospective observer v2. Separate forced 20 ms deadline guards verified cleanup with zero browser observations. The restored original aggregate/measure/scope check passed 61 tests.
- Functional browser qualifications (44 Workers each) are retained separately and make no performance claim.
- Runtime: Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Darwin arm64. Exact browser versions and package/lock, source, harness, artifact, candidate and enrollment hashes are in the receipt.
- Fresh coordinated window: December 3, 9:44–9:54 PM Eastern (December 4, 02:44–02:54 UTC); collection and cleanup finished early. All known owners explicitly held heavy work and were released after cleanup.
- 236 host samples, zero recognized competing jobs. Exact enrolled esbuild service plus parent used 0.12 CPU seconds. Two reported-percentage anomalies (.7%/.01-second increment and .4%/zero increment) were retained under unchanged absolute CPU budgets. This is an interactive shared-host comparison, not absolute host isolation or physical/native UI qualification.

## Observer revision and exclusions

The first comparison stopped during identical-code controls under the earlier percentage veto, before any candidate comparison. Its broad sample showed a ten-millisecond esbuild CPU increment with a reported 1.3%, but the failing monitor omitted contemporaneous known-process rows, so absolute-budget compliance cannot be reconstructed completely. That run remains unqualified and excluded.

Observer v2 (`absolute-cpu-after-admission-v2`) is a prospective revision: initial quiet admission still requires reported CPU no greater than 0.1%; afterward finite/nonnegative percentages are retained as anomaly telemetry and unchanged absolute limits govern. Limits remain 0.02 CPU seconds per process/sample, 0.08 combined in 30 seconds, and 0.8 combined for the whole cohort, with exact process/executable/parent identity and first-violation checks. Missing/restarted/unknown services and recognized build/test/hook jobs still fail. Failure samples now retain rows, counters, deltas and proposed budget totals; RED/GREEN tests also caught and corrected sticky-failure double counting. This tolerates tiny under-budget real work and cannot prove every command is a heartbeat.

The candidate and Worker artifacts are byte-identical across functional observer-v1/v2 qualifications and the final accepted comparison. No old timing was rescued or pooled. The failed comparison, both functional qualifications, expected deadline failures, frozen harness and raw accepted data are archived separately with original and stored SHA-256 hashes.

## Next research

Profile the wide 2k Chromium difference by source/aggregate calculation stage before changing the implementation again. In particular, test whether retaining a stable global merger and passing an invocation-local key cache explicitly avoids the regression, if phase evidence supports that hypothesis. The cause is currently unproven; no browser or row-count threshold workaround was added.

## Evidence

[Archive manifest and recomputed results](2026-12-03-provenance-key-reuse-evidence/manifest.json). The 23 deterministic gzip artifacts retain all raw receipts and frozen harness sources; raw accepted-report SHA-256 is `fec5d53b5bd30ba2bafc514de85359e8a98359be70d7bf534d2169411e646c37`. An independent read-only audit recomputed pair metrics/order strata, verified snapshot/source/harness/artifact hashes and reconstructed maintenance budgets. Machine-local full receipt: `/tmp/v10-provenance-key-compare-v2/report.json`.
