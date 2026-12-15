# Linked widgets

A linked widget is a table, chart or metric that draws from another table on the
same dashboard instead of asking a backend. It fetches nothing of its own:
when the source table's rows change, the linked card follows.

## Making one

- From a table card's `⋯` menu: **Create linked table** or **Create linked
  chart**. The new card is added at once, below everything on the tab you are
  looking at, with this card as its source.
- From the widget library: the built-ins **Linked table** and **Linked
  chart**. A click opens a small dialog with a **Source table** dropdown;
  pick a source and press **Create linked table** (or **Create linked
  chart**). These two cannot be added by double-click or by dragging, because
  they need a source first.

The dropdown lists every eligible table on the dashboard, from every tab, as
*card title — tab name*. With none it reads *No eligible table sources in
this dashboard.*

## What can be a source

A table card on the same dashboard, showing its **Table** view: a dropped data
file, a backend table widget, a server snapshot (managed table), or another
linked table. A linked chart is never a source, nor is a LIVE · paged table or
a card switched to its Chart, Transposed or Raw view, and a choice that would
make a loop is refused. The two **Create linked** items appear only on a card
that can be a source. A backend table over 2,000,000 cells offers neither
item, and a card linked to one reports *This table is too large for the table
engine*.

## A linked table

It has its own sorting, filters, columns and **Pivot** drawer, saved with the
card, so one source can feed several differently arranged tables. See
**Tables**.

## A linked SQL table

On the linked SQL table, choose **⋯ → Parameters** or **Show parameters** in the title bar. Edit the **SQL** box there or choose **Expand editor**. The card body shows the applied result. For a chart or metric, edit the source SQL table. Ordinary linked tables have no SQL editor.

To combine tables, choose **Create linked SQL table** on the first card
or **Linked SQL table** in the library. Open **Parameters** and choose
**Expand editor**. Use **+ Add card** to bind tables from other tabs of
this dashboard. Give each a distinct alias. **Schema** shows the field
names, row counts and hidden input fields available to the query.

For example, name two sources `holdings` and `companies`. Check some
holdings and run this query to show the sector for each selected lot.
Make sure companies has one row per symbol to avoid duplicating lots.

```sql
SELECT h.lot_id, h.symbol, c.sector
FROM holdings.selected AS h
LEFT JOIN companies AS c ON c.symbol = h.symbol
ORDER BY h.lot_id
```

- `holdings` reads all rows received by that card before its own filters.
- `holdings.filtered` keeps rows passing its filters.
- `holdings.selected` keeps checked rows that still pass. No checks gives
  zero rows. A checked pivot group includes its contributing detail rows.
- `holdings.presented` reads the same output as an ordinary linked table,
  including grouping and projection. For detail queries, `_row_id`,
  `_filtered` and `_selected` identify rows and their membership.

Open each source tab first. Only complete, authorized local snapshots
qualify. A partial response, unavailable table or unsupported managed
source blocks execution. SQL uses the acquired data locally and never
fetches missing pages. Use one read-only SELECT. External scans, writes
and extensions are disabled.

### Describe query output

Use **Schema** beside a source to inspect its input fields. To inspect the output, leave a single read-only query in the **SQL** box. Do not type `DESCRIBE`. Review the query and sources, choose **Enable locally**, then **Check SQL**. Scroll down to **DESCRIBE result** for column names and DuckDB types in query order. For example, `SELECT COUNT(*) AS lots FROM holdings.selected` describes one column called `lots` with type `BIGINT`.

Use a table alias to qualify an ambiguous field and `AS` to give repeated names unique labels. After editing, enable and check again. A successful check verifies the output schema without calculating result rows. **Preview** runs the query to test actual values and shows up to 100 rows. **Apply** saves and publishes the full result on success. **Revert** discards the edits.

Changing a source selection or filter updates the result and clears old
result checks. If an update fails, repair the source or field before
exporting. **Revoke access** clears the affected results.

For a local metric, return one numeric row and column, for example
`SELECT SUM(market_value) AS portfolio FROM lots`. Apply the query and
choose **Create linked metric** on the SQL table. The card shows the field
and value marked **SQL result**, without inferring units. Empty results
and nulls have no value.

Use **BDOBB Workspace** for sharing. It carries applied SQL, including
literal values, so keep secrets out of queries. Recipients must review
and enable queries locally. Viewers cannot edit or enable SQL.

SQL requires a supported secure browser or enabled macOS desktop build
with WebAssembly and workers. The native iPad app and other native
platforms are disabled. Web startup needs access to the app and its
worker assets. Each query allows 32 MiB of input, 16 MiB and 100,000
rows of output, and 10 seconds to run. Filter or aggregate large results.

