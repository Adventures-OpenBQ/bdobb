# Statement as a Pivot presentation preset

15 December 2026 · Design for review · BDOBB main at c89271c8

## Intent

Give any grouped Pivot the readability of a financial statement. A user can turn on section folds, indentation, horizontal rules and emphasized totals independently. Keep View → Statement as a quick way to read financial data. Applying a style to a regional sales pivot must preserve its measures, grouping, aggregation, order and selection.

## Approaches

- **A. Share settings only.** Small initial change, but two implementations would still decide which rows survive a fold and where to draw lines.
- **B. Use one Pivot presentation system.** Selected by the user. Adapt existing results to one row model, one folding policy and one set of row and cell components. More integration work, but a change to section behavior then applies to both financial and ordinary pivots.
- **C. Enhance only the Statement renderer.** Lowest cost, but the controls would remain unavailable to other pivots.

## User experience

Add **Presentation** to the Pivot drawer. Keep the existing Statement template editor for mapping fields and defining formulas. Make Presentation accessible in View → Statement, where WidgetCard currently hides PivotToggle. Use the same panel there, with only applicable controls. Preserve keyboard navigation, narrow drawer behavior, read-only access rules and focus return.

    Pivot → Presentation
    Preset                     Statement ▾
    ☑ Collapsible sections     Expand all   Collapse all
    ☑ Indent details           ☑ Bold totals
    ☑ Keep totals visible when collapsed
    Horizontal lines           Sections and totals ▾

    ▸ Operating expenses              FY2025    FY2024
      Total operating expenses         3,300     3,030

**Proposed defaults.** Plain Pivot restores today's ordinary Pivot appearance and fold behavior. Statement enables all four switches and uses Sections and totals. Lines can be None, Sections and totals, or Every row. Apply a single stronger top rule to section headings and totals, a thin separator between ordinary rows in Every row, and no body rules in None. Keep header boundaries, focus and selection indicators independent. Bold applies to totals and subtotals. Indentation follows hierarchy depth and never shifts numeric cells.

Changing a setting shows Custom. Save the effective settings with that card, including a custom combination. The first release has two built-ins and per-card customization. A global library of named styles is outside this change. Changing presets leaves fold choices intact. Disable group-only controls on flat results and explain that a row group is required.

View → Statement selects the existing financial projection and uses the Statement preset on first use. Choosing the Statement preset inside an ordinary Pivot changes presentation only. Switching back restores the previous Pivot configuration. Keep separate card overrides for the two contexts. A template displayed as a Pivot uses the Pivot context with its existing template defaults. Preserve reported values, percentage and year-over-year readings where supported, line filtering and repeated-line controls. Preserve fiscal column order and company grouping supplied by the existing projection. Arbitrary date sorting and new financial calculations are outside this work.

## Folding rules

- Use stable section IDs with the current name fallback for older statements. Use existing typed group paths for Pivot. Preserve nested fold choices when reopening a parent. Disabling collapsibility expands the presentation and hides fold buttons without erasing saved folds. Re-enabling restores them.
- Expand all and Collapse all act on the current report hierarchy, including offscreen groups, in a single state change. Keep unrelated cards and filtered-out group identities intact. Use existing execution expansion operations for lazy groups. Never infer hierarchy from just the mounted viewport.
- Keep a group heading visible. Preserve any existing aggregate cells on that heading. With Keep totals enabled, also retain the section's directly owned, explicitly tagged totals and subtotals in source order. Hide descendant sections when their parent closes. With it off, hide all children. A grand total outside the group remains visible. Never copy, calculate or infer a total from text, bold face or position. With no eligible total, collapse to the heading alone.
- Apply existing visibility, repeat and line filters before deciding what survives. Never reveal a filtered or unauthorized row. A fold cannot change the selected data, formula inputs or financial reading. Keep the fold button focused and expose its name and expanded state to assistive technology.

## Integration boundaries

