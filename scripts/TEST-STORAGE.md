# Test-run storage closeout

Package test commands and the direct CI test commands run through `scripts/test-runner.mjs`. It creates owned scratch, records `RUNNING.json`, retains the test log separately, and invokes cleanup after success, failure, SIGINT or SIGTERM. Nested commands share the outer run. Receipts are in `.test-runs/<run>/STORAGE-CLOSEOUT.json`; that directory is ignored by Git.

Native builders use the same engine through `test-storage-cli.mjs begin/finish`. `--native-source` requires 30 GiB free on both the source and temporary volumes. Native closeout checks source identity and running compilers/apps before removing only generated `deps`, `incremental`, `build` and `.fingerprint` directories. It retains executables, installers and all evidence files, checking hashes before and after removal. Use `--keep manifest.json` for additional protected files: an array of `{ "path": "/absolute/path", "sha256": "..." }` entries.

Unknown ownership, changed protected hashes, busy trees or deletion failures produce an `INCOMPLETE` receipt and make an otherwise successful command fail with exit 70. A failed test retains its original exit status. Existing receipts are never overwritten. Abrupt power loss or SIGKILL cannot run teardown; retain `RUNNING.json` and reconcile that exact owned run at the next safe boundary.

The runner does not delete source trees, root native executables, personal profiles, old qualified evidence, shared runtime rollback state or arbitrary caches. Required evidence stays retained; there is no age-based pruning.

Run `pnpm test:storage` for real subprocess success/failure/cancellation and filesystem protection controls. Commands launched directly outside these entrypoints must explicitly use the supervisor or the begin/finish API.

Native caches present before a run are held as unregistered existing artifacts; their names alone do not make them disposable. Review those exact paths separately. Newly created owned caches can be removed after shutdown. Complete retained app bundles, including resources/signatures and internal symlink targets, are checked. External or ambiguous bundle links fail closed.

On Windows the test command enters a private, hidden Job Object at process creation. Closeout requires a matching OS accounting proof with zero active processes. Missing proof preserves scratch and reports incomplete. On Unix, cancellation escalates if the owned group ignores its first signal. Logs are sealed after process-tree shutdown and output-pipe closure; a pipe timeout is incomplete. Forced supervisor termination or power loss still requires reconciliation of the retained RUNNING record.

Containment compares canonical filesystem paths, including Windows short names and macOS case aliases, and treats only an actual `..` path segment as parent traversal. Protected aliases are checked before any deletion. Active Unix executables use canonical paths (Linux reads executable paths from procfs for the current UID); a basename-only process listing is insufficient.

Linux native cleanup reports `native_process_visibility: INCOMPLETE` and retains caches when the current user cannot inspect a process. Tests assert preservation in that environment; a passing test does not turn that receipt into cleanup success.

Managed POSIX browser and pivot fixture servers register their detached process group with the active run nonce, UID, PID, start time and executable identity before serving. The test runner closes and verifies these registered groups before declaring child teardown and deleting owned scratch. Missing or changed ownership leaves closeout incomplete. Windows retains its kernel Job Object proof. This registration is a lifecycle contract for managed test services, not an arbitrary-process sandbox.
