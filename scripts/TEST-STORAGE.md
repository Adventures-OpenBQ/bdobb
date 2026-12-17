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

## Standalone native build and release commands

`pnpm tauri:build` and `pnpm release <tag>` now enter the same native supervisor. The release owns the complete lifecycle: nested tests and the nested Tauri build share that owner, and caches remain until signing, notarization and artifact verification finish. Caller arguments are forwarded.

Default native evidence is retained outside the source checkout in `~/.bdobb-build-runs/<unique-run>/`, so creating a build receipt does not dirty the release source or enter its source/privacy scan. Set `BDOBB_BUILD_EVIDENCE_ROOT` to a dedicated retained evidence directory if needed. The log, `RUNNING.json` and `STORAGE-CLOSEOUT.json` are retained for successes, failures and handled SIGINT/SIGTERM. Keep these records with any qualified build.

The native supervisor retains and hashes executable files, full app bundles, DMG/IPA/MSI/DEB/RPM/AppImage/app archives and adjacent checksums before and after removing only newly created owned compiler-cache directories. Unregistered preexisting native caches are refused before compilation, preserving every file and link they might contain. Existing begin/finish contexts still fail closed with an INCOMPLETE receipt when cleanup encounters unregistered caches. A native command cannot inherit a non-native or different-source owner. Both Cargo target and intermediate-build directories are forced to the absolute `src-tauri/target`, including after Tauri changes working directory. External Cargo directory environment values, explicit target/build-directory or custom-profile flags, and forwarded Cargo configuration overrides are refused because those layouts have no ownership proof. Ordinary Tauri configuration before its Cargo-argument separator remains supported.

The 30GiB source/temporary-volume reserve and live-compiler/app, source identity, path and protected-hash checks remain mandatory. SIGKILL, power loss and unverified process shutdown cannot safely run cleanup: retain the running journal and reconcile that owned run later. Raw `pnpm tauri build`, direct `bash scripts/release.sh`, and arbitrary external build tools remain outside these two supervised entrypoints.

`pnpm test:storage` includes real package-command lifecycle controls using disposable repositories and tiny compiler/signing stand-ins. No personal app, provider key, production signing identity or qualified installer is used by those tests.

Positive native cleanup controls require the actual reserve and an idle host compiler. Under a detected host compiler they are skipped rather than labelled cleanup passes; a separate hold control checks zero removals and artifact preservation. Linux process-visibility refusals likewise retain their exact INCOMPLETE status. The runtime reserve, process and ownership guards are never disabled by these test dispositions.

Before any standalone native build starts, existing native executables, app bundles, installer archives, output links and explicitly protected paths inside the output trees cause a preflight refusal. Retain and hash-verify required outputs outside the build tree, or build in a fresh isolated checkout. This prevents the compiler from overwriting a qualified build before post-run cleanup can inspect it. Nested native commands reuse the already registered outer owner and may use outputs created during that same run.

No reuse of unregistered preexisting native caches is attempted by the standalone supervisor: it refuses them before launching the compiler, including caches with nested links. Previously generated caches belonging to the current outer run remain usable by its nested build steps.

Managed POSIX browser and pivot fixture servers register their detached process group with the active run nonce, UID, PID, start time and executable identity before serving. The test runner closes and verifies these registered groups before declaring child teardown and deleting owned scratch. Missing or changed ownership leaves closeout incomplete. Windows retains its kernel Job Object proof. This registration is a lifecycle contract for managed test services, not an arbitrary-process sandbox.
