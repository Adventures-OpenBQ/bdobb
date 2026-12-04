# Share table-view checks before notifying React

2026-12-01 · bdobb v10 · reference a24db05b.

Table updates previously called every runtime subscriber, including multiple
headers and bodies reading the same unchanged ViewState. React usually rejected
those unchanged snapshots, but the listener and snapshot-check work still ran.
The runtime now shares one snapshot check per subscribed dashboard/card identity
and calls view listeners only when that exact immutable snapshot changes.

[Summary receipts](2026-12-01-view-subscriptions-summary.json) ·
[complete receipts, gzip JSON](2026-12-01-view-subscriptions-raw.json.gz) ·
[scope and plan](2026-12-01-view-subscriptions-plan.md).

## Boundaries and correctness

`subscribeView(dashboardId, widgetId, listener)` groups view-only subscribers.
`useTableView` holds stable subscription/read callbacks until the identity or
store changes. WidgetCard (including its linked body), useTableResult and
PivotToggle use that hook. There is no dataset comparison, new revision,
provider request change, or change to rendering dates/freshness policy.

The existing global subscription API and emission sites are preserved.
Coordinators and components reading runtime parameters/group candidates keep
their global subscriptions: those values may change while ViewState retains its
identity. This patch deliberately does not convert those consumers. Each global
emission still scans all subscribed view identities once; this is a shared
cutoff, not dirty-key dispatch or O(changed-tables) invalidation.

A bucket retains one snapshot and its listeners. The last unsubscribe deletes
that bucket; the last bucket removes the shared dispatcher. Subscriptions can
precede table registration and survive node removal/recreation. Runtime disposal
still notifies mounted consumers. Advancing a bucket's snapshot before invoking
listeners lets reentrant publication notify the latest view. Same-key reentrant
publication may call a later listener twice (nested and outer dispatch); React
reads the latest stable snapshot in both cases. This API does not promise one
callback per emission under reentrancy. Global coordinator lifetimes,
queued-save retries and source authority continue through the existing paths.

## Controlled comparison

The existing linked-render Chromium benchmark uses real React StrictMode and
TS/compiled Rust workers with 8 or 32 tables and 2,000 deterministic rows. It
checks root → two children → grandchild, independent tables, source revisions,
region samples, explicit Refresh acquisition, persisted widths and geometry.
No real provider data is used.

`LINKED_RENDER_VIEW_REFERENCE=a24db05b` substitutes the complete previous
versions of the four changed existing product files: WidgetCard, useTableResult,
PivotToggle and tableExecutionStore. Other app files are shared. The new hook is
hashed in both manifests but is not imported by the reference. Executed
source/harness/Wasm hashes and baseline git contents are verified in receipts.
The exact executed harness is embedded in the raw receipt. After measurement,
the runner gained a guard rejecting overlapping view/widget/table reference
overrides; the retained view-only commands do not overlap.

Test-only probes count global listener invocations (`notify`), scoped listener
invocations (`viewNotify`), per-key checks (`viewCheck`) and readView calls
(`snapshot`). Global counts include the shared dispatcher's invocation; adding
notify and viewNotify conservatively counts it too. Snapshot totals include
both dispatch checks and React/coordinator/diagnostic reads. Counts do not mean
React rendered or a provider was fetched.

Provisional runs revealed that a table could report worker readiness while its
body had crashed into an ErrorBoundary. A diagnostic stack and geometry trace
identified measured selection-gutter width being fed back into the same column's
declared width. With fractional browser coordinates, each pass could subtract
1/64 px and trigger another layout-state update until React's update-depth limit.
A new deterministic frame test reproduced that failure before the fix.

The main table/colgroup now use the fixed declared 32px gutter. Measured gutter
width remains authoritative for sticky offsets and totals alignment. Both sides
of the subscription comparison include this prerequisite geometry fix, and its
source hash is retained. The subscription counts therefore isolate the four-file
subscription change, not the crash fix. Final readiness additionally waits for
all coordinator owners, checks owner count before each action and rejects
rendered card error boundaries. Earlier provisional/debug runs are excluded.

