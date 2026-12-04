# Pivot copy profiling and worker ownership experiment

Continue the throwaway prototype; product code/defaults stay unchanged.
First profile labeled structuredClone boundaries and preparation key/account/source
work, in isolated Node handler runs with exact full output parity. Report inclusive
phase times separately from net timing; instrumentation results are diagnostic,
not a new performance scorecard. Same 1k/simple and 10k/eight-source fixtures.

Use the measured dominant boundary to choose a small ownership experiment. The
worker's fresh calculated view has no external caller owner: test transfer into
its private result store without cloning the entire view again. All public
response clones and revision guards remain. Direct createResultStore callers must
retain the original copy contract. Keep the original prototype as reference.

If safe/needed, separately test borrowing preparation within that private worker
ownership instead of retained/hit copies. Prove no downstream mutation with an
audit mode: recursively freeze ordinary data and deny Map/Set mutators; verify
structuredClone can still copy public graphs. Exercise source/filter/model/error/
Page/checklist changes, old public responses, selection, acquired-input isolation,
input re-registration and disposal. Source/schema/statement exclusions remain.
Do not remove broad defensive clones without an explicit owner and test evidence.

Use temporary overlays, frozen source manifests and exact baseline public-output
oracles. Independent review before final counter-free timing/heap comparisons.
Start with Node/browser measurements and preserve native qualification boundaries;
no latency or memory claim until measured. Coordinate heavy jobs; no install,
product framework/cache, push, merge or deployment. Save reviewed raw receipts,
summary and report; local commit only.

Final ledger: the original instrumented large aggregate edit costs ~38 ms source
work versus ~64 ms copying a cache hit and ~76–79 ms copying the full view. Miss
retention copies add ~62 ms and accounting ~28 ms. Final profile has 30 paired
instrumented observations across six cases, outside the counter-free scorecard.

Review found error-envelope metadata aliasing on transferred views. The new
error-response-tampering audit reproduced it; a small metadata clone fixes it.
Selection tests now commit the returned selection before checking summary/export.
The 17-case guarded audit passes, including caller/default-constructor isolation.
The guard is an audit aid, not a complete immutability proof.

Ownership-only improves measured medians with no cache: large aggregate edit
Chromium 279.8 → 232.6 ms, browser WebKit 410.5 → 304 ms, native 327.5 → 247.5 ms.
Post-GC Node heap after 20 edits is 42.4 → 40.7 MiB. Borrowing vs ownership-only adds
aggregate speed but worsens correction/filter latency; keep it experimental.
Primary timing is 360 pairs over three engines; borrowing is 240 pairs over two
browsers. All 600 paired public outputs and independent action oracles pass.
Twenty-four heap processes match output hashes and dispose counters to zero.
The primary candidate's worker bytes match the borrowing comparison's baseline;
native/browser worker bytes match too. All retained timings have guards/counters
disabled; pilots are excluded. Twenty-one focused tests, lint, shipped Wasm
freshness and independent review pass. No product source/defaults changed.
Final source/receipt hashes, headers and decoded privacy checks precede local commit.
