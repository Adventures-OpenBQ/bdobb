# AG Grid widgets in the native table and pivot — design

Date: 2026-12-02. Repo: Adventures-OpenBQ/bdobb. Branch: `claude/v5-ag-grid-adapter`.

## Placement (ruled 2026-12-02)

Home line **v5**.
Build on `release/v5`, PR into `release/v5`, then carry forward to v6, v7, v8,
v9, v10 and `main`, each as a port with its own test run. Line numbers below
are v5's.

## Why

FINOS Workspace ships an AG Grid plugin (`docs/examples/ag-grid`, widget type
`aggrid-table`), and the openbq-org fork carries a second one (`bq-ag-grid`).
A backend written for either answers with AG Grid `columnDefs`, `rowData` and
`gridOptions`. BDOBB does not know these types, so such a widget does not
render. The goal: that backend opens in BDOBB, unchanged, as a native table
with the Pivot drawer.

## Goals, non-goals, anti-goals

- Goal: an `aggrid-table` or `bq-ag-grid` widget behaves as an ordinary backend
  table: the same renderers, the main (worker, Rust) pivot and its Pivot
  toggle, filter row, Columns/Reset, exports, and use as a linked source.
- Non-goal: `aggrid-livegrid`, `aggrid-ssrm`, `aggrid-sql`; cell editing;
  pagination; `flex`; collapsible column groups; row height and wrapping;
  total-row placement; AG filter types; row selection. Listed as follow-ups.
- Anti-goal: no AG Grid dependency, and no evaluating strings as code. AG
  accepts `valueFormatter`, `valueGetter` and similar as JavaScript strings;
  these are dropped, never run.

## Approaches

1. **Pure translator at render time (chosen).** One function, in the style of
   `vegaLiteToPlotly` (`src/lib/vegaLite.ts`): AG response in, BDOBB rows,
   `TableSpec` and `PivotConfig` out, or null. Small, testable, no dependency.
2. Translate when `widgets.json` is read. Rejected: `columnDefs` usually arrive
   in the endpoint's response, not in the manifest.
3. Embed AG Grid. Rejected: large dependency, Enterprise licence for grouping
   and pivot, and it bypasses BDOBB's pivot.

## Design

New `src/lib/agGrid.ts` exporting
`agGridToTable(data, widgetData): { rows, table?, pivot?, sorting?, rowIdColumn? } | null`.

**The card treats a translated AG widget as a table (ruled 2026-12-02).** There
is no separate AG render path. `WidgetCard.tsx` translates once, where it
derives the card's data, and from there the card sees rows and a `TableSpec`
exactly as for `type: "table"`. Every place that asks "is this a backend
table" must answer yes for the two AG types: `isBackendTable`
(`src/lib/tableExecution/eligibility.ts`, which reads the registry type, so the
worker path and the main Pivot toggle engage), and the `type === "table"`
checks in `WidgetCard.tsx` (`backendPivot`, `showsTable`, transposed and
statement eligibility, `case "table"`). Use one shared predicate, not repeated
type lists. A response that does not translate (null) shows `RawJsonView`, as
the chart translators do, and is not a table for those checks.

The manifest reader (`normalizeWidgets`) drops unknown `data` sub-keys, so it
must keep the raw `data` block for the two types for the translator to read
`data["bq-ag-grid"]`.

**Response shapes** (as upstream `grid.js` `normalizeData`): a grid object
(either `columnDefs` or `rowData` being an array is enough); a list of records;
pandas split `{columns, data}`; a dict of columns, bare or under `data`.
`dataKey` is applied first, as for any widget. For `bq-ag-grid`,
`widgetData["bq-ag-grid"]` supplies declared `columnDefs` and `gridOptions`,
which a grid-object response overrides.

**Columns.** `gridOptions.defaultColDef` is merged under each column first.
Then, each through the same type discipline as `toColumnSpec`
(`src/lib/widgetsJson.ts`): wrong type means the key is absent, never coerced.

| AG | BDOBB |
|---|---|
| `field`, `headerName`, `headerTooltip`, `hide`, `pinned`, `width`, `minWidth`, `maxWidth` | same names |
| `cellDataType` | same six names; `dateTime`, `dateTimeString` → `date`; `bigint` → `number` |
| `type` containing `numericColumn` | `align: "right"` |
| `enableCellChangeFlash` | `enableCellChangeWs` |
| `sort`, `sortIndex` | initial `sorting`, ordered by `sortIndex` |
| `children` (column group) | each leaf gets `groupPath` of the enclosing `headerName`s |
| `bq-ag-grid` `valueFormat` | `decimal`/`decimals` → `decimalPlaces`; `percent` → `normalizedPercent`; `currency` → `formatterFn: "currency"` with the ISO code (below); anything else dropped |

A column with no `headerName` gets the field with its first letter capitalised,
as upstream does. Rows where every row has an `id` set `rowIdColumn: "id"`.

**Starting arrangement (ruled 2026-12-02).** The AG response's suggested
grouping becomes the card's starting pivot model. The model is the card's
`TableCardState.pivot` (`PivotConfig`), the same shape on both pivot paths, so
the translator returns a `pivot` built as follows and validated by the
existing `toPivot` rules: `rowGroup` (ordered by `rowGroupIndex`) → `grouping`;
`pivot` (ordered by `pivotIndex`) → `split`; `aggFunc` → `aggregationFns`, with
`avg` → `mean` and `sum`, `min`, `max`, `count`, `first`, `last` unchanged;
`pivotMode` → `enabled`.

