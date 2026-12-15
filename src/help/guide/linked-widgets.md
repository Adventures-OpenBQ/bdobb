---
type: Note
tags: [bdobb, help, widgets, tables, charts, linked]
---

# Linked Widgets

A linked widget is a table, chart or metric that draws from another table on the same dashboard instead of asking a backend. It fetches nothing of its own: when the source table's rows change, the linked card follows.

## Making one

- **From a table card's `⋯` menu** — **Create linked table** or **Create linked chart**. The new card is added at once, below everything on the tab you are looking at, with that card as its source. See [[widget-cards|Widget Cards]].
- **From the widget library** — the built-ins **Linked table** and **Linked chart**. A click opens a small dialog with a **Source table** dropdown; pick a source and press **Create linked table** (or **Create linked chart**). These two cannot be added by double-click or by dragging, because they need a source first. See [[widget-library|The Widget Library]].

The dropdown lists every eligible table on the dashboard, from every tab, as *card title — tab name*. With none it reads *No eligible table sources in this dashboard.*

## What can be a source

A table card on the same dashboard, showing its **Table** view: a dropped data file, a backend table widget, a server snapshot (managed table), or another linked table. A linked chart is never a source, nor is a LIVE · paged table or a card switched to its Chart, Transposed or Raw view, and a choice that would make a loop is refused. The two **Create linked** items appear only on a card that can be a source. A backend table over 2,000,000 cells offers neither item, and a card linked to one reports *This table is too large for the table engine*.

## A linked table

It has its own sorting, filters, columns and **Pivot** drawer, saved with the card, so one source can feed several differently arranged tables. See [[tables|Tables]].

## A linked chart

Chart configuration is part of the card's **Parameters**. Open the title-bar chevron or **⋯ → Parameters** to choose the source, chart type, category, measures and series layout. The panel starts closed and its open state saves with the card. Closing it leaves the chart and its saved configuration intact. Changes save as you make them:

- **Chart type** — **Columns (vertical)** (the default), **Bars (horizontal)**, **Lines**, **Pie**, **Waterfall** or **Surface (3-D)**.
- **Category** — the column along the axis.
- **Measures** — a button showing what is chosen; it opens a checklist of the numeric columns with **All**, **Clear** and **Apply**. The chart redraws once, on Apply, and the measures keep the source table's column order.
- **Display** — **Grouped**, **Stacked** or **100% stacked**; offered for Columns and Bars.
- **Series from** — **Columns** (one series per measure) or **Rows** (one series per row); not offered for Pie, Waterfall or Surface.

Pie draws one measure; with more than one ticked it reads "Pie shows one measure — choose one". Pie and 100% stacked refuse negative values and zero totals with a message instead of drawing; values that are missing are listed under the chart.

Waterfall walks an income statement from revenue to net income, one coloured walk per year, side by side. It needs a Statement income table with period columns; a balance sheet, cash flow or plain table reads *Waterfall needs an income statement table*, and a measure that is not a period reads *Waterfall needs period columns*. Which way a line steps depends on its original section (Income up, Expenses down), wherever you show it; moving a line only changes its position in the walk (*Expenses shown as decreases.*). Profit lines are drawn at their reported value, with an **Other** step before a subtotal the shown lines do not add up to. Discontinued operations are ordinary steps and `calculated_gross_profit` shows as "(calculated)". EBITDA is not part of the walk: while its row is among the rows the table shows, the chart reads *EBITDA isn't part of the walk — untick it*, so untick or filter that row out of the table. Rows with no value for a year are listed under the chart as *Missing: …*. To put gross and operating profit in the walk, move each into the Expenses section right after its costs (see Statement models in Tables). Display and Series from are not offered.

