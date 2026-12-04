# Throwaway admitted-input identity and retention accounting

Continue the existing diagnostic source-preparation prototype; no product adoption.

Add explicit worker-owned admission to avoid serializing source input/rows on every
lookup. Registration/import first revokes authority; successful acquisition admits
the actual private input object with its input revision and a fresh owner-local
epoch. Lookup requires that exact input object and revision. Dispose revokes both
authority and cached data. This is valid only on the inspected plain schema-1
calculateView path, which clones its registered source without transformation.
Statements/previews remain outside reuse. Full compilation/validation still runs.
Do not use a global numeric revision as proof of source equality.

Retain the existing serialized prototype as a diagnostic reference. The new opt-in
mode keys admitted epoch and compiled/request context, excluding source rows.
Audit actual encoder inputs for row records and count key code units. Add a
per-owner logical retained-payload budget covering key and private preparation.
An explicit estimator supports plain objects, arrays, Maps/Sets and scalar values;
unsupported graphs or over-budget values skip retention before cloning. Account
separately for source authority and cache entries; clear/revoke must release both
appropriate counters. This is logical accounting, not a hard JavaScript heap cap;
existing worker input, temporary calculations/hit copies and allocator overhead
are outside it. No timing or memory-saving claim.

Tests: fail admission/byte-bound guards first; verify same-revision re-registration,
wrong object/revision, scalar source corrections, disposal, defensive copies,
exact budget boundary/zero/oversize/unsupported graphs and failed calculations.
Run full public-output oracle matrix in serialized, admitted and zero-budget modes,
using actual Rust/Wasm unchanged. A caller-payload mutation after registration must
not change the private source. Keep source hashes/overlays and reviewed evidence.
Leave other fork's group-resolution/package/Vite changes untouched; local commit
only, no dependencies, build-product edits, push or deployment.

Completed ledger: 13 focused tests pass. Four final modes each complete 15 cases,
30 warm/full and 30 candidate-or-instrumented/shipped comparisons; 14 exact TS/Wasm
cases plus the same cycle21 metadata difference. All 90 cross-mode snapshots match.
Admission keys encode0 row records/10,587 codeunits versus serialized40/20,369.
The aggregate preparation accounts78,522 bytes under100,000;50,000/zero refuse and
calculate all20 source cells. Failed/superseded/disposed-import controls pass in
all three admission modes; scalar entries/bytes/admissions end0. Custom fitting
budget assertion corrected after review; lifecycle requests corrected to include
inputRevision. Final source manifests match across modes, own source hashes match
receipts, lint and shipped Wasm freshness pass. No Important/Critical findings
remain. Staged header/privacy checks include decoded receipts before local commit.
