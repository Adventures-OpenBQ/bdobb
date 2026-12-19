# macOS qualification ledger

**Historical qualification of the opt-in build.** The subsequent macOS default change and [rollback](src/lib/tableExecution/NATIVE_INPUT.md) require a new distribution build. Read [the plan](POLARS-MIGRATION-PLAN.md) before resuming. This comparison targets the local execution engine. DuckDB continues to execute SQL. The reference is release/v5 at c13653f2. The control used the candidate's TypeScript executor and shared renderer, not an untouched release binary.

## One matched comparison

Two visible Tauri windows each displayed three linked pivots over the same repeated Superstore seed, with identical five-column in-memory inputs. One frontend bundle, device-local preference switch, sequential engine runs and four Polars threads. Times are milliseconds from action to both windows settled with rows present on a frame. They exclude launch, input download, auditing and idle time. Memory is decimal GB. Total is the peak simultaneous sum of physical footprints for the host, both WebContent processes, Networking and GPU. GPU is the GPU process peak, not separate VRAM. Do not add it to total.

| Engine | Rows per window | Mount | Filter | Same filter | Clear | Peak GPU | Peak total |
|---|---:|---:|---:|---:|---:|---:|---:|
| TypeScript | 500k | 7677 | 334 | 6 | 6302 | 0.227 | 6.636 |
| CPU Polars | 500k | 532 | 73 | 4 | 132 | 0.230 | 1.822 |
| TypeScript | 1M | incomplete | — | — | — | 0.199* | 9.061* |
| CPU Polars | 1M | 915 | 72 | 6 | 144 | 0.226 | 2.422 |

\* Partial observation at the 8 GiB guard. Samples continued briefly during shutdown. No completed 1M TypeScript comparison or speed ratio. Preserve this limit.

Each completed case had 3, 3, 0, 3 pivot recalculations per window. Both engines returned identical checked values at 500k. Each window passed 64 numeric checks against an independent regional gain/loss sales SUM and profit MEAN oracle. The two other pivots were checked for rendering and recalculation only. Polars emitted binary registrations and aggregates. A first attempt incorrectly counted unaggregated text columns as numeric measures. Its receipts are in bad-oracle. One sample per configuration supports a directional decision only.

This signed host replaces the entry point and source acquisition for instrumentation. Its results do not predict CSV import latency. The subsequent local file adapter and optional Cargo dependency repair do not participate in this path. No endurance or additional optimization runs.

## Production route inventory

| Operation | Route when Polars is selected | Qualification boundary |
|---|---|---|
| Complete typed data | Rust registration, bounded binary transfer, plain count or one numeric min/max filter | Up to 1M rows, 64 columns and 12M cells. Missing, mixed, formatted, nonfinite, incompatible or partial data use the worker. Denied or stale acquisitions must never be retried as trusted inputs. |
| Linked typed pivots | Native grouping for 1–4 distinct text keys, up to one distinct text split, typed-v1 and explicit numeric SUM/MEAN | No pre-expanded keys. More complex models replay the complete source. Prior four-level signed QA evidence is separate from this one-level comparison. |
| Ordinary file import | Existing parser and fiscal relabelling in worker. Eligible file projections can use native grouping for one text key and one signed 32-bit integer SUM/MIN/MAX | Blank keys, mixed values, decimals, multiple measures, search, split and analytical models use TypeScript. File parsing, exact row IDs and source ownership stay in the worker. |
| Formulas, edits, totals, selection and detail | Existing TypeScript machinery with native paths only where admitted | Verify result values, selections across revisions, authoring, previews, export and reload separately. Earlier projection comparisons do not prove the complete row path. |
| SQL, grants and BigInt | Existing linked SQL coordinator, Arrow and DuckDB worker. SQL result tables stay on TypeScript | Keep snapshot limits, approval, membership, source revisions and exact signed/unsigned integers. No native SQL replacement. Packaged join, editor, exact integer and heatmap results are below. See the separate financial dashboard check below for workbook coverage. |
| Managed sources, network and file providers | Existing authorized readers and managed provider routes | Native CSV/HTTPS descriptor is QA-only. No new credential, URL or file permissions. Never count the synthetic feed as a shipped adapter. |