Surface draws a 3-D surface with the category along one axis, the ticked measures along the other and their values as the height — a volatility surface from a table with a row per strike and a column per expiry. When the source's rows carry `pair` and `date` fields it draws one surface for each pair and date, side by side and titled, on one colour scale, whose range covers only the cells the surface actually draws (a value that is not part of any two-by-two block of values is not drawn, so it does not stretch the colour bar); more than six reads "Surface draws at most 6 plots". With one measure ticked it draws that measure as a line across the category for each pair and date instead. It needs at least two rows per plot. Drag to rotate; missing values are gaps in the surface. Picking Surface on a chart with no category or measures chosen fills them in from the source widget's `chartDataType` hints (see [[charts|Charts]]) when it declares any: the first `time` or `category` column as the category, every `series` column as a measure. When the source is a pivot report, **Category** gives way to **Height**, **Space rows by** and **Space columns by**, each listing the report's values. Height is the value drawn, with the report's rows (strikes) along one axis and its split columns (expiries) along the other, and the ticks carry the members' own labels, at most ten to an axis, spread evenly with the first and last always shown (every point is still drawn and shows its own label on hover). At **Default**, rows and columns sit one step apart (strike rows that are numbers sit at their value); choose a value, such as a mean log-moneyness or a mean root-time, to space them by it instead. A row or column with no spacing value is refused with a message naming it, rather than drawn out of place. In a ragged chain an expiry one underlying lacks is dropped from that underlying's surface only, as is any row or column with no Height value; an underlying with no value in any ticked expiry is left out of the chart, and the chart is refused when no underlying remains. An underlying left with values in only one ticked expiry draws as a line across its strikes, in its own titled panel beside the other underlyings' surfaces; the line keeps its own colour and is not on the surfaces' colour scale. The chart draws one surface per outer row group of the report (one per underlying), up to six; choose which with the checklist on that category in the report's **Pivot** drawer. Narrow the strikes by selecting rows in the report, and press **Clear selection** to see them all again. To leave out an expiry, untick it under **Measures**, which lists the expiries of the chosen Height and opens with every one ticked. **All** (and **Clear**) draw every expiry the report offers, including any it gains later, such as a new listing in a chain whose expiries roll; ticking some and pressing **Apply** saves just those. The `pair`/`date` split still applies to tables that are not pivoted.

Until a category and at least one measure are chosen it reads *Choose chart fields: select a category and numeric measures.* When a chosen field disappears from the source it reads *Field … is unavailable. Repair chart fields.* When the source's current scope is successfully empty, for example after a filter leaves no rows, the chart clears its previous figure and reads *No selected series match the current filter.* Partial or sample source data keeps its coverage warnings under the chart.


Surface draws a 3-D surface with the category along one axis, the ticked measures along the other and their values as the height — a volatility surface from a table with a row per strike and a column per expiry. When the source's rows carry `pair` and `date` fields it draws one surface for each pair and date, side by side and titled, on one colour scale; more than six reads "Surface draws at most 6 plots". It needs at least two measures and two rows per plot. Drag to rotate; missing values are gaps in the surface.

## Changing or losing the source

**Choose source** — in the `⋯` menu of a linked card, and as a button in its body — opens the same dialog to point it at another table. There is no unlink: to stop following a source, remove the card.

While the source is updating, the card keeps showing its last completed result and reads *Showing completed data (stale).* A linked chart also reads *Updating chart — showing completed data (stale).* If the source is removed or stops being eligible, the card reads *Source unavailable* until you choose another.

**Duplicate** keeps the link. **Copy to ▸** another dashboard drops it, since a link can only name a card on its own dashboard.

A **BDOBB Workspace** save carries the link and the chart settings; a **Strict OpenBB Workspace** save writes the card without them. See [[import-and-export|Import and Export]]. In a viewer window the chart controls, **Choose source** and the two **Create linked** items are not offered.

## Linked groups in a pivot

A Page or category filter promoted from a pivot can be linked to a dashboard parameter group (see [[tables|Tables]]). Such a control carries a **Group** button that opens a *Linked group* panel: the group's name and value, whether a viewer-session choice is overriding it, why the link cannot apply when it cannot (*Grouping is disabled*, *Group is unavailable*, and so on), and the members the table has actually seen, a hundred at a time with **Previous group page** and **Next group page**. Escape or a click outside closes it. **Saved → Model** lists the same panel for every linked pivot group, up to 64.

---
## Linked SQL tables

On the linked SQL table, choose **⋯ → Parameters** or **Show parameters** in the title bar. Edit the **SQL** box there or choose **Expand editor**. The card body shows the applied result. For a chart or metric, edit the source SQL table. Ordinary linked tables have no SQL editor.

