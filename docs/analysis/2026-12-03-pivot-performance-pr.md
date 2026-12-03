# Pivot calculation performance: v10 PR carry

This PR carries six retained changes onto public `release/v10` at `3eccc482`. It excludes the research branch's live-chart, linked-table rendering, benchmark prototypes and borrowed-data preparation. Borrowing remains experimental; no experimental borrow switch is introduced here.

## Behavior

- Transfer a fresh schema-1 analytical view into the Worker result store rather than cloning the complete calculation graph again. Ordinary caller-owned views, legacy tables and statements retain their clone boundary. Revisions, response metadata and public deliveries stay isolated.
- Prepare source graph checks and first-match column lookups once per evaluation invocation, preserving duplicate-column and validation behavior.
- Prepare aggregate input/provenance column lookups lazily within each invocation.
- Reuse successful scalar configured measures only within the exact calculation-scope object and invocation. Copy consumer metadata; errors and non-scalar results remain independently evaluated.
- Reuse a private unsplit grand total only when its rows and calculation context match; execution-specific normalization retains its own calculation.
- Detach completed source-read evidence from the owned result pool and its universe without clearing a map held by a separate experimental caller.

The current public release also contains optional analytical sort reuse. This carry preserves its capture, admission, reservation and candidate paths. The new Worker ownership entry point delegates to the existing private result-store constructor; sort candidates continue using that constructor. Sort reuse remains controlled by the release's existing experimental budget.

## Provenance and evidence limits

Donor commits from the local research branch: ownership `d98834d8`, source lookups `7ca937d4`, unsplit totals `3d86c1cf`, aggregate lookups `eeccab0e`, scalar measures `fba8243e`, completed-evidence cleanup `36dfbfb8`. The original branch remains preserved locally. These changes were carried selectively rather than merging its unrelated history.

Prior research measured improved WebKit calculation behavior and reduced repeated work, with exact output and ownership checks. Scalar measure inputs fell from 77 to 33 in its targeted fixture. Chromium wide-filter timings remained mixed/bimodal; evidence cleanup was retained as an ownership/lifetime improvement, not a demonstrated Chromium latency fix. Those measurements belong to their original research revisions and are **not a speed claim for this carry onto the current release**. No universal latency or capacity improvement is claimed.

Later allocation profiling at `e641d2da` identified category entry-array construction as a candidate. That is not included: reducing sampled allocations alone does not establish faster rendering.

## Current qualification

Fresh current-release qualification: `pnpm exec vitest run --maxWorkers=4` passed 11,554 tests with 48 skipped (611 files passed, 7 skipped). This includes the five carried regression suites and the existing optional sort-reuse suite. Typecheck, lint and the production Vite build passed (existing chunk-size warning). Independent read-only integration review found no Important/Critical issues.

The first launch used an old installed Vitest and was stopped. Dependencies were synchronized offline to the unchanged frozen lockfile. The next run found stale ignored WASM from the original branch; the artifact verifier confirmed it, and the pinned existing Rust/wasm-bindgen tools rebuilt it with a passing emitted-module smoke test. After rebuilding, the default-concurrency run had two unchanged Statement-panel five-second timeouts (11,552 passed); the complete four-worker rerun passed without changing tests or timeout thresholds. Earlier runs remain setup/timeout evidence rather than accepted qualification. Chromium/WebKit/native paired performance requalification on this new base remains outstanding; keep the PR draft until that boundary is explicitly resolved. No new benchmark is required merely to prepare the draft, and previous benchmark counts must not be relabeled as current validation.
