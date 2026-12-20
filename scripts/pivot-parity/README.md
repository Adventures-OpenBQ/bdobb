# Desktop pivot parity probe

Run from the repository root on a Mac with the existing native build toolchain, offline Cargo dependencies, and a verified pivot WASM build. Use a fresh, absolute CARGO_TARGET_DIR on a volume with space for a cold native build. Keep logs and the verified example binary outside disposable caches. Follow the repository storage closeout policy.

```sh
pnpm install --frozen-lockfile --ignore-scripts
export CARGO_TARGET_DIR="$PWD/../pivot-parity-target"
export POLARS_MAX_THREADS=2
sh scripts/pivot-parity/build.sh
PIVOT_WASM_VERIFY_ONLY=1 node scripts/pivot-parity/run.mjs
```

The runner binds 127.0.0.1 port 46483, starts a hidden incognito Tauri development window, and stops the server after completion. The example compiles the production registry and native commands into a QA-only process. The window uses the production worker clients. The Vite test plugin posts telemetry only where the pivot consumes a prepared aggregate. A changed instrumentation site fails the run. There are no simulated calculations or committed changes to production modules.

The TypeScript worker is the reference. Each comparison checks the view, paged rows in reverse fetch order, group detail, totals, selection summary and source, full and selected exports. Only request IDs are excluded. Fresh native cases require a request and actual consumption. Cached cases require consumption without a new request. Fallback cases require neither. The suite also checks stale revisions after cancellation, rejection of a formula cycle, and six linked selection states through a three-card graph.

Do not interpret these checks as general native formula, SQL, sorting, totals or export support. Only eligible grouped aggregates run in Polars. Edits are complete input replacements. This is a bounded correctness probe, with no timing, UI interaction or memory assertions. A successful run prints QA true with per-case evidence and exits zero after checking the IPC counts.