In a supported web browser or macOS desktop build, choose **Create linked SQL table** on a table. The editor opens in **Parameters** with the alias `source` and `SELECT * FROM source.presented`. **Linked SQL table** in the library starts without a source. Use **Expand editor** for the full screen.

1. Press **+ Add card** for each input. Choose the exact tab and card. Give each a different alias. Changing an alias requires updating the SQL too. Renaming a card leaves its alias intact.
2. Open **Schema** to check counts and insert quoted field names. The bare alias includes every authorized input column, even hidden ones. Use `.filtered` for matching details, `.selected` for checked matches, or `.presented` for the table as shaped by selection, grouping and projection. No checks means zero selected rows. Use business keys for joins. The system field `_row_id` belongs to one input.
3. Review the query and bindings, then choose **Enable locally**. Enabling an unchanged saved query can start it. Use **Check SQL** to inspect the proposed columns, **Preview** to inspect the values and **Apply** to publish. A new result clears the result table’s checks.
4. Use the result like any other table, including pivot, export and linked chart or metric creation. Refresh reads the current inputs locally. A stale result cannot be exported. If a source is missing, choose its replacement in Parameters, review and apply again. Open unavailable source tabs to load complete tables first. Managed or paged sources cannot be used.

For a local metric, return one numeric row and column, for example
`SELECT SUM(market_value) AS portfolio FROM lots`. Apply the query and
choose **Create linked metric** on the SQL table. The card shows the field
and value marked **SQL result**, without inferring units. Empty results
and nulls have no value.

Workspace sync and exports include SQL literals. Keep credentials and sensitive values out of SQL. Local approval and result rows stay out of the saved definition. Viewers cannot grant approval. Other native platforms, including iPadOS, do not yet run SQL.

### Describe query output

Use **Schema** beside a source to inspect its input fields. To inspect the output, leave a single read-only query in the **SQL** box. Do not type `DESCRIBE`. Review the query and sources, choose **Enable locally**, then **Check SQL**. Scroll down to **DESCRIBE result** for column names and DuckDB types in query order. For example, `SELECT COUNT(*) AS lots FROM holdings.selected` describes one column called `lots` with type `BIGINT`.

Use a table alias to qualify an ambiguous field and `AS` to give repeated names unique labels. After editing, enable and check again. A successful check verifies the output schema without calculating result rows. **Preview** runs the query to test actual values and shows up to 100 rows. **Apply** saves and publishes the full result on success. **Revert** discards the edits.

### Value selected lots

Bind `holdings`, `prices` and `companies` across tabs. Select the lots to value. This example assumes one currency, one close per symbol and date, and one company per symbol. The latest matching price is chosen before the join. Missing quotes leave null values.

```sql
WITH latest AS (
    SELECT symbol, trade_date, close
    FROM prices.filtered
    WHERE trade_date IS NOT NULL
    QUALIFY row_number() OVER (
        PARTITION BY symbol ORDER BY trade_date DESC
    ) = 1
)
SELECT h.lot_id, h.symbol, c.sector, h.quantity,
       p.trade_date, p.close, h.quantity * p.close AS market_value
FROM holdings.selected AS h
LEFT JOIN latest AS p ON p.symbol = h.symbol
LEFT JOIN companies AS c ON c.symbol = h.symbol
ORDER BY h.lot_id
```

### Compare a selection with the whole portfolio

For holdings that already contain `market_value`, use the integer flags `_selected` and `_filtered` to calculate conditional totals.

```sql
SELECT sum(market_value) AS portfolio,
       sum(market_value) FILTER (WHERE _selected = 1) AS chosen
FROM holdings
```

*Source: BDOBB v5.0.0 `src/components/LinkedSqlParameters.tsx`, `src/components/LinkedWidgetDialog.tsx`, `src/components/LinkedGroupInspector.tsx`, `src/components/WidgetCard.tsx`, `src/components/renderers/LinkedChartRenderer.tsx`, `src/lib/widgetData/sources.ts`, `src/lib/tableExecution/eligibility.ts` and `src/stores/dashboardStore.ts`.*
*See also: [[tables|Tables]] · [[charts|Charts]] · [[widget-cards|Widget Cards]]*

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
