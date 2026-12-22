<!-- Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only. SPDX-License-Identifier: AGPL-3.0-only -->
# Pivot setup prototype (throwaway)

**Question:** how can setting up a pivot be easier and faster, without losing subcalcs, filtering or the statement presentation work?

This folder is a throwaway prototype. Nothing in `src/` of the app imports it; delete the folder once a direction is chosen.

The written proposals and comparison are in [PROPOSALS.md](PROPOSALS.md), built into the site as `proposals.html`.

## Run

```sh
cd prototype/pivot-setup
npm install
npm run dev        # or: npm run build && npx vite preview
```

Switch variants with `?variant=current|A|B|AG|C`, the floating switcher, or the left and right arrow keys. Add `&card=statement` for the statement card.

| Key | Variant | Idea |
| --- | --- | --- |
| `current` | Today (main) | The nine-tab drawer as it ships: Arrange, then Measures for aggregation, Categories for date grain, Category filters for members. |
| `A` | Four boxes | Only Rows, Columns, Values and Filters, each with its own + Add (a menu that stays open so you can tick several fields). One Style preset beside them, details under More. No field list, no tabs, no footer. |
| `B` | Field list | One sidebar beside the table, like Excel. Tick a field and it lands where it obviously belongs; style sits at the bottom. |
| `AG` | AG Grid | AG Grid Enterprise's Side Bar, rebuilt for comparison (no AG Grid dependency): Pivot Mode switch, column list, then Row Groups, Values and Column Labels. Filters are a second tool panel. |
| `C` | Sentence | "Show Sum of Sales by Region › State across Category › Sub-Category for all orders", edited in place. Filters and style open below it only when needed. |

### Where the nine panels went (A · Four boxes)

| Panel on main | New home |
| --- | --- |
| Arrange | The four boxes; fields come from each box's + Add |
| Measures | Aggregation chip on each value |
| Categories | Grain chip on each date (Fiscal year and Custom buckets shown, not wired) |
| Category filters | Filters zone |
| Pages | "Pick one at a time" on a filter's chip; the picker sits above the table |
| Result filters | Filters + Add → "Filter groups by a result" |
| Formulas | Values + Add → "Calculated value…" (not wired) |
| Saved, Model, Statement template | The card's ⋯ menu, with Clear layout (not wired, except Clear) |
| Presentation | Style preset beside the boxes; the switches sit under More |

### Sales Report step counts

Measured in headless Chromium on the current build. Each click, tick, menu pick or drag counts as one action.

| Variant | Actions | How |
| --- | --- | --- |
| Today (main) | 12 | Drag six fields, then set Sum on each value in Measures |
| A · Four boxes | 9 (1 with the starter) | + Add on each box, ticking several fields per menu |
| B · Field list | 8 (6 by dragging) | Tick four fields, then More → Add to Columns twice, or drag both to Columns |
| AG Grid | 9 (7 by dragging) | Pivot Mode on, tick Region, State, Sales, Profit, then right-click → Add to labels for Category and Sub-Category; dragging both to Column Labels instead takes 7 |
| C · Sentence | 12 clicks (6 picks) | One dropdown pick per slot; opening the dropdown and choosing is two clicks, which the on-screen counter records as one |

### What the AG Grid rebuild copies, and what it leaves out

Copied from the AG Grid docs (pivoting, Columns tool panel): the Pivot Mode switch; ticking a column adds a group for text and dates and a value for numbers; Column Labels only through drag or the right-click "Add to labels"; the value pill menu with Value Aggregation, Move Up and Move Down; the label "sum(Sales)"; Column Labels hidden until Pivot Mode is on; filters in their own tool panel.

Left out: the optional Pivot Panel above the grid, column header menus, AG Grid's date grouping (dates group by day), and anything about statements, since AG Grid has no statement template or presentation.

## Review task

Perspective's Superstore "Sales Report" layout (texodus gist): rows Region › State, columns Category › Sub-Category, Sum of Sales and Sum of Profit. The state panel counts actions and ticks off each part. Measured counts are in the table above.

Statement card: fold Sales with "Keep totals visible" on; Total sales stays. Switch to Plain Pivot; folds stay as they are and the untagged-total rule hides Total sales.

## Ground rules kept from the statement presentation spec

- One shared presentation system: every variant uses the same Presentation controls and wording as `PresentationPanel.tsx`, and `visible()` is copied from `src/lib/pivotPresentation/policy.ts`.
- Pivot and statement cards keep separate style state.
- Statement rows come from the template; no variant lets you rearrange them, and none infers totals.
- Changing a preset leaves folds alone.

## Mocked

- Superstore has no provider aggregation hints, so `FIELDS` carries mock suggestions (Sales, Profit, Quantity: Sum; Discount: Mean).
- The Superstore P&L template is illustrative; its figures are computed from the sample.
- Formulas, Pages, Result filters, Saved and Categories beyond grain are placeholders.

## Verdict

_To be filled in after review._
