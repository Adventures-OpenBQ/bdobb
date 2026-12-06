# Test-run storage closeout

Package test commands and the direct CI test commands run through `scripts/test-runner.mjs`. It creates owned scratch, records `RUNNING.json`, retains the test log separately, and invokes cleanup after success, failure, SIGINT or SIGTERM. Nested commands share the outer run. Receipts are in `.test-runs/<run>/STORAGE-CLOSEOUT.json`; that directory is ignored by Git.

Native builders use the same engine through `test-storage-cli.mjs begin/finish`. `--native-source` requires 30 GiB free on both the source and temporary volumes. Native closeout checks source identity and running compilers/apps before removing only generated `deps`, `incremental`, `build` and `.fingerprint` directories. It retains executables, installers and all evidence files, checking hashes before and after removal. Use `--keep manifest.json` for additional protected files: an array of `{ "path": "/absolute/path", "sha256": "..." }` entries.

Unknown ownership, changed protected hashes, busy trees or deletion failures produce an `INCOMPLETE` receipt and make an otherwise successful command fail with exit 70. A failed test retains its original exit status. Existing receipts are never overwritten. Abrupt power loss or SIGKILL cannot run teardown; retain `RUNNING.json` and reconcile that exact owned run at the next safe boundary.

The runner does not delete source trees, root native executables, personal profiles, old qualified evidence, shared runtime rollback state or arbitrary caches. Required evidence stays retained; there is no age-based pruning.

Run `pnpm test:storage` for real subprocess success/failure/cancellation and filesystem protection controls. Commands launched directly outside these entrypoints must explicitly use the supervisor or the begin/finish API.