It is a default, never an overwrite: it applies only while the card has no
pivot of its own, exactly as `defaultHidden` (`src/stores/tableExecutionStore.ts`
line 107) fills hidden columns from the widget's declared columns when the card
has none, and as `tableState.pivot ?? pivotPreset` does in-thread
(`TableRenderer.tsx` line 531). Once the user changes the pivot, theirs is
saved and wins; Reset table returns to the suggestion. Unlike `defaultHidden`,
the suggestion usually arrives in the response, not the manifest, so it must
reach the worker's definition from the card's translated result, not from the
registry. Scope: the two AG types only. An ordinary `table` widget's
`data.table.pivot` keeps today's behaviour (in-thread fallback only); changing
that for existing backends is a follow-up.

**Static column groups in the renderer.** `TableRenderer.tsx` line 817 treats
any `groupPath` as "a pivot split is active". Change it to ask the pivot, so a
static group header does not switch on split behaviour. When a pivot split is
active, static group paths are dropped (the split headers take their place).
The static group header must draw on the worker path (`LocalTableRenderer`)
as well as in-thread, since the worker path is where these cards normally run.

## Currency formatter (ruled 2026-12-02)

A new formatter for any table column, not only translated ones. No library:
`Intl.NumberFormat(locale, { style: "currency", currency })`, which `format.ts`
already uses for numbers, formats by ISO 4217 code (symbol, position,
separators, and the currency's own decimals: none for JPY, three for KWD).

- `currFormat(value, iso?, locale?)` in `src/lib/format.ts`, sharing the
  existing formatter cache with the code added to its key. `formatCell` calls
  it for the new formatter name `"currency"`.
- A column names its currency with a new optional `currency` field (ISO code)
  beside `formatterFn`. It must travel wherever `formatterFn` does, which
  includes `CellFormat` in `crates/pivot-core/src/contract.rs`
  (`deny_unknown_fields`, so the Rust struct and its TypeScript twin both gain
  the field) so a pivoted measure keeps its currency.
- With no code on the column, the new **Default currency** setting applies
  (`settingsFile.ts`, default `"USD"`, edited in Settings beside Max decimal
  places). A webview cannot read a system currency, only a locale, so the
  default is a setting, not a guess from the region.
- `Intl.NumberFormat` throws on a malformed code. A code is checked once
  (three letters, accepted by `Intl`); an invalid one formats as a plain
  number. An explicit `decimalPlaces` on the column overrides the currency's
  own decimals.

## My calls (not ruled by the user)

- Only a declared `aggFunc` aggregates. Upstream lets every number column be
  summed by default; BDOBB sums nothing until asked.
- Upstream's display defaults (numbers to six decimals, booleans as Yes/No) are
  not copied; BDOBB's own cell formatting applies.
- Dropped keys are dropped silently, as `toColumnSpec` does.

## Left to the builder

- Exactly where in `WidgetCard.tsx` the translation happens so that the rows
  handed to the worker (`setBackendRows`), to exports and to linked children
  are the translated rows, not the AG envelope.
- Initial `sorting` is card table state, not spec: seed it only when the card
  has no sorting of its own, on both renderer paths.
- The worker contract's own allow-lists (`src/lib/tableExecution/validation.ts`)
  must accept the `currency` formatter and field, not only `contract.rs`.
- Whether anything besides line 817 reads a column `groupPath` as "pivoted"
  (row `groupPath` in exports and charts is a different field and is not
  touched).

## Found while planning (2026-12-02)

- The worker path reads a widget's column spec from the registry, not from the
  card, so the translated spec, pivot and sorting all travel with the rows
  (`setBackendRows`, `src/stores/tableExecutionStore.ts`), not the rows alone.
- The worker's definition is built before the first rows arrive, and
  `setBackendRows` returns early on a first arrival. The definition must be
  rebuilt when the suggestion arrives, or the starting pivot will not show on
  first load. This is the riskiest step.
- An AG response that does not translate leaves an idle worker entry for that
  card until the card is removed. Accepted for now.

## Success criteria

- A test file `src/lib/agGrid.test.ts` covering each response shape, the column
  table above, the pivot mapping, column groups, and null for unusable input.
- A worker-path test: an AG response with `rowGroup` and `aggFunc` opens
  already grouped on a card with no saved pivot; a card with a saved pivot
  keeps its own; an AG response with no pivot options opens flat.
- A card test: an `aggrid-table` widget shows the same Pivot toggle, filter
  toggle and Columns/Reset items as a `table` widget with the same rows, and
  an untranslatable response shows the raw view with none of them.
- `format.test.ts` cases for `currFormat`: a code, the default, a zero-decimal
  currency and an invalid code. A currency measure surviving a pivot is tested
  in the worker contract tests (`npm run pivot:test`).
- A renderer test: a static column group draws a spanning header with no pivot
  active, and Column Groups in the Pivot drawer still work on that table.
- `npm test` and the type check pass.

## Follow-ups (not in this change)

The manifest's `data.table.pivot` as a starting arrangement on the main pivot
for ordinary `table` widgets; `aggrid-livegrid` through `LiveGridRenderer`; total-row placement; pagination;
`flex`; collapsible column groups; wrapping and row height; AG filter types;
cell editing (upstream writes nothing back to the backend).