## Evidence

The Mac evidence root is the overnight-20261202-published-recipes archive under output/release-takeover-20261119/process-efficiency-review. Use v5-polars-macos-1218 for this run. See base, metrics.json, report.py, deep/, seed.json, hosts.sha256, regression.log, type.log, lint.log and final-checks.log. The final targeted selection passed 2,363 tests in 118 files. The initial regression exposed an early pin of the development Rust override. Pinning now applies only to Polars builds. TypeScript checking and targeted lint passed.

Earlier supporting evidence under the same root includes v5-pivot-parity-1218 (39 projection comparisons), v5-sql-compat-1218 (SQL and editor browser checks), v5-sql-handoff-1218 (snapshot comparison and browser replay) and v5-native-four-1218 (four-level QA). These have different source identities. Do not count them as current packaged coverage.

## Packaged macOS checks

Three isolated, ad hoc signed QA packages each completed three process launches with the actual App entry point and custom protocol. An observation script drove DOM controls and recorded worker replies. The native release profile was built with optimization disabled for correctness tests. These are neither notarized release builds nor performance measurements. The two SQL packages used the Darwin build target. No personal profile or dashboard was used.

| Check | Evidence | Result |
|---|---|---|
| Engine switch and rollback | attempt2, sql2, heat1, acceptance.json | TypeScript → CPU Polars → TypeScript. Done persisted the selection. All nine launches returned the expected rows. Dashboard and CSV SHA-256 values matched before and after each accepted launch. |
| Standard file and fallback | heat1/launch1.json | Exactly one native aggregate response for SUM. East and West totals 30 and 90. MEDIAN stayed in the worker with values 15 and 90. Both TypeScript runs had no native requests. |
| SQL and BigInt | sql2 and heat1 | Opened the saved query in CodeMirror, used the local review flow and joined two filtered CSV sources. Exact counts were East 4 and West 1. Both rows displayed 9007199254740993 exactly. This is DuckDB interoperability. |
| Linked heatmap | heat1 | Verified Plotly heatmap trace values and image presence on West → East → West, 1 → 4 → 1. Page navigation left saved files unchanged. |
| Real native projection | projection-final.log | 45 paired comparisons, 15 fresh native, 2 cached and 28 worker fallbacks. Six linked revisions produced 4, 4, 3, 1, 0, 1 rows. Registrations and releases balanced. |
| Regression | frontend.log, rust.log, final-checks.log | 8,238 frontend tests passed, 12 environment-dependent skips. 39 Rust tests passed. Type checking and targeted lint passed. The targeted suite overlaps the frontend count. |

The projection matrix covers every current aggregation name. SUM, MIN and MAX used native eligible projections. MEAN, MEDIAN, COUNT, UNIQUECOUNT, FIRST and LAST used the reference worker on this route. MEAN is separately native for typed linked row plans. Conditional arithmetic, division by zero, LN, SQRT, weekly through yearly buckets, missing data, multi-measure layouts and signed and unsigned 64-bit exports exercised fallback. Compare selection, details, totals, paged results, CSV and JSON through scripts/pivot-parity. The hidden example directly selects providers and does not test the Settings UI.

### Corrections preserved in evidence

The production build exposed an undeclared serde_json dependency in pivot_frame.rs. It is now optional with native-polars. The initial file route only imported into a plain worker. The corrected route keeps the parser and admits verified native projections without changing the file schema. The first QA dashboard exceeded the grid bounds. TypeScript normalized it on initial open. Subsequent checks used that saved baseline and a dialog-scoped Done button. The original and normalized versions remain separate. The SQL policy rejected double-colon cast syntax. The accepted fixture uses standard CAST and preserves the rejection evidence. No SQL permission was relaxed.

### Decision and next checkpoint

Phase 1 passes the recorded fixture matrix. Phase 2 passes the reversible macOS pilot for these existing, synthetic saved dashboards. A universal compatibility claim is still open. Do not switch the release default. The 1M reference stopped at the memory guard. Ordinary files retain the source in WebKit and only a subset of operations uses CPU Polars. The pilot still relies on worker formulas, DuckDB and ordinary file parsing.

