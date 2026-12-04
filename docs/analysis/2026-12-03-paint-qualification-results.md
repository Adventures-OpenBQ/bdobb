# Broader paint-containment qualification

**Do not promote the paint-containment rule.** The four-pair pilot's scrolling gain did not reproduce reliably in fresh 20-pair cohorts. Browser compatibility passed, but Chromium's matched scrolling result was unfavorable and order-sensitive, while WebKit was neutral. Product CSS and application source remain unchanged.

## Fresh 32-card timing results

Both arms execute the exact frozen TypeScript candidate `428d9093`; paint adds only the browser-injected rule `.table-scroll { contain: layout paint !important; }`. No pilot observations are pooled into these cohorts.

| Browser | Measured pairs | Median paired scroll change | Median paired paint/control | Paint slower | Scroll sample p95, control → paint |
|---|---:|---:|---:|---:|---:|
| Chromium | 20 | **+12.1ms** | **1.084** | **13/20** | 174.8 → 190.8ms |
| WebKit | 20 | +0.3ms | 1.002 | 10/20 | 167.8 → 167.6ms |

Separate, unpaired scroll medians were Chromium 155.0 → 149.3ms and WebKit 150.3 → 150.4ms. A difference between separate medians is not the median of the matched differences. In particular, Chromium's lower paint median must not be presented as a confirmed speedup when its matched observations are unfavorable.

Chromium's scrolling renderer TaskDuration increased by a paired median 5.1ms (paint higher in 13/20 pairs). Whole-workflow renderer TaskDuration increased by a paired median 42.2ms / 2.3%, higher in 16/20 pairs. It sums action-plus-quiet renderer intervals, excludes worker CPU and final oracle reads, and is not total application CPU. WebKit CDP task metrics are unavailable. Refresh's paired differences were small: Chromium +9.6ms / +0.7%; WebKit −12.5ms / −0.7%. All actions and startup, including unfavorable tail observations, remain in the [full timing tables](2026-12-03-paint-qualification-actions.md).

## Order sensitivity and interpretation

| Browser | Scroll order subset | Pairs | Median paired paint−control | Median paired paint/control | Paint slower |
|---|---|---:|---:|---:|---:|
| Chromium | Control first | 10 | −1.0ms | 0.993 | 4/10 |
| Chromium | Paint first | 10 | +16.7ms | 1.118 | 9/10 |
| WebKit | Control first | 10 | −5.7ms | 0.963 | 4/10 |
| WebKit | Paint first | 10 | +3.0ms | 1.019 | 6/10 |

Order alternated and each primary cohort has ten pairs of each order. The remaining order sensitivity limits causal attribution: this is not proof that containment inherently causes an 8.4% production regression. It is sufficient reason to withhold the pilot's improvement claim and leave product behavior unchanged. No statistical significance, production p95/SLO, capacity, server-load or native-memory claim follows.

If rendering work is pursued further, the next measurement should separate frame/driver waits from rendering and control browser-process/carry-over effects before trying more CSS variants. Another favorable small batch would not override the larger conflicting evidence. No additional exploratory repeats were used to rescue this candidate.

## Compatibility qualification

**76 existing assertions passed:** zero failures, flakes or skips. The control/paint matrix ran Chromium and WebKit table virtualization, full-row reachability, sticky headers, pinned columns, collapsed-control dropdown actionability, transposed views, formatting/borders, filtering, reload persistence, reset behavior, linked report/chart output and model repair. WebKit additionally exercised date-filter editing, width and relative-date refresh behavior.

The repository assertions were copied unchanged into temporary test files; only imports and CSS/page-error/probe hooks were added. Sources and the dependency lock were hashed before/after. These correctness tests used the existing Vite browser shim and owned local mock backend, not the optimized timing artifacts. Both use the same production source snapshot. Reproduction copies retain those import/hook changes explicitly.

The late orchestration cleanup had an error: Playwright exited 0 after all 76 passes, then the outer runner exited 1 after a redundant process-group signal raised EPERM. Its original script and log are retained. Before timing began, a separate check confirmed the owned Vite PID was absent, both owned ports refused connections and no Playwright process remained. The compatibility receipt preserves both the failure and independent cleanup verification; no test was rerun or assertion relaxed to replace it. This historical orchestration runner should not be reused without correcting its post-exit cleanup handling.

## Coverage and collection contract

- Primary performance: 20 fresh pairs each in Chromium/WebKit, 32 cards, 2,000 rows.
- Additional checks: one measured pair plus a discarded warm-up pair each for eight-card wide and long-label fixtures in both browsers. All four passed correctness; these are not evidence of their latency distributions.
- Total: **44 measured pairs / 88 measured replays**, plus six discarded warm-up pairs: **100 complete workflow replays**.
- Wide fixtures execute 18 actions, storing 128 categories and 25 formulas with pivot output disabled. Long-label fixtures use 1,024 rows and 17 actions because no Saved-definition paging is needed. This does not measure 25 active formula calculations.

Every workflow replay passed intended UI/readiness checks, exact final logical-result equality, current active/requested/source revisions, one selected row, the correct filtered total (2,001,000 wide; 524,800 long-label), no page errors and zero workers after disposal. A post-disposal computed-style probe verifies the injected rule without adding work inside action timers. Actual engine, source/artifact hashes and full harness hashes were checked; all records use the same artifact.

The shared host paused only between conditions for other authorized validation. Gaps before Chromium labels and before WebKit32 are recorded. Both 20-pair primary cohorts collected continuously; no trial spans a pause and no measured pair was discarded. Every condition got its own discarded warm-up pair. The browser process and filesystem were warm; each replay used a fresh context. Width gestures include their real save debounce and scrolling includes driver/frame waits and row checks. This is an interactive Mac replay, not an isolated lab.

Packaged/native Tauri rendering acceptance, Firefox, remote SSRM timing distributions, native RSS and large enabled-pivot performance remain outside this qualification. The available native harness measures workers rather than React UI and was not relabeled as rendering evidence. Since the intended browser latency benefit did not qualify, no production/native rollout was attempted.

## Evidence

[Archive receipt with source/published SHA256s](2026-12-03-paint-qualification-evidence/receipt.json), [independent recomputation](2026-12-03-paint-qualification-evidence/independent-audit.json.gz), [matrix metadata](2026-12-03-paint-qualification-evidence/matrix-run.json.gz), [completion marker](2026-12-03-paint-qualification-evidence/matrix-complete.json.gz), [collection gaps](2026-12-03-paint-qualification-evidence/matrix-gaps.json.gz), [compatibility report](2026-12-03-paint-qualification-evidence/compatibility-report.json.gz), and [separate cleanup verification](2026-12-03-paint-qualification-evidence/compatibility-cleanup-verification.json.gz) retain the observations. Per-condition raw records/summaries/completion markers and copied tests/runners/configs are archived alongside them.

The independent audit checked all 76 test outcomes, 44 pair counts and order, computed containment, source/fixture/result identity, selection/totals/cleanup, and recomputed every reported action median, paired delta/ratio and descriptive sample p95. Published home paths are normalized and script copies may include license headers; original byte hashes remain in the receipt. Runtime-object completion digests differ from raw-file hashes. Full local folders remain under `/tmp/linked-paint-legacy-r1` and `/tmp/linked-paint-broad-r1`; frozen builds remain local, so this is not a self-contained portable bundle.

The [earlier four-pair containment experiment](2026-12-02-linked-containment-experiment.md) remains a historical pilot. This qualification supersedes its favorable paint-containment inference without altering its original measurements.
