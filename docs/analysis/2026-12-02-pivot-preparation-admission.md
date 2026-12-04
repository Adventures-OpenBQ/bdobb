# Throwaway worker admission and preparation retention accounting

The diagnostic TS prototype can now omit acquired source data from each reuse key.
It requires explicit worker-owned admission and enforces a per-owner **logical
retained-payload budget**. This experiment changes no shipped calculator, worker,
generated Wasm or application behavior. It establishes no speedup or heap bound.

## Observed aggregate-edit work

The fixed fixture has 20 rows, two region groups and the existing Margin edit.
Counters cover only its edited applyModel, excluding acquisition/warm-up and reads.

| Operation/accounting | Serialized reference | Admission, 100,000 budget | Admission, 50,000 budget | Admission, zero budget |
|---|---:|---:|---:|---:|
| Source-row record occurrences passed to key encoder | 40 | 0 | 0 | 0 |
| Key UTF-16 code units | 20,369 | 10,587 | 10,587 | 10,587 |
| Source-formula cells evaluated | 0 | 0 | 20 | 20 |
| Category derivation | 0 | 0 | 1 | 1 |
| Accounted retained bytes before disposal | 98,086 | 78,522 | 0 | 0 |
| Full compilation | 1 | 1 | 1 | 1 |
| Aggregate evaluator invocations | 4 | 4 | 4 | 4 |

The serialized reference includes each of the 20 rows twice: acquired input plus
actual calculation rows. The admitted mode still serializes compiled/request
context; it removes source-data serialization from that key. Its retained private
preparation fits 100,000 accounted bytes. At 50,000 and zero, retention is refused
and the full calculation runs with identical public outputs. The original
uncached engine evaluates 20 source cells. These are diagnostic counts and logical
accounting, not comparable units of elapsed CPU work or measured memory savings.

## Source authority

A numeric input revision is insufficient on its own. The temporary worker overlay
revokes admission at the start of validated registration/import, admits the actual
private acquired input object with its input revision and a fresh owner-local
epoch after acquisition succeeds, and revokes on disposal. Lookup requires that
exact input object and revision; cache entries are private to their owner. Identical
numeric revisions still create fresh authority when re-registered.

This relies on the inspected plain schema-1 path: request validation clones the
acquisition payload; calculateView clones the registered input again; analytical
schema-1 source rows are not transformed before source preparation. Statements and
previews remain excluded. The key retains epoch plus request/compiled source,
category, binding, fiscal and execution context, omitting only aggregate AST/display
expressions as before. Full compilation and graph validation always precede lookup.
The worker's registered source must remain immutable between admissions; arbitrary
in-place mutation of that private object is outside this prototype's contract.

Actual worker checks show caller-payload mutation after registration cannot mutate
that source. Corrected sources and schema replacement require registration and
invalidate reuse. Source edits, Page/checklist/result-filter changes and graph
errors retain the earlier miss/bypass behavior.

## What the budget covers

The estimator accounts the key (UTF-16 payload plus reserve) and the private cached
preparation. It traverses plain objects, arrays, Maps/Sets and scalar values, counts
shared/cyclic object identities once, and uses deterministic per-field/slot/container
reserves. Accessors/custom objects/symbols/functions are refused without executing
accessors. A capped traversal stops when the remaining allowance is exhausted;
unsupported or oversized results are returned uncached, before a retention clone.
An exact-cap test retains; one byte less refuses. Owners have independent limits.

This is a deterministic logical accounting policy, **not a JavaScript heap upper
bound**. Registered input, temporary key/estimator allocations, calculations, hit
copies, result stores, engine allocator/GC overhead and authority-reference storage
are outside this budget. Zero accounted bytes after disposal proves counters and
held entry/admission references are cleared; it does not measure heap reclamation.

## Correctness and lifecycle evidence

Fifteen cases complete in each of four modes: serialized reference, admitted fit,
admitted oversized and admitted zero-budget. Per mode, all 30 engine/case warm/full
and 30 candidate-or-instrumented/shipped comparisons pass. Fourteen cases have exact
TS/Wasm public-output parity; the cycle case preserves the known 21 duplicate
closing-ID error-metadata differences. All 90 cross-mode comparisons against the
serialized reference match complete public snapshots, including errors/metadata.

The new caller-payload mutation case keeps Profit 10,500 after changing the caller's
acquisition object. Existing explicit Page/checklist/source/null/error/inspection
checks also pass. Fiscal coverage remains native-category metadata admission; it
does not test fiscal derivation. Standalone tagged-wire controls still exercise
the serialized reference; admitted source-value changes are handled by registration,
not by encoding or comparing those values on each lookup.

Actual TS worker lifecycle checks run in all three admission-budget modes:

- Invalid JSON import revokes authority/cache before awaiting acquisition; the
  failed import leaves no registered input, and a later registration recovers.
- A newer registration supersedes a pending import; the obsolete import neither
  publishes nor readmits its source. Recovered Profit remains 10,500.
- Disposal during an import prevents later publication/readmission. Accounted
  bytes, entries and admission counters end at zero.

Thirteen focused tests cover admission identity, revision reuse, independent
owners, clone isolation, unsupported values, exact budget boundaries, failure
cleanup and evidence integrity. Read-only review found one harness assertion that
incorrectly assumed only budgets >=1 MiB could fit; it now uses observed warm
retention and the final 100,000-budget run verifies the fix. An initial lifecycle
fixture omitted required inputRevision and was rejected before acquisition; only
the corrected, regenerated runs are completion evidence. Final lint and shipped
Wasm freshness verification pass. No full product suite/build or native rendering
measurement is repeated for this diagnostic-only change.

## Next experiment

Measure net worker calculation time and retained heap on representative larger
views, including key construction, retention accounting and clone costs, with the
extra row-audit instrumentation disabled for timing. Check native WebKit before
adopting this as an application optimization. Actual fiscal/temporal/statement
exclusions and promoted-runtime controls need broader integration coverage. Rust
still has no reuse implementation. Scoped aggregate-result reuse remains separate.

## Reproduction and evidence

From the repository root on the existing macOS pinned-toolchain/cache setup:

```sh
PIVOT_EXPERIMENT_SOURCE_REUSE=1 PIVOT_EXPERIMENT_SOURCE_ADMISSION=1 PIVOT_EXPERIMENT_PREPARATION_BYTES=100000 node scripts/experiment-pivot-formula-revisions.mjs <scratch>/fit.json
```

Use budgets 50000 and 0 for refusal controls. Omit SOURCE_ADMISSION for the serialized
reference; omit SOURCE_REUSE for the original uncached probe. Admission mode defaults
to a 1 MiB logical limit. Temporary build files are removed unless explicitly kept;
no dependencies are installed. Adjacent summary/raw gzip retain final fixtures,
overlays, source/artifact hashes and full outputs. Source manifests match across
these four modes (temporary Wasm artifacts retain their individual hashes). Other
analysis-lane product edits are untouched and recorded by consumed-source hashes.

Follow-up: [paired timing and retained-heap benchmarks](2026-12-02-pivot-preparation-benchmark.md)
show this prototype generally costs more time and retained Node heap in the tested
workloads, despite fewer source evaluations. Keep it experimental; no production
adoption follows from the operation-count results.
