# V5 Statement Example

Open **Apps → V5 Statement Example → Cash flow** on openbq-docker v5 or later. This synthetic example needs no provider key. The separate **Example Dashboard - Version 5.0.0 - Treasury Auctions** shows U.S. Treasury auctions in Calendar view using the API's keyless Treasury widgets.

## Run the cash-flow demo locally

From this directory, run `python3 -m http.server 17905 --bind 127.0.0.1`. Add and validate an OpenBB-compatible connection to `http://127.0.0.1:17905`, then open the example from **Apps**. If the port is busy, choose another loopback port and use it in both places.

| Line item | FY2026-Q3 | FY2026-TTM |
| --- | ---: | ---: |
| Net Cash from Operating Activities | 12 | 33 |
| Capital Expenditure | -5 | -18 |

## Try the Statement preset

1. Open **Presentation** on the cash-flow card. The **Statement** preset indents details, emphasizes existing totals and draws lines at sections and totals. Choose **Horizontal lines → Every row** to separate individual rows.
2. Fold **Investing**. Export JSON from the card menu. The exported **Capital Expenditure** row still includes `-18` under `FY2026-TTM`.
3. Try **Collapse all** and **Expand all** in **Presentation**. Turn off **Collapsible sections** to show all rows without clearing saved folds. Choose the **Statement** preset again to reset the styling.
4. Return to **Table** to inspect the two original rows. On a grouped Pivot, **Pivot → Presentation → Preset → Statement** applies the same styling to your existing groups and measures. The two views save their settings separately.

The manifest keeps the v5 Statement view and folds in `extensions.bdobb`. Builds with **Presentation** read the preset from `extensions.bdobbPresentation`. Earlier v5 builds still open the statement and support individual folds. Use **BDOBB Workspace** to save presentation settings.

To exercise Workspaces, create a second dashboard with a Markdown note, make a Laptop workspace, assign both dashboards and switch their tabs independently. Save an arrangement, restart, reopen the workspace and verify its slots and saved tabs. Workspaces/layouts are local documents; this apps.json does not export their arrangement.
