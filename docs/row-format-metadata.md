# Per-row table number formatting

A table widget may declare `data.table.rowFormatField` to identify one response
field containing per-row formatting hints. For example:

```json
{
  "data": { "table": {
    "rowFormatField": "_fmt",
    "columnsDefs": [{ "field": "GBP", "cellDataType": "number" }]
  } }
}
```

A response row can then include:

```json
{"ccy":"JPY","GBP":0.004795638230303497,"_fmt":{"GBP":{"decimalPlaces":6}}}
```

The ordinary table displays `0.004796`. The numerical value remains unchanged
for filtering and calculation. The selected metadata field is omitted from the
table's analytical column schema. Other underscore-prefixed fields remain data.
Without an explicit declaration, `_fmt` has no special meaning.

Hints apply only to fields present in the same row. Supported hint keys are
`decimalPlaces` (integer 0–20), `currency` (three-letter code), and `formatterFn`
(`int`, `none`, `percent`, `normalized`, `normalizedPercent`, `dateToYear`, or
`currency`). Unsupported keys and formatter names are ignored; no callbacks or
expressions are executed. Row hints override only the corresponding column-format
properties, so a precision hint preserves the column's percent or currency style.

Both table workers carry these hints with row identities through sorting and
filtering. The in-thread ordinary table also reads them. Pivot aggregate rows
retain their calculated column formatting; source-row hints are not applied to
aggregated values. Explicit static/transposed grids retain their existing format.
