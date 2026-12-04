# Whole-snapshot linked-table benchmark

The original `2c4062ee → 428d9093` cohort failed healthy-render qualification; see the [qualification report](2026-12-02-linked-cumulative-qualification.md). Qualify `fc0b7136 → 428d9093` as a second whole-snapshot cohort for the 29 later commits. Keep the original failure and earlier component evidence separate. This does not measure backend/live-chart changes or experimental pivot caches.

The checkouts need dependencies matching the identical `pnpm-lock.yaml` and their verified ignored generated Wasm artifacts. Run `PIVOT_WASM_VERIFY_ONLY=1 node scripts/build-pivot-wasm.mjs --verify` in each. The harness refuses production drift, unexpected untracked production files, lock mismatch, mislabeled engines, changed artifacts or bridge code, semantic differences and worker leaks.

From the checkout containing these benchmark scripts:

```sh
export LINKED_BASELINE_ROOT=/path/to/fc0b7136-checkout
export LINKED_BASELINE_REF=fc0b7136
export LINKED_CANDIDATE_ROOT=/path/to/candidate-checkout
export LINKED_OUTPUT=/tmp/linked-cumulative-qualification
LINKED_PAIRS=1 node scripts/benchmark-linked-cumulative.mjs > /tmp/linked-cumulative-qualification.log 2>&1
```

The default matrix covers Chromium/WebKit, 8/32 cards, TypeScript/Rust, 2,000 rows and a wide root with 128 categories/25 formulas. Each browser also runs 8-card TypeScript with 1,024 rows and long labels. TypeScript is the shipping release default; Rust selection is a diagnostic build override.

Qualify all conditions with one pair before collecting 20 pairs. Reuse the exact frozen build artifacts to avoid rebuilding:

```sh
export LINKED_ARTIFACT_ROOT=$LINKED_OUTPUT/artifacts
export LINKED_OUTPUT=/tmp/linked-cumulative-measured
LINKED_PAIRS=20 node scripts/benchmark-linked-cumulative.mjs > /tmp/linked-cumulative-measured.log 2>&1
```

Each output directory must be new. No resume or automatic retry: preserve a failed run and choose a fresh output after investigation. `LINKED_CASES=chromium-typescript-8-wide` selects one condition for harness debugging; do not present a reduced matrix as the default full run.

There are eight optimized builds, 20 diagnostic replays and 420 timing replays in the default measured matrix, including discarded warm-ups. Run serially on a quiet host; do not run other tests/builds/benchmarks concurrently. Keep raw failed runs. Initial qualification timings establish harness operation, not a tail-latency claim.

Outputs include `run.json` (host, dependency versions and harness hashes), per-build manifests/source/artifact hashes, `samples.json`, `diagnostics.json`, compressed typed canonical correctness oracles, `summary.json`, `report.md` and a final `complete.json`. An absent `complete.json` means the matrix did not complete. The runner never pushes or publishes.

Complete logical result hashes are compared across snapshots. Absolute revisions are recorded separately, with active/requested and parent/source equality checked within each snapshot. Typed canonical oracles retain distinctions lost by plain JSON; compare stored semantic hashes rather than re-hashing lossy JSON representations. Diagnostic counts are attempted main-thread calls and outgoing worker RPC requests, not measured native instructions or successful computations.

Visible action time includes automation round trips and intended UI/store readiness. Quiet time adds a worker-response quiet barrier and is recorded separately; CPU covers the latter interval. No oracle row reads occur in the timed action. Startup is a fresh browser context, with a warm browser process and filesystem. Chromium post-GC page/worker heaps are outside timing; missing measurements are null with reasons. Browser fixtures live in memory, so their heaps are not native filesystem/process RSS. WebKit browser checks are not packaged Tauri acceptance. No capacity/SLO claim follows from this local replay.

Each diagnostic replay deliberately delays one read by 350ms and proves that the quiet barrier waits for its reply. It writes one full typed oracle per action; records retain hashes/revisions, keeping the 32-card case below Node’s single-string limit. An untimed coordinator control selects one row and checks a known nonempty revenue sum. Shared owner edits use `applyCardParams`/`setGroupsDisabled`; the masked viewer update seeds a simulated incoming dashboard file and calls `syncDashboard`, measuring reload and propagation rather than the remote owner’s authoring UI.
