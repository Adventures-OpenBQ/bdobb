# Spread paced-tail investigation

User-authorized research spike, not a product patch. Borrowing remains experimental and disabled. Start with current v10 versus the original private-data spread; do not revive the rejected key-loop variant. Preserve prior frozen data and all adverse/new failed results separately.

Existing receipts narrow the largest paced excesses to application: Chromium spread's two slowest corrections took 108/97.2 ms overall with 98.6/88.5 ms in application and normal registration; WebKit's two slowest filters took 112/101 ms overall with 112/100 ms in application. Idle overshoot and bounded output retrieval do not explain these events. This does not yet separate Worker calculation/GC from response delivery, or prove a causal copy-path defect.

Prepare only in scratch while earlier linked/backend jobs own the lane. Require a new explicit clean reservation across all active owners, plus 30 seconds sampled quiet before each cohort. Preserve the existing host sampler's distinction between known active build/test/hook jobs and unrelated background services; do not kill services or equate an idle esbuild heartbeat with a build. Record foreign-job metadata/cwd without argv. Stop at a clean boundary if new competing work appears; no ad hoc restarts, deadline extensions or sample exclusions.

Frozen cohorts, sequential Chromium then WebKit:

- Smoke: both wide2k and sourceHeavy10k, one opposite-arm pair per engine/fixture, startup + two burst + two paced updates. Eight sessions/40 actions, functional only.
- Identical-code A/A: wide2k, two opposite-order pairs per engine; startup + eight burst + 32 paced updates. Eight sessions/328 actions.
- Main: current/spread wide2k, four opposite-order pairs per engine; same 41-action session. Sixteen sessions/656 actions.
- Guard: sourceHeavy10k, two opposite-order pairs per engine; original startup + eight burst + eight paced updates. Eight sessions/136 actions.
- Diagnostic: wide2k, two opposite-order pairs per engine, 41 actions. Eight sessions/328 actions, kept separate from counter-free results. Wrapper clocks each Worker request and response posting, plus calculation/category/store boundaries; host request clocks permit transport/delivery decomposition. Chromium also records lightweight V8/GC/timeline events with request/phase markers; WebKit has clocks only, no GC attribution.

Execution order is smoke → diagnostic → A/A → main → guard, so diagnostic setup is checked early. Each cohort uses fresh browsers; diagnostic timings never enter counter-free comparisons. No candidate changes after diagnostic inspection within this frozen set. Total budget approximately 12 minutes including five quiet preflights, setup and owned browser/server/collector cleanup. If the coordinator grants a different bounded slot, reduce scope explicitly before freezing; never silently truncate or expand measured cohorts.

Primary paired units are session-level paced median and p95 over 32 balanced updates, plus source/filter medians. Report every pair and relative order; individual updates remain clustered within Workers. Retain all per-position events and descriptive tails, not just medians. Two A/A pairs and four main pairs are a bounded diagnostic follow-up, not definitive tail qualification. Startup variability and fixed phase order remain limitations.

Keep exact existing counter-free Worker artifact hashes and source hashes; diagnostic bundles must have different recorded hashes and no borrowing hook. Full output/key-order equality, independent totals/per-region facets, advancing revisions, post-disposal store/input rejection, pending0 and Worker termination remain mandatory. Diagnostic state is excluded from public equality checks. No forced GC, arbitrary scheduling delay, cache, borrowing, new framework, product edits, dependencies, push or PR.

Only attempt a targeted implementation after a reproduced bottleneck and correctness-preserving hypothesis. A separate counter-free current/spread/candidate qualification would then need its own declared window; do not fit an unplanned fix into these cohorts. If the tail does not reproduce, or diagnostics cannot identify a safe remedy, document that outcome rather than adding speculative copying variants.
