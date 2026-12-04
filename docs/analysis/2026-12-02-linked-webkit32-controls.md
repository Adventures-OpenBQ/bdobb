# WebKit 32-card Refresh and scrolling controls

The apparent WebKit 32-card slowdown did **not reproduce** in a bounded interleaved control run. There is no demonstrated code-level cause for a product change from these observations. The original 20-pair records, including slow tails, remain unchanged.

## Existing 20-pair interpretation

The original separate medians showed Refresh 1,805 → 1,870ms and cached scrolling 153 → 151ms, with worse candidate sample p95s. The matched pairs give a different picture:

| Action | Median candidate-minus-baseline within pairs | Median paired candidate/baseline | Candidate slower |
|---|---:|---:|---:|
| Source Refresh | −8.8ms | 0.995 | 9 / 20 pairs |
| Cached scroll sequence | −0.3ms | 0.998 | 10 / 20 pairs |

A difference between two unpaired medians is not the median of paired differences. The collected candidate Refresh tail includes large positive differences in pairs 4 and 5; scrolling also has isolated large differences. None were removed. These remain observations to investigate, rather than sufficient evidence that the candidate consistently slows either operation.

## Same-artifact and baseline/candidate controls

Reused the exact frozen TypeScript timing artifacts and existing full application replay. Four measured identical-candidate A/A pairs and four measured historical-baseline/candidate A/B pairs were interleaved, with alternating replay order and two separate discarded warm-up pairs: 20 full replays in total. Each full replay exercises all 18 wide-fixture actions. The two target actions are summarized below; all action measurements are retained in raw records.

| Target | Identical-candidate A/A: median paired B−A | Baseline/candidate A/B: median paired candidate−baseline |
|---|---:|---:|
| Source Refresh | +37.2ms | +3.1ms |
| Cached scroll sequence | −3.2ms | −0.6ms |

Refresh A/A differences ranged from −56.8 to +76.8ms; A/B differences ranged from −31.8 to +46.7ms. Scrolling A/A differences ranged from −19.7 to +6.9ms; A/B differences ranged from −5.2 to +6.1ms. The repeat shows no consistent candidate slowdown beyond same-artifact variation. Four pairs per comparison do not estimate p95 reliably, establish statistical significance, prove the absence of a small regression, or rule out occasional stalls. No new tail-latency claim follows.

A/A arm A and arm B both execute candidate `428d9093` with identical artifact hashes. A/B arm A executes qualified baseline `fc0b7136`, and arm B executes candidate `428d9093`. Arms are explicitly distinguished from actual source variants in the receipts. Pair-type order alternates between rounds, as does arm order; this reduces confounding by collection order without making the host a controlled lab.

All replays passed exact final logical-result equality within each pair, per-action intent/readiness checks, one selected row, the exact 2,001,000 filtered total, zero page errors and zero workers after dashboard removal. Source/artifact hashes and the full harness were checked before/after the run; no instrumentation, build, dependency or product behavior was changed. The source comparison and fixture are the same as the [completed shipping cohort](2026-12-02-linked-cumulative-complete-results.md): 32 cards, 2,000 rows, 128 saved root categories and 25 saved formulas, pivot output disabled.

## Decision and remaining work

Keep product behavior unchanged for these two WebKit observations. Report both separate medians/p95s and paired summaries; preserve the original slower tails. The measured work avoided on equivalent parameter ordering and width-only edits remains independently supported by all six TypeScript conditions.

The older Chromium 32-card scrolling observation is separate: median paired candidate/baseline is 1.075, with 15/20 candidate-slower pairs. Its median renderer TaskDuration changes by about +3ms and ScriptDuration by about −0.9ms, while visible latency rises about 16ms. That warrants its own matched control/profile if pursued; the WebKit controls do not validate or dismiss it. Bonsai's duplicate all-row-total opportunity concerns enabled pivot calculations, so it is not a demonstrated cause in this disabled-pivot linked-table fixture.

[Receipt and file SHA256s](2026-12-02-linked-webkit32-controls-evidence/receipt.json), [all replay records](2026-12-02-linked-webkit32-controls-evidence/records.json.gz), [target paired summary](2026-12-02-linked-webkit32-controls-evidence/summary.json.gz), [run metadata](2026-12-02-linked-webkit32-controls-evidence/run.json.gz), [completion marker](2026-12-02-linked-webkit32-controls-evidence/complete.json.gz), [runner with normalized local paths](2026-12-02-linked-webkit32-controls-evidence/runner.mjs) and [collection log](2026-12-02-linked-webkit32-controls-evidence/run.log) preserve this separate evidence. The raw executed script remains at `/tmp/linked-webkit32-controls-r1.mjs`, and local collection files at `/tmp/linked-webkit32-controls-r1`. Published runner home paths use `<user-home>` and include repository license headers; the receipt retains its original executed-script byte hash. Runtime-object completion digests are distinct from archived-file SHA256s.

The subsequent [Chromium controls and scrolling traces](2026-12-02-linked-chromium32-controls.md) investigated that separate lead.
