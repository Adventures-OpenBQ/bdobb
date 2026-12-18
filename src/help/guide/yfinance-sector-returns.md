---
type: Note
tags: [bdobb, yfinance, pivot, heatmap, sql]
---

# yfinance sector returns

The compact layout fits the heatmap and all 12 months of the pivot in a 1280 × 720 window at 100% zoom. The price and SQL cards sit below them.

1. Connect to an updated openbq-docker V5 API with yfinance. In the left rail, open **Apps → yfinance sector returns**. The **Daily prices** card requests daily adjusted closes for 11 sector ETFs from 2016 through 2025.
2. Scroll down to **Sector returns SQL**. Open **Parameters** if needed and choose **Edit SQL…**. Check the `prices` source and the query, then choose **Enable locally**. **Check SQL** shows 14 columns under **DESCRIBE result**. Expect **Year**, **Sector** and **Jan** through **Dec**. Leave the saved query as it is and choose **Close**.
3. Return to the heatmap. Click a colored cell and scroll up once. The chart and **Monthly matrix (%)** should both change from 2025 to 2024. Try the year list, slider or left and right arrow keys. Choose 2025 to return.

![Synchronized heatmap and Monthly matrix pivot for 2025, using synthetic prices](../attachments/sector-pivot.png)

## How the views stay together

Both cards read the same SQL result. The **Report year** group shares one **Year** in edit mode. To change it from the pivot, open **Group → Edit shared value** and confirm a single available year. A viewer’s page choice stays local. If the cards disagree, check that both belong to **Report year** and that the group contains one year.

The pivot groups by **Sector** and uses **Max** for each monthly measure. Each year and sector has one SQL row, so Max preserves that return. Grand totals and group subtotals are off. The chart uses **Sector** as Category, **Jan** through **Dec** as Measures, **Year** as Page and **Percentage points**. A pivot value of `2.5` appears as `2.50%` on the heatmap.

The SQL compares consecutive month-end adjusted closes. January 2016 has no December 2015 baseline. A missing price can leave two returns blank. A zero is a measured flat return. A sector with no data for a year has no row. The screenshot uses synthetic prices so the gaps and zeroes are reproducible.

## If the dashboard is empty

Use a supported secure browser or an enabled macOS build. If the example is missing, check that your V5 API includes the **Sector ETF daily prices** widget. If prices fail to load, refresh **Daily prices** and wait for the full snapshot. Imported SQL needs local review before it can run.

See [[linked-sql|Linked SQL and DESCRIBE]], [[charts|Charts]] and [[tables|Tables]].

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
