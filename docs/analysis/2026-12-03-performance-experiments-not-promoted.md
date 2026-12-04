# Performance experiments that were not promoted

This record preserves the negative and mixed results from the v10 performance research in the parent chat and its related analytical-Worker, linked-table and snapshot-serialization chats. It adds documentation and archived evidence only. It does not enable a cache, change rendering, alter a protocol, or ship an experimental implementation.

**Several attempts reduced an operation count, allocation estimate or local phase while failing to improve the complete measured operation.** Other attempts helped some cases but regressed a guard. Those results are reasons to withhold these implementations, not evidence that the underlying concepts can never work.

The source review covered the chats **Bonsai rendering ideas for BDOBB**, **Analyze linked-table incremental execution**, **Research bounded snapshot serialization designs**, and the parent performance investigation. Their durable reports, recorded revisions and receipts are the evidence below; chat summaries alone are not treated as measurement data.

## Reading the results

- **Rejected:** this particular implementation failed its measured goal or a guard; do not revive it based only on its favorable subset.
- **Unpromoted:** gains exist, but repeatability, a guard, lifecycle coverage or tail behavior blocks general adoption.
- **Inconclusive or unmeasured:** no implementation-level performance conclusion follows. A blocked preflight, harness error or one startup timeout is not a rejected optimization.
- A negative elapsed delta means faster; CPU, renderer task time, elapsed time, sampled allocated bytes and post-GC heap are different quantities. Never add percentages from separate experiments.
- Most newer Worker experiments use frontend `f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`. Older reports use their own pinned historical source/overlay revisions. The rejected backend row-reuse trial uses `308045d8`. These are not a single integrated benchmark of today's merged release.
- Paired medians are used where the report specifies them. Older preparation/copy tables explicitly compare marginal medians; they must not be silently relabeled as paired effects. Sample p95s and small session-level p95 comparisons are descriptive, not production SLO or capacity qualifications.

## Backend attempts

