# v10 linked-table performance port

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prepare a reviewable draft PR against current public `release/v10` containing the verified linked-table work-avoidance fixes.

**Architecture:** Port only the application and regression-test changes from `2c4062ee..428d9093`, resolving against the current release APIs. Preserve current provenance, acquisition, permissions and provider behavior. Experimental source-preparation caches, chart work and containment CSS are excluded.

**Tech Stack:** React, TypeScript, Zustand, Vitest, pnpm.

**Spec:** User-selected port to current release/v10; historical measurements in the original candidate report describe fc0b7136 to 428d9093, not this port.

## Global constraints

- Base: `3eccc482` (public release/v10 at preparation).
- No dependency/version changes, chart changes, merge or deployment.
- Keep real data/selection/revision changes, explicit Refresh, pending results and source/permission changes correct.
- Preserve existing public-release provenance and discarded-answer lifecycle behavior.
- Coordinate heavy checks with the other chats; retain historical measurement limits.

## Review focus

- Width-only edits must avoid row/total requests while expanded groups remain intact.
- Equivalent parameters must preserve results; real input/permission changes must still acquire.
- Pending/stale replies must remain fenced; no duplicate reads before React publication.
- Dashboard/card isolation must not hide changed source, selection or permission state.
- Deleted owners and hidden drawers must release subscriptions/observers and transient state.

## Tasks

- [x] Establish current-release baseline with frozen dependencies and full Vitest run.
- [x] Apply the source-only cumulative patch; resolve changed release code manually rather than replacing whole files. The diagnostics-only fixture is excluded; regression tests retain their current release fixtures.
- [x] Run focused regression tests for table result publication, equivalent sources, runtime keys, card subscriptions, coordinator eligibility and deletion lifecycle; repair integration issues without adding a new cache/revision protocol.
- [x] Run full tests, typecheck, lint, build and scrub/header gates on the port. Document any baseline failures separately.
- [ ] Review final diff and prepare a draft PR with actual port validation and clearly historical benchmark evidence. Push only the focused branch after checks pass; preserve both worktrees.
