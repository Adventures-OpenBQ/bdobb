# BDOBB v5.0.0 — Workspaces and Statement

v5 builds on the [v4 core tools](../v4/README.md) and the [v3 reference desktop](../v3/README.md). It adds workspaces, which put several dashboards on screen together with saved layouts, a per-workspace minimum resolution and a choice of which one opens at launch, and the **Statement** view, which lays financial rows out as line items and relabels a statement's fiscal periods from each company's fiscal year end. It pairs with openbq-docker `v5.0.0`. In-app **Help ▸ Quick Help** and **Help ▸ Reference Manual** cover every control in detail.

## Workspaces

A workspace shows several existing dashboards at once, one per tile. A tile holds the dashboard itself, not a copy: each keeps its own tabs, cards and parameter controls, and an edit made in a workspace is there wherever that dashboard opens.

The **+** beside the rail's **Workspaces** heading, **New workspace…** on the rail's section menu, **File ▸ New Workspace…** in the desktop app and `⌥N` open the **Workspaces** dialog. Name the workspace, choose **Full Screen**, **Laptop** or a saved layout, then click a tile and a dashboard to fill it (or drag a dashboard onto a tile). **Save** keeps the dialog open; **Open** saves and switches to it; **Cancel** or Escape leaves nothing behind. Select a workspace in the rail to open it and click it again to return to a single dashboard. Its row menu offers **Edit…**, **Arrange…**, **Rename**, **Layout**, **Open at launch**, **Duplicate** and **Delete**; deleting a workspace never deletes its dashboards.

**Arrange…** puts a lettered face on each tile: drag to move, drag a corner to resize on a 12 × 12 grid, drop one tile on another to swap them, and **Add tile** fills the largest free space. **Done** saves; **Cancel** or Escape restores the arrangement. **Save layout as…** stores the geometry, not the dashboards, for reuse in any workspace.

![Two dashboards in a Laptop workspace](images/workspaces-light.png)

[Dark-theme workspace](images/workspaces-dark.png).

## Screens, launch and the rail

A workspace's **Minimum resolution** is the smallest screen it is laid out for: **Any size**, one of your screens, a common size or **Custom…**. On a smaller screen it is laid out at that minimum and zoomed as a whole to fit, never above 100%. Tick **Open at launch** on several workspaces and BDOBB opens, at start-up, the ticked workspace with the largest minimum that fits the screen; if none fits, it opens a single dashboard as before.

In a workspace the rail can be pinned open with its lock or **Window ▸ Keep Sidebar Open**; each workspace remembers its own pin. **Settings ▸ Layout ▸ Option-number shortcuts** points `⌥1`–`⌥9` at **Dashboards** or **Workspaces**, and the rail's badges follow.

Workspaces and saved layouts are local files, one each. Dashboard exports do not include them, and **User Settings** on a server, which syncs display settings and, where the server offers it, dashboards, does not sync workspaces, layouts or dropped files.

## Linked SQL tables

A linked SQL table runs a read-only DuckDB query over complete, authorized table snapshots on the same dashboard. The table body shows the last applied result. Ordinary linked tables, charts and metrics have no SQL editor of their own. For a chart or metric based on a query, open its source SQL table.

- **New query** — On a table, choose **⋯ → Create linked SQL table**. It starts with `SELECT * FROM source.presented`. The library’s **Linked SQL table** starts without a binding.
- **Existing query** — Choose **⋯ → Parameters** or the **Show parameters** chevron on the SQL table. The **Linked SQL** summary shows the review status, the source aliases and the first three lines of the saved query. **Edit SQL…** opens the dialog with the sources, the editor and the results. **Close** or Esc discards the draft. Only editors can open the SQL controls.
- **Inputs** — Open the source tabs to load complete tables. Use **+ Add card** to choose additional inputs. Give each a unique alias. Select a source under **Sources** to see its counts and fields and to insert quoted field names. If you rename an alias, also change references in your query.

### Describe the result with Check SQL

