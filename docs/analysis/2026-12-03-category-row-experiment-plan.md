# Category-row allocation experiment

Reference: current public v10 f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f. Borrowing disabled; product source remains unchanged. User authorized this throwaway spike and Chromium/WebKit comparison.

Hypothesis: temporary source entry tuples and the concatenated entry array in deriveCategories cost allocation/CPU on wide rows. Existing calendar boundary caching, category sort companions, scalar measure reuse and ownership behavior stay identical.

Candidates: (A) exact generic Reflect.ownKeys/descriptor/value copy, preserving Object.entries observable order; (B) a narrow copy for the source evaluator's private ordinary data-property containers, using object spread, removing symbols from the private copy and safely defining additions. B leaves the generic public path unchanged. Neither shares or mutates an input container. No new cross-revision cache.

First verify golden/differential values, own string key order/descriptors, special keys, symbols, sort companions, errors/fiscal results, ownership and generic getter/proxy traces. Record baseline failing allocation-work budget and candidate results. Test source evaluation on adversarial original inputs, where normalization occurs before the private path. Component diagnostics can reject a candidate; retain their results and distinguish them from Worker action timings.

Freeze all sources/harness/bundles. Run counter-free real Worker pairs in Chromium and WebKit serially, using independent totals/facet/public-output oracles, two full warmups per fresh Worker and exact paired parity/disposal. Main: 16 opposite-order pairs per case for wide2k/source10k filter and source correction plus small1k filter control; A/A control: 4 pairs per case. Predeclare all cases; no slow-run exclusions. Record host interference and versions. No p95/capacity claim from this small paired cohort. Any allocation sampling is separate diagnostic data.

Explicitly announce measured start and final cleanup release. Report both gains and regressions against this reference, never compare new candidate timings directly with historical baselines. Keep borrowing experimental and do not promote spike source to production based on lower allocation alone.
