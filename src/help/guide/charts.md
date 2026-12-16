---
type: Note
tags: [bdobb, help, widgets, charts, plotly]
---

# Charts

BDOBB draws its charts as Plotly figures inside a card, which is what every `chart` widget in the OpenBB world produces and what any table with a time column can be turned into. The one exception is the advanced charting card, described below.

There are two ways to get a Plotly chart. A widget whose declared type is `chart` is drawn as a chart, with no detection involved — though **Raw** is still offered in its view dropdown, and choosing it wins. Any *other* card whose rows turn out to carry a time column also gains a **Chart** entry in the header's view dropdown, beside the card's own kind, **Raw** and, on a table, **Transposed** — decided by the data that actually arrived, so it can appear only after the first load.

A table widget can also say how its rows chart. When any of its columns declares a `chartDataType`, the chart takes its x-axis from the first `time` column (or, failing that, the first `category` column) and plots only the `series` columns; `excluded` columns are never plotted, and the **Chart** entry is offered only when there is an axis and at least one series. The widget's `chartView.chartType` picks the drawing — `line`, `area`, `column` (vertical bars), `bar` (horizontal bars) or `scatter`; any other type draws as a line — and `chartView.enabled: true` opens a newly added card on its chart. A card that already saved a view keeps it. A Plotly figure from the backend is still drawn exactly as it arrives.

![A price chart drawn from a table payload](../attachments/charts.png)

## What a chart widget can return

Either of two shapes.

**A ready-made Plotly figure** — an object with both a `data` array and a `layout` object, which is what OpenBB's own charting produces. It is drawn exactly as it arrives, in whatever colours it already carries; the app does not re-theme a provider's own figure.

**An array of rows.** The app looks for a column whose values are date-shaped — `YYYY-MM-DD`, optionally with a time after it — by sampling the first five rows. Column names are irrelevant; only the values decide. That column becomes the x-axis. Then:

- if `open`, `high`, `low` and `close` are all present and numeric, you get a **candlestick** — and if there is a numeric `volume` column too, it is drawn as bars on its own axis in the bottom fifth of the plot;
- otherwise you get **one line per numeric column**, each named after its column, with a legend.

With no date-shaped column, the x-axis is the one non-numeric column if there is exactly one — quarters, sectors, tickers — and otherwise the first column. As long as at least one numeric column is left to go up it, you get **one bar series per numeric column**.

"Numeric" means every non-null value in those first five rows is a number. A mostly-text column with one stray number does not qualify, and a bare year like `2026` is not date-shaped and will not become an x-axis. If none of that applies, the card says *Nothing chartable in this payload.*

The bundled Plotly draws scatter, candlestick, bar, heatmap, pie, waterfall and surface traces. A ready-made figure asking for anything else says so and names the trace type it wanted.

The native app opens `chart-vegalite` cards with the Vega add-in (`bdobb-vega`, from charting-plugins), which you install like any other add-in. It renders inline Vega-Lite and Vega specifications, including layers, facets and transforms. Chart data travels with the card, and the add-in works offline. Until it is installed, the card asks for it. In the web edition, simple Vega-Lite charts use the Plotly conversion.

Highcharts cards use the Plotly conversion for line, area, bar, column and scatter charts. Unsupported Highcharts specifications open in the Raw view.

The `advanced_charting` widget, which the reference backend titles **TradingView Chart**, is drawn with the KLineChart library the app bundles rather than Plotly, in both editions and with no add-in: daily candles for the widget's default symbol over the last year when OHLC data is supplied, or a close-price line when only closes are supplied, with optional volume bars in the bottom fifth, in the colours the widget declares. It refreshes on the widget's own update interval and follows the light/dark theme. The mouse wheel over it scrolls the card rather than zooming the chart; drag to pan. The card shows no credit line: KLineChart's licence asks for none on the chart, and its notice is in `THIRD_PARTY_NOTICES.md`. BDOBB ships no TradingView library, so drawing tools, indicators, symbol search and resolution — the features of TradingView's charting library — are not supported.