1. Enter a single read-only query. Leave off the `DESCRIBE` prefix. The editor checks supported syntax and aliases as you edit. It suggests aliases, views and the fields of sources you have opened. Press Ctrl+Space for suggestions on every platform. Ctrl+Enter previews and Shift+Ctrl+Enter checks; on a Mac use ⌘ instead of Ctrl.
2. Review the SQL and source bindings, including hidden input fields. Choose **Enable locally** if required. Editing the query or bindings requires approval again. Enabling an unchanged saved query can start it.
3. Click **Check SQL**. The local worker loads authorized snapshots and asks DuckDB to describe the query. Read **DESCRIBE result** below the SQL box. Each row is one output column in query order, with its name and DuckDB type. This step does not compute result rows or replace the applied table.
4. Compare the output with what your downstream cards need. A source's fields under **Sources** describe that source, while **Check SQL** describes your query, including aliases and calculations. If a name is ambiguous, qualify it with the table alias. Use `AS` for duplicate names. Correct a field or add a supported `CAST`, then enable and check again.

For example, select lots in the holdings table. Bind the three source cards as `holdings`, `companies` and `prices`. This example assumes one company per symbol and one quote per symbol on the chosen date.

```sql
SELECT h.lot_id, h.symbol, c.sector, h.quantity,
       p.close, h.quantity * p.close AS market_value
FROM holdings.selected AS h
LEFT JOIN companies AS c ON c.symbol = h.symbol
LEFT JOIN prices.filtered AS p ON p.symbol = h.symbol
  AND p.trade_date = '2026-12-15'
ORDER BY h.lot_id
```

With the example data, the check reports six columns. The first three are text (`VARCHAR`). The last three, including the calculated `market_value`, are numeric (`DOUBLE`).

![Linked SQL dialog with three sources, the query and a DESCRIBE result of six output columns](images/linked-sql-describe.png)

### Preview, apply or discard

**Preview** runs the query and shows up to 100 rows in place of the description. Check the values and join cardinality. A valid schema alone cannot catch a bad value in a cast, unexpected duplicate matches or a runtime limit. **Apply** runs the full query and saves the definition on success. **Revert** restores the last applied definition or the initial draft. **Revoke access** clears affected results.

![Linked SQL dialog previewing selected lots with market values of 20 and 30](images/linked-sql-editor.png)

### Choose the input rows

| SQL reference | Rows available |
|---|---|
| `holdings` | All acquired details, including hidden fields. Use `_selected` and `_filtered` to compare sets. |
| `holdings.filtered` | Details passing the table filters. |
| `holdings.selected` | Checked details that pass the filters. No checks gives zero rows. |
| `holdings.presented` | The shaped table, including its grouping and projection. |

Use a business key such as `symbol` for joins. Changes to source filters and selections refresh the applied result. To display one number, return one numeric cell and choose **Create linked metric**. For a chart, follow the [multi-year heatmap walkthrough](../../../examples/README.md).

Supported secure browsers and enabled macOS desktop builds run SQL locally. Native iPad SQL is disabled. Queries have a 32 MiB input limit, a 16 MiB and 100,000-row output limit and a 10-second deadline. The editor cannot fetch missing pages. Workspace sync and exports can include SQL literals. Keep secrets out of queries. Recipients must review and enable imported SQL locally.

## Statement view

**Statement** presents financial rows as line items in sections, one column per fiscal period. Choose it in a table card's **View** control when the rows contain recognized fields such as revenue, total assets or net cash from operating activities. Click a section heading to fold or reopen it; folds save with the card. **Table** shows the ordinary rows again, and Statement does not replace the Pivot model. Filters, search and the selected table scope decide which rows the Statement reads. Missing cells stay blank, zero stays zero and nothing is totalled that the data does not supply.

