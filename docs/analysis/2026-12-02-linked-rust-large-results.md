# Large Rust diagnostics and separate WebKit retry

These are diagnostic-engine checks, separate from the [completed 20-pair shipping TypeScript benchmark](2026-12-02-linked-cumulative-core32-results.md). The requested four serial attempts used 32 cards, 2,000 rows, 128 saved category definitions and 25 saved formula definitions at the root, with pivot output disabled. Saved definitions do not mean 25 formulas were calculated. Whole-source refs were `fc0b7136598bce5bf1926aaeaa291b2d77ab01ab` and `428d909337f1c35830e1bb8b64559f51a19dbdb9`.

| Attempt | Result |
|---|---|
| Chromium baseline | All 18 actions and correctness/cleanup controls passed |
| Chromium candidate | All 18 actions and correctness/cleanup controls passed |
| WebKit candidate | All 18 actions and correctness/cleanup controls passed |
| WebKit baseline | Startup readiness timed out after 60 seconds; no actions ran |

The original three completed replays have the same exact final semantic hash and fixture hash. Each verified actual Rust/Wasm loading, current revisions, one selected row, the exact 2,001,000 filtered total, no page errors, and 32 workers before disposal / zero afterwards. Full typed public results were captured after each action. Harness hashes were independently rechecked after the fourth attempt stopped. The batch has no completion marker and must not be described as four passing tests or a completed WebKit comparison.

The failed attempt recorded no page or network errors. This establishes a readiness timeout, not its cause; the run did not capture enough startup state to diagnose the cause. The existing 60-second guard was retained. No product change or timeout relaxation was made to obtain a pass. The host timing lane was explicitly released for the waiting pivot batch; retries remain stopped during that reservation.

Chromium diagnostic counters confirm the width-only improvement also reaches Rust: baseline requested rows/totals once each; candidate requested neither. Candidate WebKit likewise requested neither. Equivalent parameter ordering took about 15.9 seconds in the single Chromium baseline observation and 34 milliseconds in the candidate observation. These instrumented single observations are diagnostic evidence only, not repeated median/p95 estimates or a shipping-engine speedup claim. Chromium JS heap is available in the raw records; WebKit CDP heap is unavailable and recorded as null with a reason.

[Receipt with raw-file SHA256s](2026-12-02-linked-rust-large-evidence/receipt.json), [three full records](2026-12-02-linked-rust-large-evidence/records.json.gz), [compact summary](2026-12-02-linked-rust-large-evidence/summary.json), [run metadata](2026-12-02-linked-rust-large-evidence/run.json), [runner with normalized local paths](2026-12-02-linked-rust-large-evidence/runner.mjs), and [failure log](2026-12-02-linked-rust-large-evidence/failure.log) preserve the evidence. Runner paths describe this machine; frozen artifacts and streamed per-action typed oracles remain under `/tmp/linked-rust-large-four` and the qualified build directories, so this is not a self-contained portable build bundle.

The five other shipping TypeScript conditions subsequently completed their repeated collections; see the [completed shipping report](2026-12-02-linked-cumulative-complete-results.md). Neither this partial Rust batch nor the completed Chromium TypeScript cohort establishes packaged Tauri acceptance, native RSS, supported chart/table capacity, or a full-series speedup.

## Separately collected WebKit baseline retry

After the user requested a retry and the timing lane was released, a fresh WebKit baseline attempt passed all 18 actions. Startup was approximately 26,976ms under the unchanged 60-second guard. It matched the previous WebKit candidate's exact semantic hash, fixture hash and browser version, verified actual Wasm loading, selected-row and 2,001,000 total controls, and terminated all 32 workers. Thus all four requested browser/variant combinations now have passing diagnostic evidence, collected across the original batch and this separate retry. The original batch remains incomplete and its timeout is retained; no records were overwritten or pooled into repeated timing statistics. Passing on retry does not establish the original timeout's cause.

[Retry receipt and byte hashes](2026-12-02-linked-rust-webkit-retry-evidence/receipt.json), [record](2026-12-02-linked-rust-webkit-retry-evidence/records.json.gz), [metadata](2026-12-02-linked-rust-webkit-retry-evidence/run.json), [completion marker](2026-12-02-linked-rust-webkit-retry-evidence/complete.json), [runner with normalized local paths](2026-12-02-linked-rust-webkit-retry-evidence/runner.mjs), and [log](2026-12-02-linked-rust-webkit-retry-evidence/retry.log) preserve this distinct attempt. Full per-action typed oracles remain at `/tmp/linked-rust-webkit-retry-r1`. The lane was then released for a short backend validation window before the remaining TypeScript collection.

Published text runners, failure logs and copied build manifests use `<user-home>` in place of machine-specific home directories. Receipts retain both original and published byte hashes; local originals remain unchanged. Script digests in run metadata describe the original executed script. Use the parameterized runbook for a fresh machine.