## A linked chart

Chart configuration is part of the card's **Parameters**. Open the title-bar chevron or **⋯ → Parameters** to choose the source, chart type, category, measures and series layout. The panel starts closed and its open state saves with the card. Closing it leaves the chart and its saved configuration intact. Changes save as you make them:

- **Chart type** — **Columns (vertical)** (the default), **Bars
  (horizontal)**, **Lines**, **Pie**, **Waterfall** or **Surface (3-D)**.
- **Category** — the column along the axis.
- **Measures** — a button showing what is chosen; it opens a checklist of the
  numeric columns with **All**, **Clear** and **Apply**. The chart redraws once, on
  Apply, and the measures keep the source table's column order.
- **Display** — **Grouped**, **Stacked** or **100% stacked**; offered for
  Columns and Bars.
- **Series from** — **Columns** (one series per measure) or **Rows** (one
  series per row); not offered for Pie, Waterfall or Surface.

Pie draws one measure; with more than one ticked it reads *Pie shows one measure —
choose one*. Pie and 100% stacked refuse negative values and zero totals with a message
instead of drawing; values that are missing are listed under the chart.

Waterfall walks an income statement from revenue to net income, one coloured
walk per year, side by side. It needs a Statement income table with period
columns; a balance sheet, cash flow or plain table reads *Waterfall needs an
income statement table*, and a measure that is not a period reads *Waterfall
needs period columns*. Which way a line steps depends on its original section
(Income up, Expenses down), wherever you show it; moving a line only changes its
position in the walk (*Expenses shown as decreases.*). Profit lines are drawn at
their reported value, with an **Other** step before a subtotal the shown lines
do not add up to. Discontinued operations are ordinary steps and
`calculated_gross_profit` shows as "(calculated)". EBITDA is not part of the
walk: while its row is among the rows the table shows, the chart reads *EBITDA
isn't part of the walk — untick it*, so untick or filter that row out of the
table. Rows with no value for a year are listed under the chart as *Missing: …*.
To put gross and operating profit in the walk, move each into the Expenses
section right after its costs (see Statement models in Tables). Display and
Series from are not offered.

Surface draws a 3-D surface with the category along one axis, the ticked measures
along the other and their values as the height — a volatility surface from a table
with a row per strike and a column per expiry. When the source's rows carry `pair`
and `date` fields it draws one surface for each pair and date, side by side and
titled, on one colour scale; more than six reads *Surface draws at most 6 plots*. With
one measure ticked it draws that measure as a line across the category for each pair
and date instead. It needs at least two rows per plot. Drag to rotate; missing values are
gaps in the surface. Picking Surface on a chart with no category or measures chosen
fills them in from the source widget's `chartDataType` hints when it declares any: the
first `time` or `category` column as the category, every `series` column as a measure.

Until a category and at least one measure are chosen it reads *Choose chart
fields: select a category and numeric measures.* When a chosen field
disappears from the source it reads *Field … is unavailable. Repair chart
fields.* When the source's current scope is successfully empty, for example
after a filter leaves no rows, the chart clears its previous figure and reads
*No selected series match the current filter.* Partial or sample source data
keeps its coverage warnings under the chart.

## Changing or losing the source

**Choose source** — in the `⋯` menu of a linked card, and as a button in its
body — opens the same dialog to point it at another table. There is no
unlink: to stop following a source, remove the card.

While the source is updating, the card keeps showing its last completed result
and reads *Showing completed data (stale).* A linked chart also reads
*Updating chart — showing completed data (stale).* If the source is removed or
stops being eligible, the card reads *Source unavailable* until you choose
another.

**Duplicate** keeps the link. **Copy to ▸** another dashboard drops it, since
a link can only name a card on its own dashboard.

A **BDOBB Workspace** save carries the link and the chart settings; a
**Strict OpenBB Workspace** save writes the card without them. In a viewer
window the chart controls, **Choose source** and the two **Create linked**
items are not offered.

## Linked groups in a pivot

A Page or category filter promoted from a pivot can be linked to a dashboard
parameter group (see **Tables**). Such a control carries a **Group** button
that opens a *Linked group* panel: the group's name and value, whether a
viewer-session choice is overriding it, why the link cannot apply when it
cannot (*Grouping is disabled*, *Group is unavailable*, and so on), and the
members the table has actually seen, a hundred at a time with **Previous
group page** and **Next group page**. Escape or a click outside closes it.
**Saved → Model** lists the same panel for every linked pivot group, up to 64.

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
