# Linked SQL and DESCRIBE

To see what a query will return, open the **linked SQL table**, choose **⋯ → Parameters**, then **Edit SQL…**. The Parameters summary shows the review status, the aliases and the first three lines of the saved query. The dialog shows the full query. A chart or metric displays the result. Edit the SQL on its source table.

## Check the output before applying

For a worked example that links a pivot and heatmap by Year, see **yfinance sector returns**.

1. Open the source tabs to load their data. Select a source under **Sources** to see its input fields.
2. Enter a read-only query in **SQL**. Leave out the word `DESCRIBE`. Ctrl+Space suggests aliases, views and fields on every platform. Ctrl+Enter previews and Shift+Ctrl+Enter checks; on a Mac use ⌘ instead of Ctrl. Review the sources and choose **Enable locally** if needed.
3. Click **Check SQL**. Read **DESCRIBE result** below the SQL box. Each row lists one output column and its DuckDB type. The check leaves the applied table unchanged.

![Linked SQL dialog with three sources, the query and a DESCRIBE result of six columns and their DuckDB types](./shots/linked-sql-describe.png)

For example, with a source named `holdings`, try this query.

```sql
SELECT COUNT(*) AS lots FROM holdings.selected
```

**Check SQL** shows one column, `lots`, of type `BIGINT`. **Preview** shows the actual count, including zero when nothing is checked. **Apply** saves the query and publishes its full result. **Revert** discards draft edits.

![Linked SQL dialog previewing rows of calculated market values](./shots/linked-sql-editor.png)

## If a check fails

Select the source under **Sources** to verify the field spelling. Qualify ambiguous fields with the table alias and use `AS` to give duplicate columns distinct names. After an edit, choose **Enable locally** again and repeat the check. A valid type does not guarantee that every value can be converted. Use **Preview** to test the data.

## Join and filter source cards

To combine tables, choose **Create linked SQL table** on the first card
or **Linked SQL table** in the library. Open **Parameters** and choose
**Edit SQL…**. Use **+ Add card** to bind tables from other tabs of
this dashboard. Give each a distinct alias. Select a source to see the
field names, row counts and hidden input fields available to the query.

For example, name two sources `holdings` and `companies`. Check some
holdings and run this query to show the sector for each selected lot.
Make sure companies has one row per symbol to avoid duplicating lots.

```sql
SELECT h.lot_id, h.symbol, c.sector
FROM holdings.selected AS h
LEFT JOIN companies AS c ON c.symbol = h.symbol
ORDER BY h.lot_id
```

- `holdings` reads all rows received by that card before its own filters.
- `holdings.filtered` keeps rows passing its filters.
- `holdings.selected` keeps checked rows that still pass. No checks gives
  zero rows. A checked pivot group includes its contributing detail rows.
- `holdings.presented` reads the same output as an ordinary linked table,
  including grouping and projection. For detail queries, `_row_id`,
  `_filtered` and `_selected` identify rows and their membership.

Open each source tab first. Only complete, authorized local snapshots
qualify. A partial response, unavailable table or unsupported managed
source blocks execution. SQL uses the acquired data locally and never
fetches missing pages. Use one read-only SELECT. External scans, writes
and extensions are disabled.

Changing a source selection or filter updates the result and clears old
result checks. If an update fails, repair the source or field before
exporting. **Revoke access** clears the affected results.

For a local metric, return one numeric row and column, for example
`SELECT SUM(market_value) AS portfolio FROM lots`. Apply the query and
choose **Create linked metric** on the SQL table. The card shows the field
and value marked **SQL result**, without inferring units. Empty results
and nulls have no value.

Use **BDOBB Workspace** for sharing. It carries applied SQL, including
literal values, so keep secrets out of queries. Recipients must review
and enable queries locally. Viewers cannot edit or enable SQL.

SQL requires a supported secure browser or enabled macOS desktop build
with WebAssembly and workers. The native iPad app and other native
platforms are disabled. Web startup needs access to the app and its
worker assets. Each query allows 32 MiB of input, 16 MiB and 100,000
rows of output, and 10 seconds to run. Filter or aggregate large results.
