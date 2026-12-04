# Throwaway pivot source-preparation reuse prototype

An opt-in TypeScript worker prototype now skips source-formula evaluation and
category derivation across a valid aggregate-only edit. This is diagnostic code;
this experiment changes no shipped calculator, worker, generated Wasm or application behavior.
Rust/Wasm still performs the full calculation and serves as an independent oracle.

## Observed work

For the same fixed 20-row Margin-edit fixture used in the preceding experiment:

| TS work on edited applyModel | Full reference | Prototype |
|---|---:|---:|
| Full compilation | 1 | 1 |
| Source evaluation passes | 1 | 0 |
| Source-formula cells evaluated | 20 | 0 |
| Category derivation | 1 | 0 |
| Eligibility-pool construction | 1 | 1 |
| Aggregate evaluator invocations | 4 | 4 |
| Profit / Margin / Percent / unrelated formula attempts | 4 each | 4 each |

Only source preparation is reused. Filtering, Page resolution, group membership,
aggregate calculations and totals still run. These counts establish avoided
operations in the diagnostic TS bundle; they establish no elapsed-time, heap,
server-load or capacity improvement. The actual Rust reference counts are retained
in the receipt and still show full source preparation.

## Admission and ownership

The temporary worker overlay owns one preparation entry per handler. It clears the
entry at input registration/import and disposal, and on a failed calculation.
Previews are outside the reuse context. Full compilation and graph validation
precede lookup; statements/schema-2, diagnostics, blocked definitions and unsupported
key values bypass and clear reuse.

The conservative key wire-encodes the acquired input, actual evaluated source-row
input, request controls, and compiled source/category/fiscal/execution/symbol/model
context. Only aggregate AST/display-expression fields are omitted; headers and
source-formula dependency order remain. Model/output revision counters and request
correlation IDs are omitted, while input/widget identity remains. The tagged codec
distinguishes missing/null, zero/negative-zero, NaN/null and bigint/string. No input
revision alone proves equality. Cached preparation is a private structured clone;
hits return another clone, so downstream mutation cannot change later results.

This intentionally expensive identity serializes all input and duplicates retained
data. It is a correctness prototype, not a proposed production cache key. Its
one-entry limit is an entry-count bound, not a byte/memory bound.

## Validation

Fourteen worker cases run through candidate, cold/full, shipped TS and actual
Rust/Wasm execution. All 28 engine/case warm/full and 28 instrumented-or-candidate
versus shipped comparisons pass. Thirteen cases match TS/Wasm public outputs
exactly. The cycle case preserves the previously identified 21 duplicate-closing-ID
metadata differences, restricted to their exact paths and payloads. No additional
normalization or product fix is included.

- Unchanged, aggregate-only and explicit member-scope edits hit the prototype and
  skip all 20 source cells/category derivation, with compilation and pools retained.
- Source-formula edits, result-filter changes, Page/checklist changes, source
  correction, column-label/schema replacement, null/error source replacement,
  fiscal metadata admission and identical-input re-registration miss or bypass.
- Explicit checks verify the Page/checklist retain region A (one group, Revenue
  10,000/Profit 5,000); the corrected source gives Revenue 21,700/Profit 11,200;
  schema inspection shows the renamed column. Null/error cases retain blocked
  dependency errors for row-0 and the unrelated total 21,000. The incoming error
  message and fiscal metadata survive. Fiscal coverage here is metadata admission
  with a native category; it does **not** establish fiscal derivation correctness.
- Four gate/lifecycle tests cover private clones, worker isolation, changed source,
  schema/controls/compiled context, diagnostics, unsupported keys, failed downstream
  calculation and clear/dispose ownership. Three existing probe-integrity tests pass.
  Actual tagged-wire key controls run inside the executable probe.
- Every completed worker run reports zero scalar retained entries after disposal.
  This is not a heap or garbage-collection measurement. Full public snapshots
  retain metadata, diagnostics, rows, totals, facets, chart data, inspection and export.

The initial Page fixture incorrectly used one category in two layout positions;
a second attempt removed grouping, which invalidated the requested chart fields.
Neither attempt is completion evidence. The final fixture has a separate Page
category present in both its warm baseline and target. Source manifests and final
receipt hashes identify the final collected implementation.

## Next decision

The measured repetition can be avoided without skipping graph validation. Before
adopting any production reuse, replace the serialized-input key with an explicit
worker admission contract, add a retained-byte budget, and exercise fiscal/temporal
execution, promoted runtime filters, statement exclusions, larger data and lifecycle
behavior. Then measure net time and retained memory, including key/copy overhead.
Rust would need its own bounded implementation and equivalent invalidation tests;
this prototype adds no Rust reuse. Scoped aggregate-result reuse remains separate.

## Reproduction

From the repo root, with the existing macOS Rust cache/toolchain and matching
wasm-bindgen already available:

```sh
PIVOT_EXPERIMENT_SOURCE_REUSE=1 node scripts/experiment-pivot-formula-revisions.mjs <scratch>/receipt.json
node --test scripts/pivot-formula-revision-probe-utils.test.mjs scripts/pivot-source-preparation-prototype.test.mjs
```

Without the opt-in environment variable, the original full-calculation probe runs.
Temporary overlays/build files are removed in finally unless explicitly retained
with `PIVOT_EXPERIMENT_KEEP_SCRATCH=1`. No dependencies are installed. Shared product
edits from the other analysis lane are untouched; source manifests record consumed
bytes and reject detected drift during collection. See the adjacent summary and
compressed raw receipt for counts, fixtures, outputs, overlays and source hashes.

Follow-up: the [admitted-input identity and logical retention-budget probe](2026-12-02-pivot-preparation-admission.md)
removes source rows from reuse-key serialization and verifies safe over-budget
fallback and import lifecycle behavior. It remains a diagnostic prototype, not a
measured speedup or hard JavaScript heap cap.
