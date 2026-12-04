# Wide-case provenance-key regression: saved-receipt localization

This is an offline analysis of the existing qualified comparison, not a new timing run. The archived candidate remains experimental; tracked application source is unchanged. The next diagnostic is owned by the linked-table chat, with root coordinating host scheduling and independent review. No new optimization is proposed before phase evidence exists.

## Request-ready versus readout

Each cell is the median of per-pair candidate-minus-baseline elapsed changes in milliseconds. `applyReadyMs` ends when the Worker reports the calculated view ready; `dataReadyMs` includes subsequent public reads. The readout column is the paired difference of those two intervals. Medians do not add linearly across columns.

| Browser | Wide 2k action | Apply-ready delta | Data-ready delta | Subsequent readout delta |
|---|---|---:|---:|---:|
| chromium | aggregate-edit | +31.85 | +31.45 | -0.30 |
| chromium | source-correction | -12.35 | -12.45 | +0.05 |
| chromium | filter-change | +24.05 | +23.50 | -0.20 |
| webkit | aggregate-edit | -6.50 | -6.50 | +0.00 |
| webkit | source-correction | -10.00 | -8.50 | +0.00 |
| webkit | filter-change | -7.00 | -8.50 | +0.00 |

The Chromium aggregate-edit and filter-change penalties are already present before ready; subsequent public readout is near-flat. This localizes the observed difference to the request/calculation path, without distinguishing source evaluation, totals, layout, GC or JIT.

Chromium aggregate-edit baseline apply-ready ranges from 59.1 to 68.1 ms (median 60.8), while the candidate ranges from 55.3 to 103.1 ms (median 91.5). Filter-change baseline ranges from 68.7 to 86.7 ms (median 73.1), versus candidate 67.0 to 118.8 ms (median 97.95). The candidate has fast and slower observations in both order strata. Source-correction is variable in both implementations and must remain a predeclared guard. None of these distributions identifies a GC or compiler cause.

The previous instrumented pairs cover only the 10k aggregate-edit case, so they cannot explain the wide-case regression. The new fixed protocol keeps ordinary timing and coarse instrumentation separate, retains same-code controls, and reports disjoint compile/source-plus-categories/grand-totals/layout/residual partitions. Aggregate evaluation nested within each partition is descriptive and must not be added to its parent; pre-total filter-scope aggregate evaluation also needs visibility.

## Evidence and status

Original accepted report SHA-256: `fec5d53b5bd30ba2bafc514de85359e8a98359be70d7bf534d2169411e646c37`.

Candidate source SHA-256: `2824a6c1f6deaf4f06935964191283825a91e66658fd732fcb099b88b7a0659b`.

Existing comparison and exclusions: [experiment report](2026-12-03-provenance-key-reuse-results.md).

No new accepted timings have been collected. A fresh coordinated window is required; active Portfolio release implementation is not assumed paused merely because a process snapshot is quiet. The new functional smoke is a correctness check and cannot qualify a performance claim.

### Diagnostic preparation checkpoint

The separate phase harness has been reviewed for exact baseline/candidate injection, disjoint and nested phase accounting, unchanged-source checks, acceptance after cleanup, and absolute collection/cleanup deadlines. The implementer reports nine passing phase/deadline/supervisor contracts. The original 36-Worker functional smoke passed, but the final revised harness has not completed that qualification: its next preflight stopped on a recognized Python publication hook before any Worker observations. That blocked receipt remains separate. No observer bypass or policy relaxation is authorized to make the smoke pass.

Final revised smoke and the 280-Worker / 840-calculation diagnostic (104 accepted pairs, separate from warmup pairs) remain pending a genuine coordinated boundary. No all-owner lease or hold is active. Production source remains unchanged.
