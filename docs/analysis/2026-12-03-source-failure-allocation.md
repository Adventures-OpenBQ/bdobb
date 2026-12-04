# Lazy source-failure collection: not a qualified tail fix

The candidate preserves the spread variant's wide-fixture median gains, but **does not establish a reliable incremental tail improvement**. Against original spread, Chromium wide p95 wins only 3/6 pairs; the 10k Chromium paired median is +2.3 ms, slower in both guard pairs (0/2 wins). Keep it experimental and do not promote it. No product patch was made; borrowing remains experimental and disabled.

This follows the [paced-tail diagnostic](2026-12-03-spread-paced-tails.md). Its largest Chromium GC overlaps occurred before category construction, an interval also containing input cloning, validation/compilation and source evaluation. The specific failure-collection site was a hypothesis, not a proved GC cause.

## Single change and correctness

Scratch overlay `spread-lazy-failures` composes the original private-data spread with one change in `evaluateSourceFormulas`: replace per-row `new Map([...cells].filter(...).map(...))` with synchronous `cells.forEach` and allocate a failure map only on the first failure. Cell evaluation, error objects/insertion order, dependencies, row/value ownership and category handling remain unchanged. No borrowing, cache, row/category mutation, forced GC or scheduling workaround.

**26 differential cases passed** across current, spread and candidate source components. Cases cover success/empty/no-source, mixed/all errors, incoming errors, blocked chains/cycles, schema collisions, duplicate rows, reserved IDs, source/error Map iteration order, fresh output containers and error-reference identity. Map order is checked with explicit key arrays; Node's Map deep equality alone would not prove it.

A temporary iterator counter, restored immediately and absent from Worker bundles, confirms the intended work reduction on the 2k/32-source fixture: original spread enumerates **2000 source-cell Maps / 64000 entries** during failure collection; candidate **0 / 0**. The source-cell Maps still exist in both variants; this counter measures enumerations, not allocated Map instances. The reference fails the zero-materialization assertion and the candidate passes. This is an iterator/materialization work budget, **not allocated bytes, retained heap or CPU savings**. Model/input setup is outside that counter.

## Frozen comparison and environment

Base remains `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`; baseline and spread Worker bytes match prior pinned artifacts. Candidate has its own recorded component/Worker digests. Functional checks precede timings. Every Worker action retains exact public serialization/output equality, independent totals/per-region facets and revision checks. Post-disposal input/store reads fail, pending client requests are zero and Workers terminate.

| Cohort | Worker sessions | Actions | Paired unit |
|---|---:|---:|---|
| Main wide2k / 32 sources / 64 extra columns | 36 | 1476 | Six balanced three-arm permutation blocks per engine |
| Guard 10k / eight sources | 12 | 204 | Two opposite-order three-arm blocks per engine |

Main runs first calculation + eight serialized burst + **32 paced updates** per Worker. Guard retains eight paced updates. Updates alternate accumulating source corrections and effective filters, with 250 ms waits after audits. Preparation is untimed; registration/application/rows/totals are inside elapsed time, later public-output audits outside. Repeated updates are clustered within Workers; primary statistics use session medians/p95/maxima. Fixed phase order, short duration, n6 main/n2 guard and no fresh A/A cohort limit inference. Earlier A/A data are context only, never pooled across windows.

Reservation: December 3, **9:58–10:10 p.m. Eastern** (December 4, 02:58–03:10 UTC). Actual launch was later within the fixed lease; it did not shift the deadline. The supervisor used absolute **03:09:30 UTC** collection cutoff, with owned cleanup due by 03:10. Functional setup, three 30-second quiet preflights, builds, collection and cleanup completed **637.348 seconds from the fixed lease start**. All four child stages exited zero, all owned groups had exited, and no cutoff/restart/extra cohort/extension was needed.

All **48 Workers /1680 actions** passed. **510 host samples including preflights** show zero recognized competing build/test/collector/hook jobs. Browsers, servers, samplers and supervisor exited. The sampler stores classified jobs and eight external CPU leaders, not every process. This is not an exclusive-host, thermal-control or device qualification.

After release, another owner disclosed that older V6 QA app **PID 29093**, source `f6fba5cc`, had remained open but idle during this lease and was quit afterward. Identity was verified at `2026-12-03T20:48:02.444317Z`; that is **not a start time**. Exact quit time was not retained; only post-release quit and subsequent `lsof` absence are established. There was no active native test/capture reported. A bounded check of all 510 preserved samples finds no matching stored rows, which does **not** prove zero CPU or absence of timing impact. No impact is established, no samples are excluded and no isolation claim is inferred.

## Wide results

Numbers are **paired median elapsed deltas in milliseconds**, treatment minus reference; negative is faster. Wins count independent paired sessions, not individual updates. Paired differences need not equal differences between marginal medians. All block/order observations remain in the receipt.

| Engine / comparison | Paced median (wins /6) | Session p95 (wins /6) | Session maximum (wins /6) |
|---|---:|---:|---:|
| Chromium spread vs current | −5.95 (6/6) | −2.80 (5/6) | +0.75 (2/6) |
| Chromium candidate vs current | −5.53 (6/6) | −3.15 (5/6) | +5.30 (2/6) |
| Chromium candidate vs spread | **−0.60 (4/6)** | **−1.80 (3/6)** | −1.40 (3/6) |
| WebKit spread vs current | −11.25 (6/6) | −14.00 (6/6) | −14.00 (5/6) |
| WebKit candidate vs current | −11.00 (6/6) | −17.00 (6/6) | −12.50 (6/6) |
| WebKit candidate vs spread | **−1.25 (4/6)** | **−2.00 (4/6)** | −3.50 (4/6) |

The median gains versus current remain mostly attributable to the existing spread variant. The new extraction step is a much smaller, inconsistent increment. Original spread's Chromium p95 also improves in this window, without any change to that artifact; this reinforces the intermittent nature of the earlier tail signal rather than proving the candidate cured it. Worst individual-event behavior remains mixed.

## 10k guard and disposition

| Candidate vs spread | Paced median delta (wins /2) | Session p95 delta (wins /2) | Session maximum delta (wins /2) |
|---|---:|---:|---:|
| Chromium | **+2.30 (0/2)** | +3.50 (1/2) | +3.50 (1/2) |
| WebKit | −1.75 (1/2) | +1.00 (1/2) | +1.00 (1/2) |

The work reduction is real, but it is not sufficient evidence for production adoption. Reject this candidate as a general tail fix. Preserve the original spread research and the diagnostic localization, with earlier adverse results intact. Do not add more speculative copying variants or claim a p95, CPU, memory or live-capacity improvement from this candidate.

Error-heavy performance, long lifecycle soak, cold-browser startup, packaged/native UI behavior and any combination with the separate aggregate-key experiment are unqualified. No further benchmark is included after this frozen comparison. Runtime: Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Chromium 151.0.7922.34, WebKit 26.5. No dependencies installed, no push, merge or deployment.

The archive retains source overlays, all original receipts and block/order observations, public output digests/first-block snapshots, materialization controls, supervisor cap/cleanup evidence and environment disclosure. Privacy-normalized stored text has distinct original/stored hashes; original scratch bytes are retained privately. Source and artifact hashes are independently checked before final documentation commit.

[Summary](2026-12-03-source-failure-allocation-summary.json) · [Raw receipt](2026-12-03-source-failure-allocation-raw.json.gz). Raw archive SHA-256: `215a7e26a899d856dd6018f1983b1d6720164befb2de2f0bf0f4fae8dfd50bc6`.
