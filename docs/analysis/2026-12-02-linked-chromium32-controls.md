# Chromium 32-card scrolling controls

The original 20-pair cohort showed a cached-scroll median paired candidate/baseline ratio of 1.075, with the candidate slower in 15/20 pairs. This warranted a separate investigation rather than attributing the result to noise from the WebKit experiment.

A fresh interleaved control run completed four identical-candidate A/A pairs and four historical-baseline/candidate A/B pairs, plus two discarded warm-up pairs: 20 full workflow replays. Product code, source snapshots, built artifacts and the existing timing driver remained unchanged. Each replay passed all 18 actions' intent/readiness checks, exact final result equality within pairs, the selected-row and 2,001,000 total controls, no page errors and zero workers after dashboard disposal. Source/artifact/harness checks passed again after collection.

## Matched scrolling differences

Values below are medians of within-pair differences, arm B minus arm A. A/A uses candidate for both arms; A/B uses qualified baseline `fc0b7136` for A and candidate `428d9093` for B.

| Measure | Original 20 A/B pairs | Fresh four A/B pairs | Fresh four identical-build A/A pairs |
|---|---:|---:|---:|
| Visible scroll-sequence duration | +10.0ms | +7.8ms | −8.3ms |
| Renderer TaskDuration through quiet | +3.6ms | +2.6ms | −11.4ms |
| ScriptDuration through quiet | −0.65ms | −0.90ms | +0.16ms |
| LayoutDuration through quiet | approximately 0ms | +0.014ms | +0.074ms |
| RecalcStyleDuration through quiet | +0.062ms | +0.044ms | −0.143ms |

The candidate was slower in three of four fresh A/B pairs. Their visible differences ranged from −10.2 to +16.2ms; identical-build A/A differences ranged from −26.2 to +18.5ms. The small directional wall-time difference repeats, but scripting decreases and layout barely changes. These measurements do not identify a code-level cause or justify changing product behavior. TaskDuration is renderer task time, not total CPU. Four pairs do not support new p95 or statistical-significance claims.

The workflow includes a five-position cached scroll, native browser frame waits, driver round trips and row-identity checks. The visible measurement is not pure rendering CPU or per-frame latency. A separate trace is needed to inspect task, paint and frame activity without mixing trace overhead into these timings.

[Receipt and byte hashes](2026-12-02-linked-chromium32-controls-evidence/receipt.json), [all replay records](2026-12-02-linked-chromium32-controls-evidence/records.json.gz), [paired/CDP summaries](2026-12-02-linked-chromium32-controls-evidence/summary.json.gz), [metadata](2026-12-02-linked-chromium32-controls-evidence/run.json.gz), [completion marker](2026-12-02-linked-chromium32-controls-evidence/complete.json.gz), [runner with normalized local paths](2026-12-02-linked-chromium32-controls-evidence/runner.mjs) and [log](2026-12-02-linked-chromium32-controls-evidence/run.log) preserve this evidence. Original local files remain under `/tmp/linked-chromium32-controls-r1`. Published script paths use `<user-home>` and include repository license headers; metadata/receipt retain the original executed-script hash. Runtime-object completion digests differ from raw-file hashes.

## Separate instrumented scrolling traces

Two untraced warm-ups followed by baseline/candidate/candidate/baseline diagnostic captures completed. All six replays passed final semantic equality, selected-row/total controls and worker cleanup. Source, artifact and harness hashes remained stable. Each accepted capture asserted no trace-buffer loss and required phase 8 plus all five visible-completion markers. Marker installation was checked both before and after the app globals initialize. These captures have extra instrumentation and must not be pooled with timing controls or used to claim a latency speedup.

The diagnostic window starts when the cached-scroll action is activated and ends at the final successful visible-completion predicate for scroll offset 28,000. This excludes the quiet tail and final driver row-read/round-trip work, so it is not identical to the benchmark's visible-duration endpoint. Durations below are unions of clipped main-thread intervals per event name; nested categories overlap and **must not be added together**. Task duration covers child work, including layerization and script calls.

| Capture order | Source | Diagnostic window | Main-thread tasks | Layerize | FunctionCall | Layout | Paint |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | baseline | 146.7ms | 112.5ms | 42.2ms | 9.9ms | 5.3ms | 5.8ms |
| 2 | candidate | 118.9ms | 97.1ms | 33.7ms | 8.5ms | 4.8ms | 4.9ms |
| 3 | candidate | 163.4ms | 116.5ms | 43.8ms | 9.0ms | 5.3ms | 6.0ms |
| 4 | baseline | 119.4ms | 99.8ms | 35.2ms | 9.9ms | 5.4ms | 6.2ms |

Both builds show a faster and a slower capture; each has ten `FireAnimationFrame` callbacks across the five-position scroll. `Layerize` is the largest named rendering subregion inspected (about 34–44ms), above `FunctionCall` (about 8.5–10ms), layout (about 5ms) and paint (about 5–6ms). This points to layer construction as a better next profiling target than additional table-calculation caching. It does not attribute the cost to a particular CSS rule, prove a causal candidate regression, or establish that changing containment would improve performance. The shared `src/styles.css` has no diff across these source snapshots.

The next concrete experiment is inspecting layer counts/compositing reasons around fixed-size scroll bodies, then testing whether a narrowly scoped visibility/containment change actually reduces layer work. That experiment must retain pinned rows/columns, sticky headers, row identity and scrolling, dropdown overflow/stacking, and drag/resize behavior in Chromium and WebKit. Existing CSS comments and table tests document prior dropdown/stacking regressions, so containment should not be promoted from this trace alone. No product changes were made here.

[Trace receipt and hashes](2026-12-02-linked-chromium32-trace-evidence/receipt.json), [compact event summary](2026-12-02-linked-chromium32-trace-evidence/summary.json), [replay records](2026-12-02-linked-chromium32-trace-evidence/records.json.gz), [metadata](2026-12-02-linked-chromium32-trace-evidence/run.json.gz), [completion marker](2026-12-02-linked-chromium32-trace-evidence/complete.json.gz), [trace runner](2026-12-02-linked-chromium32-trace-evidence/linked-chromium32-trace-r1.mjs), and [marker installer](2026-12-02-linked-chromium32-trace-evidence/linked-chromium32-marker.mjs) retain the evidence. Four compressed main-thread scroll-event windows are archived alongside them. Every per-name interval union and each five-marker sequence were independently recomputed from those windows. Full browser traces remain locally under `/tmp/linked-chromium32-trace-r1`; their uncompressed SHA256s are recorded in the summary. Published script copies normalize home paths and add license headers; metadata retains original executed-script byte hashes.

The subsequent [compositing-layer and containment experiments](2026-12-02-linked-containment-experiment.md) found fewer layers without a speedup for visibility containment, and a promising four-pair scrolling result for layout/paint containment. Product source remains unchanged.

The [fresh 20-pair paint-containment qualification](2026-12-03-paint-qualification-results.md) did not confirm the favorable small pilot. The rule is not promoted.