## Financial dashboard follow-up — 2026-12-18

**Pass for this macOS fixture, with an Excel limitation shared by both engines.** The instrumented, ad hoc signed Tauri candidate used source 0ac65c6560a37c4d32fb033388eaaae843da5631. Three process launches used TypeScript, CPU Polars and TypeScript rollback on the same saved dashboard. Six synthetic holdings span two tabs, Exposure and Attribution. This checks correctness at small scale.

* On the first launch the dashboard store committed a source formula edit from revenue minus cost to revenue minus cost minus fees. The aggregate expression divided net P&L by notional and multiplied by 10,000. Both formulas, layout, schema, order, selected ID and linked results survived both restarts. Saved documents matched after excluding the expected revision counter. The formula editor UI was not exercised.
* The Equity checkbox restricted the linked table on the other tab to one 400,000 row. Clear selection restored Credit, Equity and FX. Reapplying Equity restored the same group ID. The initial harness used an unchecked last row and saw an explicit empty ID list. The accepted run used the named Clear selection action.
* The Polars launch recorded one native aggregate request and a 60-byte reply for the eligible exposure projection. Both TypeScript launches recorded zero. Analytical formulas ran in the shared worker. No native formula execution claim follows.

| Desk | Revenue | Net P&L after fees | Notional | Return in basis points |
|---|---:|---:|---:|---:|
| Credit | 1,495.75 | 410.75 | 400,000 | 10.26875 |
| Equity | 3,601.00 | 1,560.25 | 400,000 | 39.00625 |
| FX | 140.25 | 108.50 | 200,000 | 5.425 |

All nine Excel exports matched byte for byte within each of three export types. The card menus used the real Excel writers with the file picker redirected to the owned QA directory. The application reader reopened the linked and flat report values. Independent decimal calculations verified the source amounts and returns. SheetJS checked all worksheets, including six source formulas and cached results. Excel for Mac showed 39.00625 in the flat report and refreshed the PivotTable to a net P&L total of 2,079.50.

The flat workbook carries calculated returns as values. The Excel PivotTable retains live row formulas but explicitly omits the aggregate Return bps formula. The app reads the first worksheet of an imported file. It returned zero data rows from the unrefreshed Pivot sheet. A native PivotTable workbook is not a lossless dashboard interchange format. Use the flat export for values and the saved dashboard for formula intent.

Evidence is in v5-polars-finance-1218 under the same archive root. See check2, books.json, excel-check.md, acceptance.json and STORAGE-CLOSEOUT.json. Run python3 -B verify.py from that evidence directory to recheck the receipts. The first harness failure is in check1. No personal workbook or profile was used.

### Resume

This fixture closes the multi-tab comparison. Preserve the 1M guard result. Do not repeat the timing matrix or run endurance tests. Keep the release default unchanged pending a separate promotion decision. Track the PivotTable export and import limitations independently of engine choice.

## Phase 3 macOS release qualification

Run the full regression suite on codex/polars-mac-phase3-1218. Record exact candidate commit, local native and default results, hosted CI run, package integrity and remaining distribution gates in v5-polars-phase3-1218 under the same archive root. Require both native feature tests on macOS and green hosted checks. Keep TypeScript as the default.

### Phase 3 checkpoints

The local macOS feature build passed 39 native tests, 45 parity cases and six linked revisions. The default Rust build passed 18 tests. The 50% workspace regression now requires the browser to resolve the drawn center to the intended button before the raw pointer event. Run browser and pivot dev servers sequentially to avoid Vite dependency-cache invalidation.

Distribution remains gated. The three dependency packs in SOURCE_README.md cover 1,550 of 1,707 unique registry pins. A locally verified supplement covers 101 additional npm and 56 additional Rust distributions. Before shipping, publish the approved supplement and matching source archive, refresh coverage records, and qualify the Developer ID signed and notarized package. The local ad hoc signature is for QA only. See the phase 3 evidence directory for the final hosted result and remaining release decisions.
