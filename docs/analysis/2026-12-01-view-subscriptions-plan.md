# Scope table-view notifications by identity

2026-12-01 · reference a24db05b · continuing the rendering measurement plan.

The current 32-card diagnostic records 227 listener callbacks and 984 readView
calls for one title edit, despite only two StrictMode card render attempts.
Effective-group changes and Refresh notify the same unrelated render consumers.
These counts are callback work, not evidence of data recomputation or refetching.

Use a shared per-dashboard/card subscription bucket for consumers that read only
ViewState. On the existing global emit, check each subscribed identity once and
notify that bucket only when its immutable snapshot changes. Retain the existing
global API for coordinators and consumers of runtime params/group candidates;
those dependencies can change without a new ViewState. Migrate WidgetCard,
useTableResult and PivotToggle through one stable hook. Last unsubscribe removes
the bucket and the shared dispatcher when no buckets remain.

This is a bounded, conservative alternative to dirty-key tracking at every
mutation/publication site, which risks missing invalidations. Per-consumer
filtering would repeat the same identity check for each header/body consumer.
The shared bucket still scans all subscribed identities per emit; it is not
O(changed keys), and deep equality is unnecessary. React still decides rendering
from snapshot identity. No polling, revision, data/provider or coordinator
lifecycle semantics change.

1. Reproduce callback fan-out; add regression tests for identity isolation,
   initial missing-to-ready discovery, removal/disposal, unsubscribe and reuse.
2. Add the scoped API/hook, migrate the three pure-view consumers, and run focused
   tests and static checks.
3. Freeze benchmark probes and collect equivalent TS/Rust, 8/32-card pairs using
   the four changed existing files from a24db05b as the baseline. Assert source
   revisions, sampled rows, Refresh and saved presentation state as before.
4. Verify subscription cleanup with the lifecycle soak and run the full suite,
   build, staged-export scrub and headers. Retain receipts and commit locally.

Acceptance: fewer callbacks/snapshot reads for unchanged views, with unchanged
worker/acquisition counts and table revisions. No measured latency or heap claim.

## Prerequisite found during execution

The stricter body readiness check exposed a pre-existing fractional selection-
gutter feedback loop, independently of scoped subscriptions. A frame regression
failed with Maximum update depth before changing the main table/colgroup back to
a fixed declared 32px input. Actual measured geometry still aligns sticky cells
and totals. This fix is shared by both subscription benchmark variants. Final
receipts exclude all provisional/error-boundary runs.

Read-only review found no Critical or Important issues. Reentrant callback
wording was narrowed, and overlapping reference override flags now fail before
browser startup. The exact runner used for the eight retained measurements is
embedded in the raw receipt (the added override guard is subsequent validation).
