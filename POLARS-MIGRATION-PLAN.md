# macOS CPU Polars migration

Goal — enable CPU Polars for qualified local tables in the macOS Tauri app with a reversible switch. The promotion candidate now defaults to CPU Polars on macOS with [local TypeScript rollback](src/lib/tableExecution/NATIVE_INPUT.md). Earlier qualification results below describe the opt-in build. Preserve existing dashboards and SQL behavior.

## Scope and stop conditions

Phase 3 uses codex/polars-mac-phase3-1218, a snapshot of codex/v5-polars-macos-1218 at 73e15cae plus qualification fixes. Freeze codex/v5-native-revalidate-1218 at e14e0016b58a96f5b60db1224291daf2bb026790. Its ancestor c13653f244c67e1ca6f0a1bd51a97c888ebfe4b1 was the live release/v5 tip at kickoff. No rebase required at that point. Never change release/v5 during qualification.

1. Establish parity. Inventory production paths against the pinned release. Assign each an actual native path or a TypeScript compatibility route, with a passing comparison or an explicit open item. Record one matched macOS comparison with identical inputs, concurrent dashboards, visible results, latency, GPU and total footprint. Stop benchmarking after that comparison. Exit when each supported production operation has correct results on one of those routes.
2. Integrate the macOS switch. Gate opt-in by platform and build, preserve ordinary acquisition and authorization, support safe fallback and TypeScript rollback, and leave dashboard formats unchanged. Exit after opening existing dashboards, changing engines and reopening without loss in the production app. Reject stale results, cancellation and access failures without retrying privileged operations.
3. Run the authorized regression suite and hosted CI on the isolated candidate. Review remaining defects and deployment coverage before changing defaults.
4. Later, decide whether to promote on macOS. Retain rollback. Assess other platforms independently.

## Resume protocol

Read POLARS-QUALIFICATION.md first. Verify branch, HEAD and live release tip. Keep the recorded baseline fixed and document any drift. Work only on the first missing acceptance check. A passing QA host is component evidence. Require the packaged app for the production gate. Update the ledger with the exact evidence and next blocker before handoff. Stop at the phase 3 gate. Publication is limited to the isolated CI branch. No endurance runs, speculative optimization, UI tuning, additional engine comparisons or release changes.

## Operator procedure

For an isolated macOS candidate build use the existing Tauri CLI on this branch with the normal macOS target and the following build options.

```sh
VITE_TABLE_ENGINE=polars VITE_NATIVE_ROWS=1 VITE_NATIVE_BINARY=1 pnpm tauri build --features native-polars --bundles app
```

Use a unique QA bundle identifier and an owned, seeded application directory for testing. Never point test automation at a personal profile. A release signing decision is separate. The qualification script uses an instrumented custom-protocol build, an isolated application identifier and an ad hoc signature.

In Settings → General choose **Table engine on this Mac**, then **Done**. Quit all app windows and relaunch. A single window cannot change engines in the middle of an operation. To roll back choose **TypeScript** and relaunch. If startup fails, use a TypeScript-only build to ignore the preference. No dashboard conversion, schema rewrite or data deletion is required. The setting is local to this Mac profile.

## Decision rule

Block promotion on any wrong value, silent precision loss, missing detail, stale revision, authorization bypass, lost setting or unexpected dashboard mutation. Record a guard stop as incomplete. Never use a component timing result as proof of end-to-end file ingestion. A TypeScript fallback counts only with matching output. Existing shared rendering changes stay fixed for the comparison. Separate performance work requires a new request.
