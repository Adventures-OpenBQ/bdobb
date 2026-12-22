<!-- Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only. SPDX-License-Identifier: AGPL-3.0-only -->
# Pivot setup: three proposals for BDOBB

December 21, 2026. Based on the `prototype/pivot-setup` branch of `Adventures-OpenBQ/bdobb`, commit 6dbef4b.

## Recommendation

Build **A · Four boxes**. It replaces the nine-tab drawer with Rows, Columns, Values and Filters, and has a place for everything the drawer does today. It has the least on screen of the two options that cover the full feature set.

A is not the quickest by hand. **B · Field list** takes one step less by clicking and three less by dragging. Choose B if building new layouts quickly matters more than a small panel. **C · Sentence** reads best but covers the least.

## The problem

Setting up a pivot on main means working across nine tabs: Arrange, Presentation, Categories, Measures, Pages, Formulas, Category filters, Result filters and Saved. Settings for one field are spread over several of them. A number added to Data Columns also has no aggregation until you choose one.

Any proposal should:

1. Take fewer steps for a common pivot.
2. Show fewer panels.
3. Keep calculated values, member filters, result filters, pages and date grain.
4. Work with statement cards, where the template owns the rows and only the style can change.

## The proposals

### A · Four boxes

[Open A](https://pivot-setup-proto.pplx.app/?variant=A) · [Open A on a statement card](https://pivot-setup-proto.pplx.app/?variant=A&card=statement)

- Each box has a "+ Add" menu that stays open, so you can tick several fields in one visit.
- Aggregation sits on each value, and date grain on each date.
- A filter can become a page picker above the table. Filtering groups by a result is in the Filters menu.
- One Style choice (Plain or Statement) sits beside the boxes, with details under More.
- Saving, model details and the statement template move to the card's menu.

**Strength:** little on screen, with room for every current feature.
**Weakness:** no field list to browse, and calculated values and result filters sit inside menus.

### B · Field list

[Open B](https://pivot-setup-proto.pplx.app/?variant=B) · [Open B on a statement card](https://pivot-setup-proto.pplx.app/?variant=B&card=statement)

- A sidebar beside the table, as in Excel. Tick a field and text goes to Rows, dates to Columns and numbers to Values.
- The same four boxes sit below the list, with the same filter, page and grain controls as A.
- Style is a folding section at the bottom.

**Strength:** the fewest steps by hand, and a familiar pattern.
**Weakness:** the sidebar takes width from the table, which hurts on small cards. Putting a text field in Columns needs a drag or a menu.

### C · Sentence

[Open C](https://pivot-setup-proto.pplx.app/?variant=C) · [Open C on a statement card](https://pivot-setup-proto.pplx.app/?variant=C&card=statement)

- The pivot is one editable line: "Show Sum of Sales by Region › State across Category › Sub-Category for all orders".
- Filters and style open below the line when you need them.

**Strength:** anyone can read what the pivot does.
**Weakness:** no page picker, result filters, calculated values or drag to reorder. Long layouts make a long sentence.

## Side by side

The test task is Perspective's [Sales Report layout](https://gist.github.com/texodus/803de90736a3641ad91c5c7a1b49d0a7): Region › State by Category › Sub-Category, with Sum of Sales and Sum of Profit. The last column is for another proposal.

| | Today | A · Four boxes | B · Field list | C · Sentence | AG Grid (rebuilt) | Other proposal |
| --- | --- | --- | --- | --- | --- | --- |
| Steps by hand | 12 | 9 | 8, or 6 with dragging | 12 clicks (6 picks) | 9, or 7 with dragging | |
| Steps with a starter layout | No starters | 1 | 1 | 1 | No starters | |
| Panels | 9 tabs | 1 | 1 sidebar | 1 line, 2 fold-outs | 2 | |
| Aggregation filled in for you | No | Yes, from a hint | Yes, from a hint | Yes, from a hint | Yes, sum | |
| Date grain | Categories tab | On the date | On the date | In the sentence | Not rebuilt | |
| Member filters | Own tab | Filters box | Filters box | Fold-out | Second panel | |
| Filter groups by a result | Own tab | Filters menu | Value's menu | No | Not rebuilt | |
| Page picker | Own tab | On a filter | On a filter | No | No | |
| Calculated values | Own tab | Values menu (placeholder) | Values box (placeholder) | No | Not rebuilt | |
| Statement card styling | Presentation tab | Yes | Yes | Yes | No | |
| Table width kept | Yes | Yes | No | Yes | No | |

AG Grid is a reference point, not a proposal. It is our rebuild of its Side Bar from the [Columns tool panel](https://www.ag-grid.com/javascript-data-grid/tool-panel-columns/) and [pivoting](https://www.ag-grid.com/javascript-data-grid/pivoting/) docs, so "Not rebuilt" does not mean AG Grid lacks the feature.

### How steps are counted

- A click, tick, menu pick or drag is one step. Counts start with the panel open and an empty layout.
- The prototype's own counter shows 6 for C because it counts a dropdown pick once. Opening the dropdown and choosing is two clicks, so the table uses 12.
- The starter figure applies only because a starter matches this exact layout.
- These are scripted runs of one task. They do not show how long real people take or where they get stuck.

## What it takes to build

These apply to all three proposals:

- **Aggregation hints.** The prototype uses made-up hints, such as Sum for Sales. The real app needs a source for them. Without one, each value needs its aggregation chosen by hand, which adds steps to every count above.
- **Unfinished parts.** Calculated values, fiscal and custom date buckets, saving and model repair are placeholders. They need to connect to the editors on main.
- **Statement styling.** The controls follow the shared Presentation settings on main. No new statement rules are proposed.

One applies to A and B:

- **Pages.** Main stores one page field per pivot, while the prototype lets several filters be page pickers. Either limit it to one or extend the model.

## Comparing another proposal

Run the Sales Report task with the counting rules above, fill in the last column, then ask:

1. Can someone change an aggregation, a date grain and a filter without hunting for it?
2. Where does each of the nine tabs go? Is anything dropped?
3. What happens on a statement card?
4. Does it still work on a narrow card?
5. What does it need that the app does not have yet?

## Decisions needed

1. Small panel (A) or fewest steps (B)?
2. Where should aggregation hints come from: the data provider, the column type, or the user's last choice?
3. Should a pivot allow more than one page picker?
