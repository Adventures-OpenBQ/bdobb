# Cumulative benchmark qualification

The original whole-snapshot comparison `2c4062ee → 428d9093` has **no accepted timing pairs**. Its instrumented baseline renders React ErrorBoundaries even while all worker results report ready and no `pageerror` fires. The collector stopped during cached scrolling. No overall latency, heap, Rust or WebKit improvement follows from that failed run.

The initial four-build Chromium/8-card boot control observed:

| Whole production snapshot | Optimized timing build | Instrumented counter build |
|---|---|---|
| `2c4062ee` | no rendered errors in this one boot | React #185 in `other2` |
| `428d9093` | no rendered errors in this one boot | no rendered errors in this one boot |

Two full diagnostic attempts also observed initial ErrorBoundaries in `other1`/`other2`. This does not establish a failure rate or prove uninstrumented production always fails. Pointer preposition and declared-width controls did not reliably remove the failure; a viewport scan had one clean width but several failing widths, so no viewport was selected to conceal it.

The compiled stack points to the measured-header/selection-gutter layout update. The existing [subscription analysis](2026-12-01-view-subscriptions.md) documents the same fractional measurement feedback loop and the prerequisite correctness fix in `fc0b7136`. That prior isolated subscription comparison included the fix on both sides. This cumulative harness keeps complete source revisions; it does not transplant that file into the old baseline.

The harness now rejects rendered card ErrorBoundaries explicitly, independently of worker readiness and `pageerror`. A regression test covers the false-ready case. Cached scrolling also warms overlapping ranges before requesting exact cached viewport positions; the earlier sparse jumps could leave measurement gaps.

A second whole-snapshot cohort is being qualified from **`fc0b7136 → 428d9093`**, covering the 29 subsequent commits. The earlier 11 commits (including one documentation commit) remain separate component/correctness evidence. These cohorts must not be combined into one session-wide speedup percentage. This is a benchmark-cohort change, not a product fix or deployment.

The [runbook](2026-12-02-linked-cumulative-runbook.md) reproduces the collector. Set `LINKED_BASELINE_REF=fc0b7136` and use a complete checkout of that commit for the qualified cohort. Keep the original failed receipts alongside any successful cohort. A missing `complete.json` means collection did not finish.

Compressed browser control receipts and hashes of the local failed logs are in [qualification evidence](2026-12-02-linked-cumulative-qualification-evidence/receipts.json). The backend/chart session-wide scorecard (`openbq-docker/docs/v10/session-wide-benchmark-2026-12-02.md`) is a separate measurement window and baseline family; it cannot supply missing cumulative frontend latency evidence.

## First revised-cohort smoke

Chromium, TypeScript, eight cards and 2,000 rows passed all 18 actions in both optimized timing builds and both separate counter builds. All counter-phase logical hashes match across variants; the final timing-pass logical hashes match too. Both variants’ counter replays pass the real delayed-read quiet-barrier control. All four replays pass one selected row, the exact 2,001,000 filtered revenue total, and zero remaining workers after dashboard disposal. This is a qualification smoke, not the requested 20-pair result or a p95/capacity claim.

[Compact raw smoke records](2026-12-02-linked-cumulative-qualification-evidence/qualified-chromium-typescript-8-smoke.json.gz) retain each action, counters/CPU, semantic hashes, absolute revisions and page/worker heap availability. Full per-action typed oracles remain in the local smoke directory. The remaining 32-card, Rust and WebKit cases still require qualification before accepting the default matrix.
