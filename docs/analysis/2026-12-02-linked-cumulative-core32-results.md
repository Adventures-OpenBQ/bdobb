Completed shipping coverage: [all six TypeScript conditions and separate Rust validation](2026-12-02-linked-cumulative-complete-results.md).

# Linked-table benchmark: 32-card measured results

**Twenty valid paired trials completed** for the shipping TypeScript engine in Chromium: 32 cards, 2,000 local CSV rows and a shared dependency graph. Whole production snapshots are `fc0b7136 → 428d9093`, covering the 29 later commits. The root stores 128 category and 25 aggregate-formula definitions; pivot output is disabled, while promoted filters and the table/editor flows remain active. This measures table execution, metadata and rendering flows, not a 25-formula calculation workload.

The strongest improvement is equivalent source-parameter key reordering: median 1,025 → 33ms, about 31× faster in this fixture. Other actions are mixed; there is no universal UI speedup.

| Action | Baseline median ms | Candidate median ms | Baseline sample p95 ms | Candidate sample p95 ms |
|---|---:|---:|---:|---:|
| independent card title | 61 | 54 | 99 | 70 |
| root width drag | 429 | 427 | 491 | 446 |
| open Saved editor | 119 | 123 | 163 | 143 |
| cached table scroll | 145 | 161 | 233 | 223 |
| effective group B | 1,021 | 1,027 | 1,483 | 1,457 |
| Refresh corrected source | 1,526 | 1,579 | 2,106 | 2,153 |
| equivalent parameter ordering | 1,025 | 33 | 1,364 | 38 |

Startup median was 1,313 → 1,311ms. Width timing includes per-frame native pointer pacing and the real 300ms save debounce. Cached scroll is a five-position sequence after warming. Its median was worse (145 → 161ms), despite a slightly lower sample p95; no cached-scroll latency improvement is established. Real filter changes and Refresh remain roughly unchanged or slightly worse here.

## Work, main-thread task time and memory

Separate counter builds at the same 32-card fixture show:

| Trigger | Baseline → candidate |
|---|---:|
| Equivalent parameter key ordering: source acquisition | 1 → 0 |
| Same: worker model applications | 4 → 0 |
| Width-only edit: row / total requests | 1 / 1 → 0 / 0 |
| Independent title edit: snapshot reads | 518 → 169 |
| Same: model validation calls | 322 → 129 |
| Same: runtime-key derivations | 192 → 2 |

These are attempted main-thread function calls and worker RPC requests, not successful native instruction counts. Both cached-scroll diagnostic sequences issued zero worker requests. Residual metadata work still scales with card count.

Median summed Chromium main-thread TaskDuration over the action-plus-quiet intervals was 2,191 → 2,058ms (about 6% lower). TaskDuration is renderer task time, not total application/worker CPU. Separate counter-pass post-GC page-plus-worker JS used heap remained essentially flat, about 231.2 → 231.0MiB. Heap figures are one diagnostic observation per variant, exclude native RSS, and follow correctness reads.

## Correctness and collection

All 40 accepted measured replays passed exact logical-result hashes, current active/requested/source revision checks, selected-row controls, the exact 2,001,000 filtered total, no page errors/external requests, and zero workers after dashboard disposal. Complete public results were additionally compared after every action in separate counter passes. Timing passes issue no oracle row reads inside the measured action.

The original continuous run was interrupted for another fork’s backend timing window. Original pairs 0–13 were retained; pair 14 onward was conservatively excluded, including the announcement boundary and interrupted portion. Pairs 14–19 were rerun in their original AB/BA order after another discarded warm-up pair. Sources, artifacts, harness hashes and browser version were checked again. Thus there are 20 accepted pairs, two collection blocks and two discarded warm-up pairs. Original interrupted receipts remain preserved; no paused trial contributes to these statistics.

Medians and nearest-rank sample p95 are descriptive on an interactive Mac. No confidence interval, production SLO, vendor-network or supported-capacity claim follows. Browser filesystem shims hold the fixture in memory; this is not packaged Tauri acceptance. The older `2c4062ee` baseline failed the known gutter-rendering qualification, so these results cannot be presented as the entire earlier optimization series.

[Receipt and raw-file SHA256s](2026-12-02-linked-cumulative-core32-evidence/receipt.json), [timing records](2026-12-02-linked-cumulative-core32-evidence/samples.json.gz), [separate diagnostic records](2026-12-02-linked-cumulative-core32-evidence/diagnostics.json.gz), and [all-action summary](2026-12-02-linked-cumulative-core32-evidence/summary.json.gz) retain the evidence. Receipt runtime-object digests are distinct from raw JSON file hashes; the sidecar records byte hashes of the copied files. Full per-action typed oracles remain in the qualified artifact/collection directories.

The other five shipping-TypeScript conditions subsequently completed 20 pairs each; see the completed-coverage report linked above. The user requested four large Rust diagnostic replays (32 cards, baseline/candidate in Chromium/WebKit); the original batch had three passes and a WebKit baseline startup timeout; a separate, unchanged-guard WebKit baseline retry subsequently passed all actions and cleanup. See the [separate Rust diagnostic results](2026-12-02-linked-rust-large-results.md). Those diagnostic attempts are not included in this completed cohort. See the [runbook](2026-12-02-linked-cumulative-runbook.md) and [qualification history](2026-12-02-linked-cumulative-qualification.md).
