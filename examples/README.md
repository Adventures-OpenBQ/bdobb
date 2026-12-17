<!-- Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only -->

# Monthly sector returns from daily prices

This example turns ten years of daily adjusted closes for 11 sector ETFs into a
synchronized pivot and heatmap with one page per year from 2016 to 2025. Each cell compares two consecutive month ends. A move from
100 to 103 shows as +3%. Each row follows one ETF as a proxy for its sector.

## Open the ready-made dashboard

The compact layout fits the heatmap and all 12 months of the pivot in a 1280 × 720 window at 100% zoom. The price and SQL cards sit below them.

1. Connect to an updated openbq-docker V5 API with yfinance. In the left rail, open **Apps → yfinance sector returns**. The **Daily prices** card requests daily adjusted closes for 11 sector ETFs from 2016 through 2025.
2. Scroll down to **Sector returns SQL**. Open **Parameters** if needed. Check the `prices` source and the query, then choose **Enable locally**. **Check SQL** shows 14 columns under **DESCRIBE result**. Expect **Year**, **Sector** and **Jan** through **Dec**. Leave the saved query as it is.
3. Return to the heatmap. Click a colored cell and scroll up once. The chart and **Monthly matrix (%)** should both change from 2025 to 2024. Try the year list, slider or left and right arrow keys. Choose 2025 to return.

Both cards read the same SQL result. The **Report year** group shares one **Year** in edit mode. To change it from the pivot, open **Group → Edit shared value** and confirm a single available year. A viewer’s page choice stays local. If the cards disagree, check that both belong to **Report year** and that the group contains one year.

The [dashboard file](../docs/examples/v5.0.0-yfinance-sector-returns.apps.json) carries the layout, bindings and query. Prices come from the matching V5 API’s `openbq_sector_prices` widget. No prices, credentials or execution approvals are stored in the file. If the app is absent, update the backend and check that yfinance is installed.

## Build the same views from CSV

1. Use the matching openbq-docker V5 checkout's
   `examples/sector-heatmap/download_prices.py` with your local dashboard API.
   See its README for the exact command. You can also supply your own CSV with
   one row per symbol and trading date, headed `symbol,date,adjusted_close`.
   Use ISO dates, unformatted numeric prices, and include the preceding December if available.
2. In a supported browser or on macOS, drop the CSV on the dashboard.
   From the table menu choose **Create linked SQL table**. On the new card open
   **Parameters** and choose **Edit SQL…**. Change the source alias to `prices`, replace the default SQL with [the query](sector-heatmap.sql),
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

5. From the same SQL result choose **Create linked table**. Name it **Monthly matrix (%)**. In **Pivot**, put **Sector** on Rows and **Jan** through **Dec** in Values, in order. Set each aggregation to **Max** and label each measure with its month. Disable subtotals and grand totals.
6. In **Pages**, choose **Year**, select 2025, save the page and promote it to the card header. Create a group named **Report year** from the promoted Year control. Join that group from the heatmap’s Year control. Confirm the shared value, then try the wheel again.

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

![Synchronized heatmap and Monthly matrix pivot for 2025, using synthetic prices](sector-heatmap.png)