A **linked chart**, created from a table's card menu or the Widget Library's source dialog, draws that table's output rather than a widget payload. Its controls pick **Chart type** (Columns, Bars or Lines), a **Category**, the **Measures** to plot and, for columns and bars, **Display** as Grouped or Stacked. See [[tables|Tables]] for what output it receives.

## Zoom, pan and reset

There is no chart toolbar — the mode bar is off.

- **Zoom** by dragging a rectangle over the plot.
- **Pan** by shift-dragging — Plotly's own default.
- The **scroll wheel does not zoom**, so scrolling over a chart scrolls the card rather than the chart.
- **Double-click anywhere on the plot** resets zoom and pan. The double-click window is a generous 600 milliseconds, measured from the first press; miss it and nothing happens at all — you never get half a reset.

Refreshing a chart's data reconciles the existing plot in place, so **a refresh keeps your zoom and pan** — an auto-refresh, a card **Refresh** and `⌘R` all leave the view where you put it, and so does flipping the theme. What *does* reset the view is changing the question: apply a different symbol, or any other parameter, and the chart opens at its full extent, because a view framed around one series' range is rarely the right frame for another's. A backend that supplies its own view-preserving key in a ready-made figure keeps it.

Resizing the card redraws only when the box really changed size.

Charts the app draws itself follow the light/dark theme. A ready-made figure from a provider keeps the colours the provider chose. Candlestick charts deliberately have Plotly's range slider turned off: it would eat about 15% of the plot area and pin the y-axis, which would make the y-range unzoomable and therefore unresettable.

## Page through a linked chart

Choose **Page** in the chart parameters to display one member of a source field at a time. With one row per sector per year, use **Sector** as Category, **Jan** through **Dec** as Measures and **Year** as Page. The chart opens on the last member in sorted order. The field is saved with the chart. Local navigation lasts for the current chart session.

Choose a member from the list, drag the slider or use Previous and Next. Click the plot to enable the wheel and left/right arrow keys. Swipe horizontally on touch screens. The chart uses the rows already supplied by its source. Heatmaps keep the same colour scale across pages. Choose **No pages** to show all rows again.

To coordinate cards, use the group button beside Page and join a dashboard group with the same source field ID. A promoted pivot Page can share that group. Publish one value from the pivot group panel. Selecting a chart page in the editor updates the shared value, which may refresh other linked cards. A viewer’s selection stays local. A chart needs one matching member, so choose a single value if the group contains a set. Unlink before switching fields to discard the old link.

## Linked heatmaps

For a worked example that links a pivot and heatmap by Year, see [[yfinance-sector-returns|yfinance sector returns]].

Choose **Create linked chart** from a table’s card menu. In **Parameters**, set **Chart type** to **Heatmap**. Select a **Category** for the row labels and choose the numeric **Measures** to show across the columns. On a pivoted table, choose **Value** and the split columns to include. All cells share a scale centered on zero. Red marks negative values and teal marks positive values. Zero has a neutral color and a label. Missing cells are blank.

For monthly returns, use one row per year and twelve columns in January through December order. Choose the year as the category and the months as measures. The heatmap follows the table’s order. Check **Percentage points** when the source already expresses a 1.25% return as `1.25`. Hover over a cell to read its row, column and value.

## Linked SQL metrics

On an applied SQL table, **Create linked metric** displays one numeric cell labeled **SQL result**. Return a single field and row in the query. This local value carries no provider verification.

---
*Source: BDOBB v3.3.0 in-app manual, "Charts"; `BDOBB` `widgetsJson`, `src/lib/plotly.ts`, `src/lib/highcharts.ts`, `src/lib/vegaLite.ts` and `src/components/renderers/ChartRenderer.tsx` at `v3.3.0`; `BDOBB` `src/lib/chartShapes.ts` at `v3.0.6`.*
*See also: [[tables|Tables]] · [[widget-cards|Widget Cards]]*

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v8.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
