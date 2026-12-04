# Current-v10 category-row allocation experiment

2026-12-03. Reference **f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f**, freshly fetched public `release/v10`. **Do not promote this candidate.** The source-only copy lowers sampled allocations and improves wide filtering in both browsers, but Chromium wide source correction regresses. Product source remains unchanged; borrowing remains experimental and is absent from these bundles.

## Full Worker comparison

The table reports counter-free action elapsed time through apply/register, ready, rows and totals. Both named actions also apply the fixture’s edited margin formula; source-correction additionally changes the first revenue and re-registers input, while filter-change adds the effective cost filter. They are complete update scenarios, not isolated filter-only or category-only CPU measurements. Negative paired delta favors the candidate. Each candidate case has 16 alternating-order pairs (eight per order); the separate identical-code A/A control has four. A paired median is not the difference between the two unpaired medians.

| Browser | Case | Current median ms | Candidate median ms | Paired delta ms | Faster pairs | A/A delta ms |
|---|---|---:|---:|---:|---:|---:|
| chromium | wideSource2k / source-correction | 84.55 | 100.25 | +12.25 | 7/16 | -0.40 |
| chromium | wideSource2k / filter-change | 68.40 | 63.45 | -4.85 | 15/16 | -1.30 |
| chromium | sourceHeavy10k / source-correction | 134.55 | 133.50 | -0.65 | 9/16 | -5.40 |
| chromium | sourceHeavy10k / filter-change | 199.55 | 183.35 | -11.35 | 10/16 | -2.95 |
| chromium | simple1k / filter-change | 19.00 | 19.20 | +0.10 | 7/16 | -0.30 |
| webkit | wideSource2k / source-correction | 95.50 | 90.00 | -5.50 | 14/16 | +2.50 |
| webkit | wideSource2k / filter-change | 81.00 | 76.00 | -3.50 | 15/16 | +3.50 |
| webkit | sourceHeavy10k / source-correction | 180.50 | 179.00 | -0.50 | 8/16 | +2.00 |
| webkit | sourceHeavy10k / filter-change | 207.00 | 195.00 | -6.50 | 10/16 | -7.00 |
| webkit | simple1k / filter-change | 21.00 | 20.00 | +0.00 | 6/16 | +0.00 |

The clearest observed wins are wide-filter updates: candidate faster in 15/16 pairs in **each** browser, with paired medians −4.85ms Chromium and −3.50ms WebKit. WebKit wide source correction is faster 14/16, paired −5.50ms. Small-row results are essentially neutral in this sample. Source-heavy gains are less consistent; WebKit source-heavy filtering's −6.50ms is similar to the identical-code control's −7.00ms, so it is not convincing evidence by itself.

The blocking result is **Chromium wide source correction: paired +12.25ms, faster 7/16**. By order it is +30.10ms with baseline first (3/8 faster) and +1.25ms with candidate first (4/8 faster). Reference observations span roughly 67–115ms and candidate observations 70–113ms, with most candidate observations around 97–113ms. This is compatible with different runtime/compilation behavior, but these measurements do not establish its cause. Reduced allocation and fast standalone copies cannot explain or dismiss this full-path regression. All observations, including slow modes, are retained.

These are first-pass paired observations on an interactive Mac, not production latency, tail or capacity claims. The core emits descriptive p95 values in raw data; this small cohort does not qualify a tail-latency improvement.

## Candidate and rejected alternative

Current category construction uses `Object.fromEntries([...Object.entries(row.values), ...additions])`. Current v10's calendar-boundary reuse and category sort companions remain intact in both variants.

The selected scratch variant changes only the source-evaluation call path. `evaluateSourceFormulas` already creates a fresh ordinary values container with object spread and publishes formulas as data properties. The experimental fifth argument authorizes copying **that private data-property container** with spread, removing symbols from the private copy (matching Object.entries omission), then defining additions safely with one local descriptor. Both the row and values containers remain fresh. Input containers are not mutated or shared; nested cell ownership stays as in the reference. Generic/default `deriveCategories` retains the reference copy behavior, including proxy/getter semantics. No cross-revision state or new cache is introduced.

That fifth argument is **scratch/internal only**: it is not a safe general flag for arbitrary accessor/proxy-bearing callers. Read-only review found no inspected source/category/fiscal callback path exposing the normalized private container before copying. Original top-level values getters/proxies execute during common normalization. Nested-cell getters can execute later during common category/fiscal processing; neither path exposes the private containing values object before the copy divergence.

A separate exact generic Reflect.ownKeys/descriptor/defineProperty loop also passed the differential checks but was rejected by component measurements: Chromium wide2k paired +15.89ms and source10k +5.16ms (0/6 faster each). WebKit was mixed/slower. The private-data variant was faster 6/6 per fixture/browser in those standalone measurements: wide2k −4.89ms Chromium/−6.60ms WebKit, source10k −2.45ms/−3.30ms. Component fixtures match row/width counts, not the entire Worker runtime. Their three warmups and five timed calls per observation differ from the fresh-Worker qualification; no component speedup is relabeled as application speed.

## Allocation diagnostic, separate from timings

