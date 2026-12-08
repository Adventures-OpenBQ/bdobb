# Charts

Charts are drawn with Plotly. There are two ways to get one.

A widget whose declared type is `chart` is always a chart. Any other card whose
rows turn out to carry a time column — or another axis column with numeric
columns beside it — also gains a **Chart** entry in its view dropdown, beside
**Table** and **Raw** — decided by the data that actually arrived, so it can
appear only after the first load.

A table widget can also say how its rows chart. When any column declares a
`chartDataType`, the x-axis is the first `time` column (or, failing that, the
first `category` column) and only `series` columns are plotted; `excluded`
columns never are. The widget's `chartView.chartType` picks `line`, `area`,
`column`, `bar` or `scatter` (anything else draws as a line), and
`chartView.enabled: true` opens a newly added card on its chart.

![A price chart drawn from a table payload](./shots/charts.png)

## What a chart widget can return

Either of two shapes.

**A ready-made Plotly figure** — an object with both a `data` array and a
`layout` object, which is what OpenBB's own charting produces. It is drawn
exactly as it arrives, in whatever colours it already carries; the app does not
re-theme a provider's own figure.

**An array of rows.** The app looks for a column whose values are
date-shaped — `YYYY-MM-DD`, optionally with a time after it — by sampling the
first five rows. Column names are irrelevant; only the values decide. That
column becomes the x-axis. Then:

- if `open`, `high`, `low` and `close` are all present and numeric, you get a
  **candlestick** — and if there is a numeric `volume` column too, it is drawn
  as bars on its own axis in the bottom fifth of the plot;
- otherwise you get **one line per numeric column**, each named after its
  column, with a legend.

With no date-shaped column, the x-axis is the one non-numeric column if there
is exactly one — quarters, sectors, tickers — and otherwise the first column.
As long as at least one numeric column is left to go up it, you get **one bar
series per numeric column**.

"Numeric" means every non-null value in those first five rows is a number.
Occasional gaps are fine; a mostly-text column with one stray number does not
qualify. A bare year like `2026` is not date-shaped and will not become an
x-axis.

If none of that applies, the card says *Nothing chartable in this payload.*

The bundled Plotly draws scatter, candlestick, bar and heatmap traces. A ready-made
figure asking for anything else says so and names the trace type it wanted.

## Highcharts, Vega-Lite and advanced charting

The native app opens `chart-vegalite` cards with the Vega add-in (`bdobb-vega`, from charting-plugins), which you install like any other add-in. Download it from the [charting-plugins releases page](https://github.com/Adventures-OpenBQ/charting-plugins/releases), which also has the Maps add-in. It renders inline Vega-Lite and Vega specifications, including layers, facets and transforms. Chart data travels with the card, and the add-in works offline. Until it is installed, the card asks for it. In the web edition, simple Vega-Lite charts use the Plotly conversion.

Highcharts cards use the Plotly conversion for line, area, bar, column and scatter charts. Unsupported Highcharts specifications open in the Raw view.

An `advanced_charting` widget (the reference backend titles it **TradingView
Chart**) is drawn with KLineChart rather than Plotly: daily candles when OHLC
data is supplied, or a close-price line when the feed supplies only closes. The
chart uses the widget's default symbol, with optional volume bars underneath,
and the light/dark theme. It carries no credit line, and the app ships no TradingView library.
The mouse wheel scrolls the card rather than zooming the chart.

## Zoom, pan and reset

There is no chart toolbar — the mode bar is off. For two-dimensional charts:

- **Zoom** by dragging a rectangle over the plot.
- **Pan** by shift-dragging.
- The **scroll wheel does not zoom**, so scrolling over a chart scrolls the
  card rather than the chart.
- **Double-click anywhere on the plot** resets zoom and pan.

The double-click window is a generous 600 milliseconds, measured from the first
press, because the whole gesture has to finish inside it. Miss it and nothing
happens at all — you never get half a reset.

Refreshing an ordinary chart's data reconciles the existing plot in place, so **a refresh
keeps your zoom and pan**. Resizing the card redraws only when the box really
changed size.

Charts the app draws itself follow the light/dark theme. A ready-made figure
from a provider keeps the colours the provider chose.

Candlestick charts deliberately have Plotly's range slider turned off: it would
eat about 15% of the card and pin the y-axis, which would make the y-range
unzoomable and therefore unresettable.

## Linked surfaces

Open a table card’s **⋯** menu and choose **Create linked surface**. The new
card shares that table’s rows. Its **Source table**, **Category** and
**Measures** controls stay in the card body.

For the keyless CFTC FX widget, Strike is the category and the declared tenors
are the measures. Open **Apps ▸ FX linked surface** for a ready-made example.
Missing observations remain gaps, including a tenor with no observations.
One selected measure is shown as a line. Drag a 3D surface to rotate it.

![A linked CFTC FX volatility surface with observed values and gaps](./shots/linked-surface.png)

Sorting and filtering the source table changes the chart’s complete scope.
The source remains live in Raw view, when minimized, and on another tab.
**Refresh** on the linked card refreshes its source. Loading, errors and an
empty source scope are shown explicitly.

If a source or selected field disappears, choose another source or remove the
unavailable measure. **Reset chart fields** selects available category/series
fields again. The chart supports up to six pair/date plots, with at least two
rows per plot; reduce the source scope if it exceeds that limit.

Choose **BDOBB Workspace** when saving the dashboard to preserve the linked
source and field choices. Dashboard copies and compatible imports keep their
charts attached to their own source cards.

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v3.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
