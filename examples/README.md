<!-- Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only -->

# Monthly sector returns from daily prices

This example turns ten years of daily adjusted closes for 11 sector ETFs into a
heatmap with a page for each year from 2016 to 2025. Each cell compares two consecutive month ends. A move from
100 to 103 shows as +3%. Each row follows one ETF as a proxy for its sector.

1. Use the matching openbq-docker V5 checkout's
   `examples/sector-heatmap/download_prices.py` with your local dashboard API.
   See its README for the exact command. You can also supply your own CSV with
   one row per symbol and trading date, headed `symbol,date,adjusted_close`.
   Use ISO dates, unformatted numeric prices, and include the preceding December if available.
2. In a supported browser or on macOS, drop the CSV on the dashboard.
   From the table menu choose **Create linked SQL table**. Change the source
   alias to `prices`, replace the default SQL with [the query](sector-heatmap.sql),
   review the source and choose **Enable locally**. Click **Check SQL** without
   adding a `DESCRIBE` prefix. Under **DESCRIBE result**, look for 14 columns
   in order, **Year**, **Sector**, then **Jan** to **Dec**. Check that the
   months are numeric. Choose **Preview** to inspect sample values, then
   **Apply** to publish the full table. See the [editor screenshots](../docs/reference-manual/v5/README.md#describe-the-result-with-check-sql).
3. On the result table choose **Create linked chart**. In **Parameters** choose
   **Heatmap**, set **Category** to **Sector**, select **Jan** through **Dec**
   in order, set **Page** to **Year** and check **Percentage points**.
4. Click the plot and scroll up to move from 2025 to 2024. Use the slider,
   year list, arrow buttons or left/right keys to navigate. The scale stays
   fixed across years. Switching pages reuses the result of one query.

The query takes the last observed close in each month. A missing month leaves
both that return and the following month's return blank. A zero denominator
also leaves a blank. Check coverage first because a truncated month can still
have observations. The ETF labels assume the tickers in the downloader.
A sector with no observations for the chosen year has no row.

January 2016 is blank because the sample starts that month. To add a
later year, supply an updated CSV. The last month may be incomplete. To limit the computation to filtered tickers, use
`FROM prices.filtered`. Keep the preceding December in scope for January.
The linked query runs on the snapshot locally. It does not contact Yahoo.

## Example output

This browser test uses 27,699 synthetic rows. The missing February price
for Communication services leaves February and March blank. The flat
Technology series illustrates a genuine zero.

![Synthetic sector heatmap with monthly percentage returns](sector-heatmap.png)
