# BDOBB User Guide — v5 Development Candidate

V5 adds workspaces and a financial Statement view to the inherited v4 core improvements, including reusable version-pinned Statement templates.

1. Connect an OpenBB-compatible backend, validate it and open a reference App.
2. Use tables, analytical Pivot, date expressions, trading calendars, provider keys and docked Parameters as described in the v4 manual.
3. Create a workspace from the left rail, choose Full Screen or Laptop and assign dashboards. Each panel has its own tabs and controls.
4. Use Arrange to adjust panels; Done saves, Cancel discards the draft. Save layout as… stores reusable geometry without dashboard contents.
5. Choose Statement on a supported financial table to show sections and supplied fiscal periods. Fold sections, inspect the ordinary Table and export completed line-item rows.
6. Save locally or export BDOBB-compatible apps.json for the appropriate v3/v4/v5 profile. Workspace arrangements, dropped-file bytes and credentials require their separate storage/transfer paths.

## View or change a linked query

On a table, choose **⋯ → Create linked SQL table**. To reopen an existing query, go to the **linked SQL table** that feeds the chart or metric. Choose **⋯ → Parameters** or the **Show parameters** chevron. The card body shows the result. The **Linked SQL** summary shows the review status and the start of the query. Choose **Edit SQL…** to open the full query, its sources and results in a dialog.

1. Select an input under **Sources** to see its fields. Add another table with **+ Add card** and assign each source a unique alias.
2. Edit the read-only query. Ctrl+Space suggests aliases, views and fields on every platform. Ctrl+Enter previews and Shift+Ctrl+Enter checks; on a Mac use ⌘ instead of Ctrl. Review all inputs, including hidden columns, and choose **Enable locally** after edits.
3. Choose **Check SQL**. Read the **DESCRIBE result** below the SQL box to confirm each output name and DuckDB type. Leave the query as a `SELECT`. The editor adds `DESCRIBE` internally.
4. Use **Preview** to inspect up to 100 rows. **Apply** saves the query and publishes its full result on success. **Revert** discards the draft.

See [DESCRIBE examples and editor screenshots](reference-manual/v5/README.md#describe-the-result-with-check-sql) and the [multi-year heatmap walkthrough](../examples/README.md).

Open **Apps → yfinance sector returns** on an updated V5 yfinance backend. Wait for **Daily prices**. On **Sector returns SQL**, open **Parameters**, choose **Edit SQL…**, review the query and choose **Enable locally**.

The compact layout fits the heatmap and all 12 months of the pivot in a 1280 × 720 window at 100% zoom. The price and SQL cards sit below them.

Click a heatmap cell and scroll up from 2025. The heatmap and **Monthly matrix (%)** should both display 2024. The **Report year** group links their Year pages in edit mode. You can also use the year list or arrow keys. A pivot value of `2.5` means `2.50%` on the chart.

See the [v5 reference manual](reference-manual/v5/README.md), [v4 reference manual](reference-manual/v4/README.md) and [v3 onboarding](reference-manual/v3/README.md). In-app Quick Help and Reference Manual include Workspace and Statement walkthroughs.

Optional User Settings storage on a server (Settings ▸ General ▸ User Settings) syncs display settings with a Workspace connection or a backend serving the Workspace settings API. It does not synchronize dashboards or workspace arrangements.

This is an isolated development candidate. Final v4 reconciliation and cumulative v5 qualification are pending; nothing has been published or tagged.

Copyright 2026 SecretoftheUniverse.com LLC. Licensed under Apache-2.0.

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
