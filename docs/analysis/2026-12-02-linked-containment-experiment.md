**Qualification update:** [Fresh 20-pair browser cohorts](2026-12-03-paint-qualification-results.md) did not confirm the paint pilot's gain. Do not promote the rule. The measurements below remain the historical four-pair pilot.

# Table compositing layers and containment experiments

**Historical pilot conclusion:** `contain: layout paint` appeared promising; offscreen `content-visibility` was rejected for this latency goal. These were throwaway browser-only CSS spikes against the same frozen candidate `428d9093`. Product CSS and application code remain unchanged.

## Layer inspection

Replayed the established 32-card / 2,000-row fixture, then enabled Chromium's LayerTree domain after navigation and inspected layers immediately before the warmed cached-scroll action. Inspector work and geometry/menu guards occur before the action clock; these inspection replays are not used as latency observations. Layer backend nodes were mapped to DOM nodes and their nearest card owner, with compositing reasons retained.

| Temporary style | Layers | Drawing layers | Card owners represented in layer map | Overlap reason | Overflow-scrolling reason |
|---|---:|---:|---:|---:|---:|
| Unchanged control | 240 | 201 | 32 | 199 | 39 |
| Scroll-area layout + paint containment | 240 | 201 | 32 | 199 | 39 |
| Execution-body offscreen visibility | 101 | 82 | 13 | 80 | 19 |

A layer may have multiple reasons, so reason columns must not be summed into a layer total. Card-owner counts describe mapped layers, not mounted cards, source requests, workers or supported capacity. The visibility variant cut total layers about 58%, but that proxy did not predict better latency.

The temporary rules were:

```css
/* Candidate 1: preserves the layer count. */
.table-scroll { contain: layout paint !important; }

/* Candidate 2: reduces layers; rejected after timing. */
.table-execution-layout {
  content-visibility: auto !important;
  contain-intrinsic-size: auto 300px !important;
}
```

`!important` makes a browser-injected override unambiguous; it is not a proposed production style convention.

## Inspector-free paired timing

Each style received its own fresh Chromium run: one discarded warm-up pair, then four control/style pairs with alternating order. Both arms use the exact same candidate artifact and full 18-action workflow; only the injected CSS differs. No LayerTree collector, extra geometry reads or menu checks run in these measured replays. Original baseline/candidate timing cohorts are not pooled with these CSS experiments.

| Target | Visibility variant: median paired change | Layout + paint variant: median paired change |
|---|---:|---:|
| Cached scroll visible sequence | +5.6ms / +4.0%; slower 3/4 pairs | **−20.7ms / −13.9%; faster 4/4 pairs** |
| Renderer TaskDuration for scroll action through quiet | +5.3ms | **−10.5ms** |
| Source Refresh visible time | +16.7ms / +1.2% | −37.3ms / −2.6% |
| Whole-workflow renderer TaskDuration | +72.6ms / +3.9%; higher 4/4 pairs | +5.7ms / +0.3%; higher 2/4 pairs |

Percentages are medians of within-pair ratios, not ratios of the separate medians. For paint containment, the separate scroll medians are 140.1 → 125.5ms; its paired differences range from −29.0 to −7.9ms. Visibility scroll differences range from −26.3 to +29.6ms. Whole-workflow TaskDuration sums action-plus-quiet renderer intervals, excludes worker CPU and final oracle reads, and is not total app CPU. The paint cohort includes a +266.5ms whole-workflow task-time outlier in one pair; it remains included. No overall workflow CPU improvement is claimed.

The result supports a focused scrolling pilot benefit from layout/paint containment, even though layer count remains unchanged. It does not establish why that CSS helps; no instrumented control/paint trace was collected to attribute the saving specifically to Layerize. Four pairs do not establish reliable p95, confidence intervals, a production SLO, or supported chart/table/user capacity. Refresh differences are ancillary observations, not a separate backend/cache improvement.

## Correctness and interaction checks

All valid Chromium inspection variants passed the existing full workflow, exact final logical-result equality, one selected row, the 2,001,000 filtered total, current-revision checks, no page errors and zero workers after dashboard disposal. Geometry checks exercised 150px horizontal scrolling with zero sticky-header top offset and zero pinned-gutter left offset. Portalled context menus were visible and actionable outside the contained scroll body. The full workflow also exercises native column-width dragging, saved-definition paging, row identities at five warmed scroll positions, source Refresh, shared filter changes and explicit empty results.

A separate WebKit browser fixture enabled collapsed card controls. Control, visibility and paint variants passed:

- Collapsed controls remained actionable above the table.
- Native card resizing and title-handle dragging changed the layout, which was then restored.
- Sticky headers and pinned gutters retained their positions during horizontal scrolling.
- Portalled context menus remained actionable and dismissed with Escape.
- Full workflow results matched the reference control, with identical fixture/browser hashes and no worker leak.

The paint WebKit replay was checked against the previously completed control on the same artifact, fixture and browser version; it was not a fresh latency pair. These are browser WebKit guards, not packaged/native Tauri acceptance or an exhaustive UI suite. Ordinary row counts in the fixture were not expanded to every legacy/remote table mode. The CSS selector `.table-scroll` could affect those modes if promoted, so the pilot does not qualify them automatically.

## Preserved invalid attempts

The first layer collector enabled LayerTree before navigation and received no layers. Its three UI/workflow replays passed, but zero is **invalid layer evidence**, not a layer reduction. A small independent browser probe confirmed layer events after content loaded; the corrected collector enables after navigation, requires a nonempty layer event, and retained all three fresh inspection variants.

The first collapsed-controls WebKit attempt stopped in the unmodified control because the standard workflow tried to click the hidden Pivot button. The corrected diagnostic opens the root card's controls before that existing action. It then executes the same action and extra guards. The original incomplete attempt and screenshot remain local, with normalized failure records/logs archived; it is not counted as a containment failure or pass.

## Pilot decision (superseded by broader qualification)

Keep product source unchanged. Do not retain the visibility variant as a latency optimization merely because it has fewer layers. The next qualified candidate is the narrowly scoped layout/paint rule: repeat a larger matched timing cohort and cover remaining table modes/native UI before deciding whether to promote it. Broader rollout, production capacity and total-server-load claims are unsupported by this spike.

[Receipt with cohort statuses and original/published SHA256s](2026-12-02-linked-containment-evidence/receipt.json) and [independently recomputed summary](2026-12-02-linked-containment-evidence/summary.json) retain the evidence. The archive contains layer/reason/DOM records, geometry and WebKit guards, inspector-free timing records, source metadata, completion markers, executed runner copies and failure logs. Invalid and incomplete cohorts are explicitly labeled. Full local experiment directories remain under `/tmp/linked-layer-spike-r1`, `/tmp/linked-layer-spike-r2`, `/tmp/linked-containment-timing-r1`, `/tmp/linked-containment-webkit-r1`, `/tmp/linked-containment-webkit-r2`, `/tmp/linked-containment-paint-timing-r1` and `/tmp/linked-containment-paint-webkit-r1`.

Published copies normalize machine home-directory prefixes and add repository license headers. Original source/script byte hashes remain in the receipt and run metadata; runtime-object digests are distinct from archived-file SHA256s. Frozen build artifacts remain local, so this is not a self-contained portable build bundle. The [benchmark runbook](2026-12-02-linked-cumulative-runbook.md) explains the source/dependency/artifact prerequisites. See the [preceding Chromium trace investigation](2026-12-02-linked-chromium32-controls.md) for the reason this experiment targeted rendering rather than table calculation.
