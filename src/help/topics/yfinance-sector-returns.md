# yfinance sector returns

Open **Apps → yfinance sector returns** on an updated V5 yfinance backend. Wait for **Daily prices**. On **Sector returns SQL**, open **Parameters**, choose **Edit SQL…**, review the query and choose **Enable locally**.

The compact layout fits the heatmap and all 12 months of the pivot in a 1280 × 720 window at 100% zoom. The price and SQL cards sit below them.

Click a heatmap cell and scroll up from 2025. The heatmap and **Monthly matrix (%)** should both display 2024. The **Report year** group links their Year pages in edit mode. You can also use the year list or arrow keys. A pivot value of `2.5` means `2.50%` on the chart.

![Synchronized heatmap and Monthly matrix pivot for 2025, using synthetic prices](./shots/sector-pivot.png)

## If the dashboard is empty

Use a supported secure browser or an enabled macOS build. If the example is missing, check that your V5 API includes the **Sector ETF daily prices** widget. If prices fail to load, refresh **Daily prices** and wait for the full snapshot. Imported SQL needs local review before it can run.

See **Linked SQL and DESCRIBE** for query checks and **Charts** for page controls.
