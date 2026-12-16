---
type: Note
tags: [bdobb, help, linked, sql, describe, tables]
---

# Linked SQL and DESCRIBE

A linked SQL table runs a read-only DuckDB query over complete, authorized table snapshots on the same dashboard. The table body shows the last applied result. Ordinary linked tables, charts and metrics have no SQL editor of their own. For a chart or metric based on a query, open its source SQL table.

- **New query** — On a table, choose **⋯ → Create linked SQL table**. It starts with `SELECT * FROM source.presented`. The library’s **Linked SQL table** starts without a binding.
- **Existing query** — Choose **⋯ → Parameters** or the **Show parameters** chevron on the SQL table. The **Linked SQL** summary shows the review status, the source aliases and the first three lines of the saved query. **Edit SQL…** opens the dialog with the sources, the editor and the results. **Close** or Esc discards the draft. Only editors can open the SQL controls.
- **Inputs** — Open the source tabs to load complete tables. Use **+ Add card** to choose additional inputs. Give each a unique alias. Select a source under **Sources** to see its counts and fields and to insert quoted field names. If you rename an alias, also change references in your query.

## Describe the result with Check SQL

For a worked example that links a pivot and heatmap by Year, see [[yfinance-sector-returns|yfinance sector returns]].

1. Enter a single read-only query. Leave off the `DESCRIBE` prefix. The editor checks supported syntax and aliases as you edit. It suggests aliases, views and the fields of sources you have opened. Ctrl+Space suggests aliases, views and fields on every platform. Ctrl+Enter previews and Shift+Ctrl+Enter checks; on a Mac use ⌘ instead of Ctrl.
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

![Linked SQL dialog with three sources, the query and a DESCRIBE result of six output columns](../attachments/linked-sql-describe.png)

## Preview, apply or discard

**Preview** runs the query and shows up to 100 rows in place of the description. Check the values and join cardinality. A valid schema alone cannot catch a bad value in a cast, unexpected duplicate matches or a runtime limit. **Apply** runs the full query and saves the definition on success. **Revert** restores the last applied definition or the initial draft. **Revoke access** clears affected results.

![Linked SQL dialog previewing selected lots with market values of 20 and 30](../attachments/linked-sql-editor.png)

## Choose the input rows

| SQL reference | Rows available |
|---|---|
| `holdings` | All acquired details, including hidden fields. Use `_selected` and `_filtered` to compare sets. |
| `holdings.filtered` | Details passing the table filters. |
| `holdings.selected` | Checked details that pass the filters. No checks gives zero rows. |
| `holdings.presented` | The shaped table, including its grouping and projection. |

Use a business key such as `symbol` for joins. Changes to source filters and selections refresh the applied result. To display one number, return one numeric cell and choose **Create linked metric**. For a multi-year heatmap, use Year as the Page field. See [[charts|Charts]].

Supported secure browsers and enabled macOS desktop builds run SQL locally. Native iPad SQL is disabled. Queries have a 32 MiB input limit, a 16 MiB and 100,000-row output limit and a 10-second deadline. The editor cannot fetch missing pages. Workspace sync and exports can include SQL literals. Keep secrets out of queries. Recipients must review and enable imported SQL locally.

## Value selected lots

Bind `holdings`, `prices` and `companies` across tabs. Select the lots to value. This example assumes one currency, one close per symbol and date, and one company per symbol. The latest matching price is chosen before the join. Missing quotes leave null values.

```sql
WITH latest AS (
    SELECT symbol, trade_date, close
    FROM prices.filtered
    WHERE trade_date IS NOT NULL
    QUALIFY row_number() OVER (
        PARTITION BY symbol ORDER BY trade_date DESC
    ) = 1
)
SELECT h.lot_id, h.symbol, c.sector, h.quantity,
       p.trade_date, p.close, h.quantity * p.close AS market_value
FROM holdings.selected AS h
LEFT JOIN latest AS p ON p.symbol = h.symbol
LEFT JOIN companies AS c ON c.symbol = h.symbol
ORDER BY h.lot_id
```

## Compare a selection with the whole portfolio

For holdings that already contain `market_value`, use the integer flags `_selected` and `_filtered` to calculate conditional totals.

```sql
SELECT sum(market_value) AS portfolio,
       sum(market_value) FILTER (WHERE _selected = 1) AS chosen
FROM holdings
```

*See also: [[linked-widgets|Linked Widgets]] · [[card-parameters|Card Parameters]] · [[tables|Tables]]*

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v5.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