1. **Inputs.** Keep the current worker, template compiler, fiscal logic and provider taxonomy. StatementWorkerView retains snapshot ownership, stale/error/empty handling and refresh. Adapt its completed result after existing reading and visibility transforms. Adapt TableRenderer's PivotRowMeta and execution slots, including template sections. Pass stable identity, parent, depth, row role, expansion, cell values, formats and errors to a common Pivot presentation layer. Use statement item emphasis and producer metadata for line roles. If an execution path drops roles or suppresses collapsed totals upstream, propagate roles and eligible summary rows through its visible-row projection before windowing. Preserve the original full result for data consumers.
2. **Output.** Share the row policy, folding controls, section and total markup, formatting and CSS across those inputs. Replace StatementRenderer's private table loop. Retain the existing virtual table windowing, selection gutters, pinned columns and row actions where applicable. Compute visible counts, offsets and keyboard targets from the same projected sequence. Avoid materializing a second full dataset. Styling alone must not refetch, reaggregate, or invalidate worker snapshots.
3. **Persistence.** Add optional validated presentation settings to DashboardCard and the dashboard store patch surface, independent of tableDefinition and statement.collapsed. Persist through current dashboard storage and compatible BDOBB Workspace codecs. Preserve legacy fold keys and existing Pivot expansion state. Apply changes atomically, retain the last saved state and surface failure on a rejected write. Keep Strict OpenBB output free of BDOBB settings. Follow the versioned wrapper pattern in exportCompatibleApp, keyed by card instance. Strip presentation settings before invoking older codecs and reattach validated settings on import. Emit no new wrapper for untouched cards. Respect frozen profile schemas and use existing omission reporting for unsupported targets.
4. **Compatibility.** Unmodified old cards open with their prior appearance, including every-row Statement lines and folds hiding all children. Treat a saved Statement view or any saved statement state (including an empty fold list) without presentation settings as legacy. Keep that behavior when switching away and back. If a view change or clearing the last fold would erase the only legacy marker, persist the equivalent legacy settings in that same edit. A card with neither marker nor saved Statement settings gets the new defaults on its first explicit entry into Statement. Save them with that view change. Explicitly choosing the Statement preset overrides legacy styling while retaining fold identities. Do not rewrite dashboards on load. Preserve imported legacy pivotView mappings. Existing Statement CSV, JSON and XLSX exports use the complete reported projection regardless of presentation. Preserve ordinary Pivot export scope, linked results and agent data contracts. No new export styling.
5. **Builder choices.** Component names, internal type names, storage field spelling, CSS tokens and test fixture organization are left to implementation. Keep existing provider and formula semantics, including zero, missing values and error cells. Use original BDOBB styling with Libre Terminal's ordered lines, aligned values and subtotal hierarchy as visual guidance.

## Acceptance

- Compare the same grouped financial fixture through View → Statement and template Pivot. Verify row order, formats, fiscal headers, multiple companies, totals, errors and visibility. Verify an ordinary grouped Pivot, a flat result and a nested group with its own aggregate and no separate total.
- Exercise every line mode, independent switches, individual and bulk folds, nested reopening, filters, refresh, rename by stable ID, preset reset and switching views. Switch a legacy card with saved folds from Table to Statement and back, then clear its last fold, reload and verify the legacy styling survives until explicit preset selection. Verify actual displayed rows and numbers, including multiple subtotals and a group with no total.
- Round-trip old and new cards through dashboard save/reload and compatible Workspace import/export. Check strict omission, malformed settings, failed writes and card isolation. Compare exported contents and linked values before and after styling and folds against each mode's existing contract.
- Check keyboard and touch interaction, accessible names and focus, light and dark themes, narrow layouts, large virtualized results and scroll restoration. Verify no added provider calls on presentation edits. Update in-app help. Follow the repository regression and storage rules for any test runs.

## References

[BDOBB Statement help](../../../src/help/topics/statement-view.md) · [Libre Terminal statement design reference](https://github.com/samlazs/libre-terminal/blob/main/terminal/static/statements.js)