A backend statement widget, one whose **Period** offers FY and FQ, is relabelled from the reporting company's fiscal year end, asked of the card's backend per symbol: a January filer's quarter ending July 2026 reads `FY2027-Q2`, a December filer's quarter ending June 2026 `FY2026-Q2`. Table, charts and exports read the relabelled rows. A server table bound to such a widget is relabelled on the server, and a local CSV or XLS table from its rows' `fiscal_period` and `symbol` using the backend chosen under **FY ends from**. When a year end is unknown the rows stay as sent and the card says *Fiscal labels as reported*. Several companies in one table keep a column set each, prefixed with the symbol.

v4 Statement templates also show in this view with their own labels, order and formats; a calculation error shows and exports as `#ERROR`.

![Statement view](images/statement-view-light.png)

[Dark-theme Statement](images/statement-view-dark.png).

## Save, reopen and exchange

CSV, JSON and XLSX exports from a Statement contain every line item, folded sections included. A **BDOBB Workspace** save (**Save…** on a dashboard row) writes the v5 profile when a card uses Statement or has folds, nesting the v3 or v4 profile the rest of the dashboard needs, and its notice reads *Exported … with BDOBB v5 state.* A **Strict OpenBB Workspace** save omits the presentation. Import validates the profile before writing anything, gives cards fresh identities and remaps links; unknown versions and malformed or duplicate overlays are refused. Workspace arrangements, dropped-file bytes and credentials never travel in a dashboard file.

## Examples

openbq-docker v5 adds three keyless dashboards to the earlier examples. **V5 Statement Example** shows synthetic quarterly and trailing twelve-month cash flow. **Example Dashboard - Version 5.0.0 - Treasury Auctions** shows a calendar of U.S. Treasury auctions using the API’s Treasury widgets.

Run the [synthetic financial demo](https://github.com/Adventures-OpenBQ/bdobb/blob/6317a8df2c17e5361bf924afdb2fcdbcdbdbb677/docs/examples/v5-financial-demo/README.md) from a local static backend. In v5, click a section heading to fold or reopen it. In builds with **Presentation**, try **Collapse all**, **Expand all** and **Horizontal lines → Every row**.

### yfinance sector returns

The compact layout fits the heatmap and all 12 months of the pivot in a 1280 × 720 window at 100% zoom. The price and SQL cards sit below them.

1. Connect to an updated openbq-docker V5 API with yfinance. In the left rail, open **Apps → yfinance sector returns**. The **Daily prices** card requests daily adjusted closes for 11 sector ETFs from 2016 through 2025.
2. Scroll down to **Sector returns SQL**. Open **Parameters** if needed and choose **Edit SQL…**. Check the `prices` source and the query, then choose **Enable locally**. **Check SQL** shows 14 columns under **DESCRIBE result**. Expect **Year**, **Sector** and **Jan** through **Dec**. Leave the saved query as it is and choose **Close**.
3. Return to the heatmap. Click a colored cell and scroll up once. The chart and **Monthly matrix (%)** should both change from 2025 to 2024. Try the year list, slider or left and right arrow keys. Choose 2025 to return.

Both cards read the same SQL result. The **Report year** group shares one **Year** in edit mode. To change it from the pivot, open **Group → Edit shared value** and confirm a single available year. A viewer’s page choice stays local. If the cards disagree, check that both belong to **Report year** and that the group contains one year.

The pivot groups by **Sector** and uses **Max** for each monthly measure. Each year and sector has one SQL row, so Max preserves that return. Grand totals and group subtotals are off. The chart uses **Sector** as Category, **Jan** through **Dec** as Measures, **Year** as Page and **Percentage points**. A pivot value of `2.5` appears as `2.50%` on the heatmap.

The SQL compares consecutive month-end adjusted closes. January 2016 has no December 2015 baseline. A missing price can leave two returns blank. A zero is a measured flat return. A sector with no data for a year has no row. The screenshot uses synthetic prices so the gaps and zeroes are reproducible.

![Synchronized heatmap and Monthly matrix pivot for 2025, using synthetic prices](../../../examples/sector-heatmap.png)

See the [complete example and CSV instructions](../../../examples/README.md).

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
