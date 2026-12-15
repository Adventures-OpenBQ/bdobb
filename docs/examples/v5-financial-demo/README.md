# V5 Statement Example

Open **Apps → V5 Statement Example → Cash flow** on openbq-docker v5 or later. This synthetic example needs no provider key. The separate **Example Dashboard - Version 5.0.0 - Treasury Auctions** shows U.S. Treasury auctions in Calendar view using the API's keyless Treasury widgets.

## Run the cash-flow demo locally

From this directory, run `python3 -m http.server 17905 --bind 127.0.0.1`. Add and validate an OpenBB-compatible connection to `http://127.0.0.1:17905`, then open the example from **Apps**. If the port is busy, choose another loopback port and use it in both places.

The two source records supply the Q3 and trailing twelve-month (TTM) columns. Each section has three details and a reported total.

| Section | Line item | FY2026-Q3 | FY2026-TTM |
| --- | --- | ---: | ---: |
| Operating | Net Income | 11 | 31 |
| | Stock Based Compensation | 3 | 8 |
| | Change In Working Capital | −2 | −6 |
| | **Net Cash From Operating Activities** | **12** | **33** |
| Investing | Capital Expenditure | −5 | −18 |
| | Acquisitions | −4 | −10 |
| | Sale And Maturity Of Investments | 2 | 6 |
| | **Net Cash From Investing Activities** | **−7** | **−22** |

## Compare the separators

1. Open **Presentation**. This example starts with **Horizontal lines → Every row**, so **Preset** reads **Custom**. Look just above Stock Based Compensation and Acquisitions for the detail separators.
2. Select **Sections and totals** to keep only those boundaries. Select **None** to remove body lines, then **Every row** to restore them.
3. Choose **Collapse all**. Both section headings and both totals remain visible. Export JSON and check that all eight line items are present, including Capital Expenditure of −18 under FY2026-TTM. Choose **Expand all** to restore the six details.
4. Return to **Table** to inspect the two source records. On a grouped Pivot, **Pivot → Presentation → Preset → Statement** applies the standard section and total styling. The two views save their settings separately.

The manifest keeps the v5 Statement view and folds in `extensions.bdobb`. Builds with **Presentation** read the line and fold options from `extensions.bdobbPresentation`. Earlier v5 builds still open the statement and support individual folds. Use **BDOBB Workspace** to save presentation settings.

To exercise Workspaces, create a second dashboard with a Markdown note, make a Laptop workspace, assign both dashboards and switch their tabs independently. Save an arrangement, restart, reopen the workspace and verify its slots and saved tabs. Workspaces/layouts are local documents; this apps.json does not export their arrangement.