| Attempt | Favorable observation | Blocking result and decision | Evidence |
|---|---|---|---|
| Reuse encoded snapshot rows in final JSON frames | In separate 8k diagnostics, enqueue encoding fell from 4.50 to 0.03 ms and encoding row-entry visits fell from 16k to 8k. Exact output and byte-limit checks passed. | Total snapshot process CPU did not improve: 210.24 to 211.97 ms marginal medians; median paired change **+2.21 ms / +1.00%**, lower in only 10/24 pairs. Chunk-stage traced peak grew 1.07 to 1.70 MiB; full-operation peak stayed about 5.82 MiB. Keep the simpler implementation. | [Trial report](2026-12-03-encoded-row-reuse.md), [raw records, memory controls and prototype](2026-12-03-encoded-row-reuse-raw.json.gz) |
| First nine-line exact-builtin wire fast path | Plain Python values avoided repeated native attribute discovery. | A separate byte-heavy control regressed about **10%**. That initial prototype was discarded. The corrected exact-bytes path subsequently qualified and shipped; it is not a failed change. | [Merged backend report, adverse-evidence section](https://github.com/Adventures-OpenBQ/openbq-docker/blob/a3bb639/docs/v10/wire-builtins-2026-12-03.md), [rejected prototype](https://github.com/Adventures-OpenBQ/openbq-docker/blob/a3bb639/docs/v10/wire-builtins-2026-12-03/rejected-prototype.patch) |

The encoded-row trial used synthetic prebuilt ticks through real production `Connection.produce`/queueing, fresh locked-runtime Python processes and alternating order on a shared host. It has 24 primary pairs, six A/A pairs, six separate phase pairs and four separate memory pairs. Its same-code paired CPU median was −0.93%. The small adverse total-CPU difference supports **no measured win**, not a statistically established universal slowdown. No 2k result or native throughput claim exists for this rejected trial.

## Preparation reuse and ownership

| Attempt | What it established | Why it did not ship | Evidence |
|---|---|---|---|
| Retain and clone a complete source preparation across aggregate edits | Source evaluations could be skipped with explicit input admission and a bounded logical retained-payload policy. | The 20-pair-per-case browser/native study generally increased data-ready latency. For the 10k fixture, Chromium source correction rose **24.0%** and filtering **28.4%** by marginal medians; post-GC Node heap after edits rose about **29.6 MiB**. Copies, accounting and retention costs remained in the measured path. | [Admission/work-count prototype](2026-12-02-pivot-preparation-admission.md), [negative end-to-end benchmark](2026-12-02-pivot-preparation-benchmark.md) |
| Borrow a preparation graph instead of copying it | Compared with ownership-only, 10k aggregate-edit marginal medians improved about 17.9% in Chromium and 9.7% in browser WebKit. | Corrections and filters worsened about **10–14%** in the same browser comparisons; broader lifetime/mutation coverage remained incomplete. Borrowing stayed experimental and disabled. | [Mixed copy/borrowing report](2026-12-02-pivot-copy-profile.md) |

The ownership-only arm in the second report **succeeded** and was later selectively carried into v10. It is not on the rejected list. An estimator's logical byte budget is not a JavaScript heap bound; zero counters at disposal are not proof of heap reclamation. The early [source-preparation operation-count report](2026-12-02-pivot-source-preparation.md) explains the prototype, not an independent latency win.

## Rendering and compositing

| Attempt | Favorable observation | Blocking result and decision | Evidence |
|---|---|---|---|
| Offscreen `content-visibility` on execution bodies | Chromium layers fell **240 to 101**, drawing layers 201 to 82. Interaction guards passed. | The four-pair scroll pilot was **+5.6 ms**, slower in 3/4 pairs; whole-workflow renderer task time rose about 3.9%. A layer-count reduction was not an application-latency improvement. Rejected. | [Containment and visibility pilot](2026-12-02-linked-containment-experiment.md) |
| `contain: layout paint` on the table scroll area | The first four-pair pilot showed scroll **−20.7 ms**, faster 4/4. | Fresh 20-pair cohorts did not confirm it: Chromium matched scroll **+12.1 ms**, slower 13/20; WebKit approximately **+0.3 ms**, slower 10/20. All 76 compatibility assertions passed, but correctness did not qualify the benefit. No CSS was promoted. | [Broader qualification](2026-12-03-paint-qualification-results.md), [all action results](2026-12-03-paint-qualification-actions.md) |

The broader Chromium containment result was order-sensitive: −1.0 ms with control first versus +16.7 ms with paint first. It withholds the pilot's gain; it does not prove an inherent 8.4% production regression. Pilot and broader cohorts remain separate. Renderer task time excludes Worker CPU and must not be called total application CPU.

## Category construction, runtime feedback and source allocations

| Attempt | Favorable observation | Blocking result and decision | Evidence |
|---|---|---|---|
| Generic `Reflect.ownKeys`/descriptor property-copy loop | Differential generic-copy semantics passed. | Standalone Chromium copy measurements regressed **+15.89 ms** wide2k and **+5.16 ms** source10k, with 0/6 wins each. Rejected before the main Worker candidate run. | [Category experiment: rejected alternative](2026-12-03-category-row-experiment.md) |
| Spread-copy the trusted, private normalized values container | Sampled wide category allocations fell about **77%**; wide filter updates were faster 15/16 pairs in both engines. | Fresh-Worker Chromium wide source correction was **+12.25 ms**, faster only 7/16. The generic category API was unchanged; the private-data candidate remained unpromoted. | [Category experiment](2026-12-03-category-row-experiment.md) |
| Copy trusted rows using normalized string keys and safe property definitions | Category sampled allocations fell about **33–35%**. Some WebKit and Chromium source-correction observations were favorable. | Chromium wide filtering was **+9.75 ms**, with **0/16 wins**. The later source-heavy and some WebKit windows also overlap unrelated build activity, limiting attribution. Rejected. | [Source-correction investigation](2026-12-03-category-source-correction.md) |
| Split recursive evaluator feedback with two factory-created instances | Tested a possible source/aggregate runtime-feedback interaction. | Chromium filtering stayed bimodal, paired **+2.30 ms**; no stable resolution. Rejected. | [Chromium filter investigation](2026-12-03-pivot-chromium-filter.md) |
| Duplicate independent source/aggregate evaluator bodies | Stronger diagnostic separation than factory instances. | Chromium source correction regressed **+10.60 ms** paired; WebKit sample tails also worsened. Rejected; interpreter duplication is not a qualified product design. | [Same report, separate overlay](2026-12-03-pivot-chromium-filter.md) |
| Lazily collect source-formula failures on top of spread | All 26 differential cases passed. The work-budget counter fell from **2,000 source-cell-Map enumerations / 64,000 entries to zero**. The source-cell Maps still exist. | Incremental Chromium session-p95 improvement versus spread won only **3/6** sessions; 10k Chromium paired median was **+2.3 ms**, slower in both guard pairs (0/2 wins). No reliable incremental tail fix qualified. | [Three-arm lazy-failure comparison](2026-12-03-source-failure-allocation.md) |

The spread variant was followed through [retained-Worker startup, burst and paced updates](2026-12-03-long-lived-worker.md), then a separate [32-paced-update tail investigation](2026-12-03-spread-paced-tails.md). Its typical wide-update gains reproduced; this is **not** a finding of “no benefit anywhere.” Startup A/A variation and mixed Chromium tails prevented broad promotion. The normalized-key loop's Chromium regression persisted in the retained-Worker study.

The later paced diagnostic placed the largest Chromium spikes primarily **before category construction**. GC-labelled elapsed overlaps occurred in that interval, but neither the allocating site nor a complete GC/JIT cause was proved. Disabling JIT and adding a 250 ms settling delay were diagnostic controls, not proposed product settings or fixes. Sampled allocation bytes are not retained memory, process CPU or reduced GC pauses.

## Invocation-local provenance-key reuse

The parent experiment cached canonical scope keys by exact scope-object identity inside one synchronous aggregate-evaluation invocation. Distinct objects still received canonical semantic keys; no cache survived the invocation. Work fell from **132 to 11 canonicalizations**, with **240k to 20k record-ID visits** on the diagnostic 10k fixture.

The complete comparison preserved output and cleanup across **532 Workers / 1,596 calculations**. It included 192 primary pairs, 24 control pairs, eight A/A pairs and four separate detail pairs. Nevertheless:

- All three 10k actions improved in each browser, about **10–21% median paired**.
- Wide2k WebKit actions improved about 9–10%.
- Wide2k Chromium aggregate edit regressed **+31.45 ms / +48.40% median paired**, and filtering **+23.50 ms / +31.00%**. Both order strata were adverse.

The application source was restored and general promotion was rejected. There is no browser-specific or row-count threshold workaround. [Full report and exclusions](2026-12-03-provenance-key-reuse-results.md), [archive manifest](2026-12-03-provenance-key-reuse-evidence/manifest.json), [archival candidate patch](2026-12-03-provenance-key-reuse-evidence/candidate.patch).

Offline analysis further localizes the saved Chromium penalty **before `viewReady`**, with subsequent row/total readout near-flat. The original detail pairs measured only the 10k case, so they cannot explain the wide-case difference. A follow-up phase harness has contracts and an earlier functional smoke, but its final revised smoke was blocked by a publication hook before Worker observations. **No new phase timings were accepted.** See [localization and pending diagnostic](2026-12-03-provenance-key-regression-localization.md). This is an unmeasured follow-up, not another failed optimization.

## Controls and failed runs that are not failed optimizations

- **Apparent WebKit Refresh/scroll tails:** separate medians suggested a slowdown, but matched 20-pair effects and fresh identical-code controls did not reproduce a consistent candidate penalty. The original adverse tails were retained. [WebKit controls](2026-12-02-linked-webkit32-controls.md).
- **Chromium scrolling:** a small adverse wall-time direction repeated, while scripting fell and layout stayed nearly unchanged. Separate traces identified layerization as a large shared cost, without a code-level cause. That led to the rejected containment experiments above; the controls themselves are not a proposed optimization. [Chromium controls and traces](2026-12-02-linked-chromium32-controls.md).
- **Rust diagnostic startup timeout:** the original four-attempt batch had three passing replays and one WebKit-baseline timeout before actions. A separate baseline retry passed all 18 actions under the unchanged timeout. Preserve both records; neither “all four original attempts passed” nor “the Rust candidate failed” is correct. [Original batch and separate retry](2026-12-02-linked-rust-large-results.md).
- **Invalid layer collection and hidden-control navigation:** zero layers from a collector installed too early are invalid evidence. A click on a collapsed/hidden Pivot control was a harness assumption. Corrected runs remain distinct in the [containment receipt](2026-12-02-linked-containment-evidence/receipt.json).
- **Idle esbuild and preflight blocks:** a maintenance-classification rejection does not measure an optimization. The first provenance comparison remained excluded; a prospective, identity-pinned observer revision used unchanged absolute CPU budgets and retained percentage anomalies. It did not rescue old timing rows. The [provenance report](2026-12-03-provenance-key-reuse-results.md) records this history.
- **Earlier pivot lookup variability:** identical-byte A/A and native/browser controls did not justify reversing the successful lookup implementation. [WebKit investigation](2026-12-02-pivot-webkit-investigation.md). Interrupted/overlapping lookup receipts remain [explicitly excluded](2026-12-02-pivot-source-lookups-excluded.json.gz).

## What this record does not reject

The shipped linked subscriptions/rendering changes and selected Worker ownership, lookup, private-total and scalar-measure improvements were retained in [BDOBB #141](https://github.com/Adventures-OpenBQ/bdobb/pull/141) and [#142](https://github.com/Adventures-OpenBQ/bdobb/pull/142). Snapshot chunk-byte accounting, cursor/schema improvements and corrected wire conversion were separately qualified in the backend. This record does not reclassify a whole successful change as failed merely because one workload or an earlier prototype was adverse.

In particular, completed-source-evidence detachment was retained as a reference-lifetime cleanup, not as a qualified Chromium latency fix. Borrowing was excluded from the production pivot PR. Proposed incremental graphs and work-count-only prototypes are not measured latency wins or demonstrated failures of an implemented graph.

## Reuse the evidence before repeating the experiments

1. Keep the complete-operation boundary and relevant guards. A faster copier or fewer key enumerations cannot substitute for an update-through-ready/readout result.
2. Treat fresh, retained, burst and paced Workers as different conditions. Repeated updates within a Worker are clustered, not independent trials.
3. Reproduce the adverse case and identify its phase before introducing another variant. Preserve same-code controls, balanced order, output/ownership oracles and unsupported-value fallbacks.
4. Separate coarse clocks, allocation sampling, CPU/V8 traces, Node forced-GC heap and counter-free elapsed/CPU runs. Do not pool instrumentation into a speed estimate or sum nested spans.
5. Publish favorable and adverse observations together. A failed guard is not repaired by dropping it, waiting for a favorable runtime mode, switching to a different browser, or reporting only separate medians.

## Archive and publication boundaries

[The publication manifest](2026-12-03-performance-experiment-archive-manifest.json) lists each copied source report/receipt, its original file/content hashes and the published file/content hashes. Machine home-directory prefixes are normalized; original identities remain distinct. Selected source-digest metadata fields are published as explicit `{"sha256": "…"}` objects, preserving the exact digest while distinguishing it from a credential. This is a metadata representation change, not an observation change. Historical nested receipt hashes describe their original packages; the publication manifest is authoritative for the files in this PR. Existing archives retain their own original-versus-stored hashes, source revisions, tools and exclusions. The provenance archive additionally records published payload hashes after this normalization. Prototype code inside documentation is archival and is not executed or enabled by this PR.

Reports that say “production unchanged” describe the experiment at its recorded time. Later selective promotion is called out above. Some archived drivers require historical revisions, local frozen artifacts, a pinned runtime or a native build cache that are not bundled here; this is an evidence archive, not a portable benchmark appliance. Source hashes or logical cleanup counters do not establish native/device coverage or memory reclamation.

Coordinated quiet windows recorded zero **recognized** competing jobs where stated; they did not make an interactive desktop isolated hardware. A later disclosure of an idle V6 QA app is preserved in the lazy-failure report: no stored sample for that PID does not prove zero usage or no effect, and no samples were excluded on that basis. The normalized-key study's positive and negative observations remain shared-host evidence where external builds were sampled. No physical-iPad, simulator, production-capacity or universal tail-latency claim is added by this documentation PR.