Chromium CDP sampled allocations include objects collected by minor and major GC. Four pairs per filter fixture at 32KiB sampling, plus two wide-filter sensitivity pairs at 8KiB, yielded 20 profiles. These profiles reuse the exact baseline/candidate Worker bundle hashes from the primary comparison. Sampling starts after warmups, brackets the action and stops before untimed audits. Inspector waits and profiling perturb execution; their timing fields are not primary speed evidence.

| Fixture / sampling | Current category median MB | Candidate category median MB | Reduction | Current total median MB | Candidate total median MB |
|---|---:|---:|---:|---:|---:|
| Wide2k /32KiB | 28.62 | 6.48 | 77.36% | 162.45 | 140.61 |
| Source10k /32KiB | 16.60 | 9.61 | 42.13% | 314.51 | 301.93 |
| Wide2k /8KiB | 28.26 | 6.56 | 76.80% | 160.65 | 140.06 |

MB means decimal millions of **estimated allocated bytes**, not retained/peak heap, actual object counts or process CPU. Category attribution uses samples whose stack contains deriveCategories; total and category medians are calculated independently. Sample size sums, rather than node selfSize sums, supply the estimates. Nineteen samples reference nodes absent from their returned trees; their weights remain explicitly unattributed and stay in total denominators (maximum 0.135% per profile). The finer control supports the broad allocation reduction. It does not prove reduced GC pauses or explain the source-correction timing result.

No equivalent allocation profile was collected in WebKit. WebKit results here are headless elapsed-time comparisons, **not native Tauri, physical-iPad or simulator coverage**. Primary protocol semantics: [CDP HeapProfiler schema](https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/js_protocol.json) and [Target routing schema](https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/browser_protocol.json).

## Validation and collection boundaries

- 132 labeled differential comparisons plus additional ownership assertions cover values, own-string key order/descriptors, safe special keys, symbol omission, sort-companion overwrite behavior, fiscal/errors, duplicate categories/row IDs, source formula publication/failure cleanup, public proxy/dynamic-enumeration traces and nested getter mutations of original source inputs. The reference fails the optimized source-entry budget (one Object.entries call versus zero for either candidate).
- Main: 320 observations/160 pairs. A/A: 80/40. Corrected smoke: 8/4. All declared cases completed; exact public snapshots and serialization/key order match, alongside independent effective-filter totals/facets and source-correction totals oracles. The first paired oracle snapshot is retained per case; later pair snapshots are checked live but are not all stored individually. Each fresh Worker receives two full warmups. Frames are observed by the existing harness; no new source timers or preparation/borrow hook are installed.
- Every primary observation disposes the store, confirms a subsequent totals request is rejected as INVALID_REQUEST/No calculated view, and verifies zero pending client requests. Worker.terminate is invoked and owned browsers are awaited closed. The synthetic benchmarkTelemetry zero counters are **not store/memory cleanup evidence**. Separately, all 20 allocation observations await actual CDP Worker detachment and end with zero owned Worker targets/pending commands.
- The main and A/A assets, drivers, harnesses and imported source hashes are frozen/verified. Primary baseline bundles match A/A baseline hashes; A/A labels are byte-identical. Runtime: Node 26.13.1, Playwright 1.62.1, esbuild 0.25.12, Chromium 151.0.7922.34 and WebKit 26.5.
- The reserved lane was serial. 73 host samples (every 2s across main/A/A collection) found no matching foreign pytest/Vitest/xcodebuild/cargo/rustc/test-build runner. This sampled absence does not establish host isolation; desktop/OS activity remains possible. Collection and owned cleanup finished before explicit release to the backend chat. No further timing run was added after seeing the regression.
- Two setup failures remain separate: the initial disposal check expected the wrong error code, then its retry encountered a reused scratch assets directory. The corrected harness uses the actual disposal contract and unique directories. No product defect or accepted timing exclusion is inferred from those failures.

This is a throwaway experiment with source overlays, not a shipping patch. No full application suite, production build, native or device qualification is claimed for it. The generic candidate is rejected; the source-only candidate remains research. Next investigation: split Chromium wide source correction into registration/transport, source evaluation, category construction and result storage on frozen bundles, then use runtime traces to test the observed slow-mode hypothesis before proposing a production implementation.

Independent read-only review recomputed all timing medians/counts and allocation groups, checked the source-specific proof boundary and actual cleanup brackets, and found no Important/Critical issues. Its getter-scope wording correction is incorporated.

## Reproducibility

The adjacent summary and compressed raw receipt retain all primary/control/smoke observations, component results, 20 sampled allocation profiles, semantic records, failure receipts/logs, exact overlay/build/driver/analyzer sources, emitted bundle sources and original/source hashes. Machine-specific roots and a third-party parser comment token matching the publication gate’s private-IP pattern are redacted; measured values are unchanged. Original hashes and stored-text hashes distinguish any redaction. Product code and ordinary benchmark scripts are unchanged from f45ccfab. The two unrelated Bonsai drafts are untouched.

[Summary](2026-12-03-category-row-experiment-summary.json) · [Raw receipt](2026-12-03-category-row-experiment-raw.json.gz). Raw archive SHA-256: `7cad1082c3dcef673315d5183debf4ff27d439b20c80c04f7537a95cb29018dc`.