## Results

The final eight runs passed exact before/after revision parity and matching
acquisition, worker-command, layout-submission, coordinator-change and authoring
validation counts. Both engines produced these callback totals:

| Action | 8 cards: reference → candidate | 32 cards: reference → candidate |
|---|---:|---:|
| Rename another dashboard | 0 → 0 | 0 → 0 |
| Edit an independent card title | 59 → 33 | 227 → 129 |
| Resize a root column | 118 → 69 | 454 → 261 |
| Move one grid card | 59 → 33 | 227 → 129 |
| Change effective group filter | 295 → 199 | 1,135 → 679 |
| Change viewer-masked group | 59 → 33 | 227 → 129 |
| Explicit Refresh | 295 → 199 | 1,135 → 679 |

For a 32-card title edit, per-key checks are 32, scoped listener calls are zero,
and total readView calls fall from 984 to 914. Root width edits notify only three
scoped listeners; effective filter/Refresh phases notify 34 scoped listeners over
five emissions while still updating the linked chain. Those phases still have
640 global subscriber calls plus five dispatcher calls. Snapshot totals for the
32-card effective filter fall from 2,845 to 2,441; Refresh falls from 1,426 to
1,121. No claim is made that global subscriber work has been eliminated.

## Validation

- The scoped API regressions failed before implementation (four failures across
  TS/Rust). Final focused runtime/hook/frame tests: 124 passed, including shared
  identity isolation, missing-to-ready registration, disposal, idempotent release,
  reentrant publication and stable React subscriptions.
- The fractional-gutter regression initially failed with React's maximum update
  depth error. It now passes; existing measured sticky-offset and total alignment
  tests remain green.
- Both 20-switch/20-deletion lifecycle soaks passed. At every empty checkpoint,
  scoped buckets, runtime listeners, coordinator entries/listeners and table jobs
  were zero. Both engines created and terminated 212 workers. Saved drawer state
  remained one entry; missing-view cache stayed zero. DOM and observer counters
  returned to the same baseline. Full receipts include the new bucket counter.
- Read-only review found no Critical or Important issues. The two minor findings
  were addressed by narrowing reentrant callback wording and rejecting overlapping
  reference flags (the guard's failure path was checked before browser startup).
- Full suite: 9,003 passed, 49 skipped (495 passed files, eight skipped).
- Typecheck, touched-file ESLint, production build, whitespace, license headers
  and staged-export scrub passed. Vite retained its large-chunk warning. The
  exported tree excludes the separate untracked Bonsai research with local links.

## Limits

One reference/candidate pair per engine/card size, development StrictMode,
instrumentation and fixed reference-first order support operation-count
comparisons. Timings, long tasks and Profiler observations are retained only as
diagnostics; no production latency, server-load, memory or capacity gain is
claimed. No tests or builds run concurrently with final browser measurements.
The code continues to rely on immutable ViewState publication, as React's
snapshot semantics and the existing coordinator eligibility cache already do.

Reproduce sequentially with existing dependencies and generated Wasm:

```sh
LINKED_RENDER_VIEW_REFERENCE=a24db05b LINKED_RENDER_OUTPUT=/tmp/view-before node scripts/linked-render-benchmark.mjs
LINKED_RENDER_OUTPUT=/tmp/view-after node scripts/linked-render-benchmark.mjs
LIFECYCLE_ENGINE=typescript LIFECYCLE_OUTPUT=/tmp/view-soak node scripts/lifecycle-soak.mjs
LIFECYCLE_ENGINE=rust LIFECYCLE_OUTPUT=/tmp/view-soak node scripts/lifecycle-soak.mjs
```

The lifecycle probe additionally records scoped bucket counts. Its purpose here
is verifying teardown, not comparing heap savings. No push, merge or deployment
is included.
