<!-- Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only. SPDX-License-Identifier: AGPL-3.0-only -->
# Pivot setup prototype (throwaway)

**Question:** how can setting up a pivot be easier and faster, without losing subcalcs, filtering or the statement presentation work?

This folder is a throwaway prototype. Nothing in `src/` of the app imports it; delete the folder once a direction is chosen.

## Run

```sh
cd prototype/pivot-setup
npm install
npm run dev        # or: npm run build && npx vite preview
```

Switch variants with `?variant=current|A|B|C`, the floating switcher, or the left and right arrow keys. Add `&card=statement` for the statement card.

| Key | Variant | Idea |
| --- | --- | --- |
| `current` | Today (main) | The nine-tab drawer as it ships: Arrange, then Measures for aggregation, Categories for date grain, Category filters for members. |
| `A` | One panel | One panel instead of nine: fields, layout and style side by side. Every old panel moves into a control you already touch (table below). |
| `B` | Field list | One sidebar beside the table, like Excel. Tick a field and it lands where it obviously belongs; style sits at the bottom. |
| `C` | Sentence | "Show Sum of Sales by Region › State across Category › Sub-Category for all orders", edited in place. Filters and style open below it only when needed. |

### Where the nine panels went (A)

| Panel on main | New home |
| --- | --- |
| Arrange | The panel itself: Rows, Columns, Values, Filters |
| Measures | Aggregation chip on each value |
| Categories | Grain chip on each date (Fiscal year and Custom buckets shown, not wired) |
| Category filters | Filters zone |
| Pages | "Show as a page picker" switch on a filter; the picker sits above the table |
| Result filters | "Keep groups where…" on a value's menu; listed in the Filters zone |
| Formulas | "+ Calculated value" in Values (not wired) |
| Saved, Model, Statement template | The card's ⋯ menu (not wired) |
| Presentation | Style column |

## Review task

Perspective's Superstore "Sales Report" layout (texodus gist): rows Region › State, columns Category › Sub-Category, Sum of Sales and Sum of Profit. The state panel counts actions and ticks off each part. Measured in headless Chromium: Today 12, A 8 (1 with the starter), B 8, C 6.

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
