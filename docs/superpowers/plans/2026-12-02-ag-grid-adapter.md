# AG Grid Adapter (v5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render `aggrid-table` and `bq-ag-grid` widgets through BDOBB's native table + pivot by translating AG Grid responses at render time, and add an ISO-4217 currency formatter with a Default currency setting.

**Architecture:** A pure translator `src/lib/agGrid.ts` turns an AG Grid response into BDOBB rows + `TableSpec` + a starting `PivotConfig` + initial sort. There is **no separate AG render path**: `WidgetCard.tsx` translates once where it derives the card's data, then a translated AG widget flows through the ordinary backend-table path (worker `LocalTableRenderer` when it fits, in-thread `TableRenderer` otherwise) and the main Pivot toggle. One shared predicate `isTableType` makes every "is this a backend table" gate answer yes for the two AG types; an untranslatable response (`null`) shows `RawJsonView` and is not a table. The translated `TableSpec` and starting pivot ride the existing backend-rows channel to the table-execution store so the worker sees them. A separate `currFormat` in `format.ts` plus a `currency` field on `CellFormat`/`ColumnSpec` and a `defaultCurrency` setting give any table column currency formatting; `currency` is carried through the Rust pivot worker contract so a pivoted measure keeps it. Static column-group headers reuse the existing spanning-header path on both renderer paths; only the "is a split active?" test in the renderer changes.

**Tech Stack:** TypeScript, React, Vitest; Rust (`crates/pivot-core`), `Intl.NumberFormat`. No new dependencies (anti-goal: no AG Grid dependency, no evaluating strings as code).

**Spec:** `docs/superpowers/specs/2026-12-02-ag-grid-adapter-design.md`

## Global Constraints

- Home line is **v5** only. All line numbers below are v5's; re-read each cited symbol before editing — do not trust a line number alone.
- License header on every new file, verbatim from a neighbouring file:
  `// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.`
  `// SPDX-License-Identifier: AGPL-3.0-only`
- Minimum code that solves the problem, nothing speculative; touch only what the change needs; follow existing conventions in the file being edited.
- **No dependency, no code-as-string.** AG `valueFormatter` / `valueGetter` / `cellRenderer` strings are dropped, never run.
- **Typed-copy discipline** (as `toColumnSpec`/`toParam` in `widgetsJson.ts`): a value of the wrong type means the key is absent, never coerced. Read row/object fields with `Object.hasOwn` (never inherited keys); build maps with `Object.fromEntries` (never a spread with a computed key) so a field named `__proto__`/`toString` lands as an own property.
- Non-goals (do NOT build): `aggrid-livegrid`, `aggrid-ssrm`, `aggrid-sql`, cell editing, pagination, `flex`, collapsible groups, row height/wrapping, total-row placement, AG filter types, row selection.
- Commands (from `package.json`): type check `npm run typecheck`; lint `npm run lint`; JS tests `npm run test:run` (single file: `npx vitest run <path>`); Rust + wire codec `npm run pivot:test`.
- Build output stays in the checkout; never under `/tmp` or `$TMPDIR`.

## Review Focus

- **Malformed AG response** (`columnDefs`/`rowData` not arrays, a records list holding a non-record, pandas-split with mismatched lengths) → `agGridToTable` returns `null` and the card shows `RawJsonView`, never throws. *(Task 5)*
- **Prototype-polluting field names** (`__proto__`, `constructor`, `toString` as an AG `field` or a row key) → land as own properties, never read from the prototype, never crash. *(Task 5)*
- **Bad/zero/odd-decimal currency codes** (non-string, wrong length, lowercase, `JPY` with 0 decimals, `KWD` with 3, an explicit `decimalPlaces` override) → valid code formats per ISO; invalid code formats as a plain number; no `Intl` `RangeError` reaches a cell. *(Task 1)*
- **Currency measure through a pivot** — a `currency` cell format survives serialization to the Rust worker and back (`deny_unknown_fields` does not reject it, validation accepts it). *(Task 3)*
- **Static column group vs. active pivot split** — a static group draws a spanning header (on both the worker and in-thread paths) AND leaves the filter row usable; an active split (either path) still replaces the columns and hides the filter row. *(Task 4)*
- **Untranslatable AG response** — an `aggrid-table`/`bq-ag-grid` whose payload does not translate shows `RawJsonView` with no Pivot toggle, filter toggle, or Columns/Reset, and feeds nothing to the worker. *(Task 6)*

---

### Task 1: `currFormat` and the `currency` cell format

**Files:**
- Modify: `src/lib/format.ts` (add `currency` to `CellFormat` ~line 25; carry it in `cellFormat` ~lines 33-42; add `currFormat` + `isValidCurrency`; add `case "currency"` to `formatCell` ~line 113; add `defaultCurrency` param to `formatCell` ~line 97)
- Test: `src/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `isValidCurrency(code: unknown): code is string` — true only for a 3-letter code `Intl` accepts (regex `^[A-Za-z]{3}$` AND a `try { new Intl.NumberFormat(undefined,{style:"currency",currency:code}) }` that does not throw), memoised in a `Set`.
  - `currFormat(value: number, iso: string | undefined, locale?: string, decimals?: number): string` — valid `iso` → cached `Intl.NumberFormat(locale,{style:"currency",currency,...(decimals!==undefined?{minimumFractionDigits:decimals,maximumFractionDigits:decimals}:{})})`; invalid/absent `iso` → `formatNumber(value, decimals ?? 2, locale, false)` (plain number). Cache key `curr|${code}|${decimals}|${locale}`, in the existing `formatterCache` or a sibling Map.
  - `CellFormat` gains `currency?: string`.
  - `formatCell(value, column, maxDecimals, locale?, format?, defaultCurrency?)` — new trailing optional param; `case "currency":` returns `typeof value === "number" ? currFormat(value, format.currency ?? defaultCurrency, locale, format?.decimalPlaces) : String(value)`.

- [ ] **Step 1: Write failing tests in `src/lib/format.test.ts`**

```ts
test("currFormat uses the ISO code's symbol and decimals", () => {
  expect(currFormat(1234.5, "USD", "en-US")).toBe("$1,234.50");
  expect(currFormat(1234.5, "JPY", "en-US")).toBe("¥1,235");      // zero-decimal currency
});
test("currFormat with an explicit decimalPlaces overrides the currency default", () => {
  expect(currFormat(1234.5, "JPY", "en-US", 2)).toBe("¥1,234.50");
});
test("currFormat with an invalid code formats as a plain number", () => {
  expect(currFormat(1234.5, "usd?", "en-US")).toBe("1,234.5");
  expect(currFormat(1234.5, undefined, "en-US")).toBe("1,234.5");
});
test("formatCell currency uses the column code, else the default", () => {
  expect(formatCell(1000, "amt", 2, "en-US", { formatterFn: "currency", currency: "EUR" })).toBe("€1,000.00");
  expect(formatCell(1000, "amt", 2, "en-US", { formatterFn: "currency" }, "GBP")).toBe("£1,000.00");
});
test("formatCell currency stringifies a non-number without fabricating one", () => {
  expect(formatCell("n/a", "amt", 2, "en-US", { formatterFn: "currency", currency: "USD" })).toBe("n/a");
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/format.test.ts` — expect FAIL** (`currFormat is not defined`, `"currency"` is not an assignable `formatterFn`).

- [ ] **Step 3: Implement.** Add `currency?: string` to `CellFormat` and the `ColumnFormatterFn` union must NOT be widened here — `currency` is a `formatterFn` VALUE handled only in `formatCell`/`agGrid.ts`; add the literal `"currency"` to the union in `types.ts` as part of this step (see Interfaces note) so `format?.formatterFn === "currency"` type-checks. Carry `currency` through `cellFormat` (include it when present; keep the "all undefined → return undefined" guard). Add `isValidCurrency` + `currFormat`. Add the `case "currency"` branch and the `defaultCurrency?` param to `formatCell`.

  - Decision: extend `ColumnFormatterFn` in `src/lib/types.ts` with `"currency"`. It is a cell formatter name like the others; `formatCell` is the only place the value is acted on. `widgetsJson.ts` `FORMATTER_FNS` is deliberately NOT extended (currency comes from the translator / an explicit column, not from this field in the reference manifest) — see Task 3 for the worker-contract allow-list.

- [ ] **Step 4: Run `npx vitest run src/lib/format.test.ts` — expect PASS.**

- [ ] **Step 5: Commit** `feat(format): add currFormat and currency cell format`.

---

### Task 2: Default currency setting and renderer threading

**Files:**
- Modify: `src/lib/types.ts` (`Settings`, ~line 761)
- Modify: `src/lib/settingsFile.ts` (`DEFAULT_SETTINGS` ~line 50, `withDefaults` ~line 90)
- Modify: `src/lib/settingsBundle.ts` (`BUNDLE_SETTINGS_KEYS` ~line 41, `LABELS` ~line 153, `validateField` ~line 195)
- Modify: `src/lib/workspaceAccount.ts` (`NATIVE_KEYS` ~line 57)
- Modify: `src/components/dialogs/SettingsDialog.tsx` (Widget tab, after the "Maximum decimal places" `Row` ~line 721)
- Modify: `src/components/renderers/TableRenderer.tsx` (read `defaultCurrency` beside `maxDecimalPlaces` at ~321 and ~754; pass it to the three `formatCell` calls at ~346, ~448, ~1717 — thread via `CellMeta` for the ~448 call)
- Modify: `src/components/renderers/CalendarRenderer.tsx` and `src/components/renderers/StatementRenderer.tsx` (read `defaultCurrency`, pass to their `formatCell` calls)
- Test: `src/lib/settingsFile.test.ts`, `src/lib/settingsBundle.test.ts` (if it enumerates keys), `src/components/renderers/TableRenderer.test.tsx`

**Interfaces:**
- Consumes: `isValidCurrency` (Task 1), `formatCell(..., defaultCurrency?)` (Task 1).
- Produces: `Settings.defaultCurrency: string` (default `"USD"`); import `isValidCurrency` from `format.ts` for both the on-disk normalizer and the strict bundle validator.

- [ ] **Step 1: Write failing tests.**

```ts
// settingsFile.test.ts
test("defaultCurrency defaults to USD and rejects a bad code", () => {
  expect(withDefaults({}).defaultCurrency).toBe("USD");
  expect(withDefaults({ defaultCurrency: "nope" }).defaultCurrency).toBe("USD");
  expect(withDefaults({ defaultCurrency: "eur" }).defaultCurrency).toBe("EUR"); // upper-cased, accepted
});
```

```tsx
// TableRenderer.test.tsx — a currency column honours the Default currency setting
test("a currency column with no code uses the Default currency setting", () => {
  // render a table whose spec has a column { formatterFn: "currency" }, setting defaultCurrency: "GBP"
  // assert the cell text starts with "£"
});
```

- [ ] **Step 2: Run the two files — expect FAIL** (`defaultCurrency` missing; cell shows `$`/plain number).

- [ ] **Step 3: Implement.**
  - `types.ts`: add `defaultCurrency: string;` to `Settings`.
  - `settingsFile.ts`: `DEFAULT_SETTINGS.defaultCurrency = "USD"`; in `withDefaults`, `defaultCurrency: isValidCurrency(loaded.defaultCurrency) ? loaded.defaultCurrency.toUpperCase() : DEFAULT_SETTINGS.defaultCurrency`.
  - `settingsBundle.ts`: add `"defaultCurrency"` to `BUNDLE_SETTINGS_KEYS` (the `satisfies ... complete` check forces this), `defaultCurrency: "Default currency"` to `LABELS`, and a `case "defaultCurrency": return check(isValidCurrency(raw), raw, "defaultCurrency must be a 3-letter ISO currency code.")` in `validateField`.
  - `workspaceAccount.ts`: add `"defaultCurrency"` to `NATIVE_KEYS` (it has no Workspace `display.*` equivalent, so it round-trips only inside `extensions.bdobb.settings` — the upload map at ~267 and the download read at ~111 both key off `NATIVE_KEYS`, so no `preferencePatch`/`mergeUpload` field is added).
  - `SettingsDialog.tsx`: add a `Row` labelled "Default currency" with a text input (`maxLength={3}`, upper-cased on change) that `stage({ defaultCurrency: ... })`; keep the staged value as typed and let `withDefaults`/save validate.
  - Renderers: read `const defaultCurrency = useSettingsStore((s) => s.settings.defaultCurrency)` next to each existing `maxDecimalPlaces` read, and pass it as the new trailing `formatCell` arg. For the memoised `CellMeta` cell (~line 448), add `defaultCurrency` to `CellMeta` and read it there; add `defaultCurrency` to the `columnDefs` memo dep array (~line 1031).

  - Decision (threading vs. resolving early): `defaultCurrency` is passed as a `formatCell` parameter rather than baked into each column's `CellFormat`, because the per-column `CellFormat` is also produced by the Rust worker path (Task 3) and by `cellFormat()` (a pure `(column, table)` function with no access to settings). A single new `formatCell` param keeps one resolution point and leaves `cellFormat`/the worker untouched.

- [ ] **Step 4: Run `npx vitest run src/lib/settingsFile.test.ts src/lib/settingsBundle.test.ts src/components/renderers/TableRenderer.test.tsx` — expect PASS.** Then `npm run typecheck` (the `satisfies` completeness check in `settingsBundle.ts` must pass).

- [ ] **Step 5: Commit** `feat(settings): add Default currency setting and wire it through renderers`.

---

### Task 3: Carry `currency` through the pivot worker contract

**Files:**
- Modify: `crates/pivot-core/src/contract.rs` (`CellFormat` struct ~line 616)
- Modify: `src/lib/tableExecution/validation.ts` (column-level `format` ~line 32; row `cellFormats` allow-list ~line 295)
- Test: `crates/pivot-core` (a Rust round-trip test near `CellFormat`), `src/lib/tableExecution/rust/wireCodec.test.ts`

**Interfaces:**
- Consumes: `CellFormat.currency` (Task 1); the TS twin `DatasetColumn['format']`/`DatasetRow['cellFormats']` already alias `CellFormat` (`src/lib/widgetData/types.ts`), so they inherit `currency` with no edit.
- Produces: the Rust `CellFormat` accepts and re-emits `currency`; `validation.ts` accepts `currency` in both the column `format` and the row `cellFormats`.

- [ ] **Step 1: Write failing tests.**
  - Rust (in `contract.rs` test module or its sibling test file): deserialize `{"formatterFn":"currency","currency":"EUR","decimalPlaces":2}` into `CellFormat`, assert `currency == Some("EUR")`, re-serialize and assert the key is present; assert an unknown key still fails (`deny_unknown_fields` intact).
  - `wireCodec.test.ts`: a `DatasetColumn.format` / `DatasetRow.cellFormats` carrying `{ formatterFn: "currency", currency: "EUR" }` survives an encode→decode round trip and passes `validation`.

- [ ] **Step 2: Run `npm run pivot:test` — expect FAIL** (`deny_unknown_fields` rejects `currency`; `validation.ts` rejects both the `"currency"` formatterFn value and the extra `currency` key at ~lines 32 and 295-296).

- [ ] **Step 3: Implement.**
  - `contract.rs`: add `#[serde(skip_serializing_if = "Option::is_none")] pub currency: Option<String>,` to `CellFormat` (keep `deny_unknown_fields`, `rename_all = "camelCase"`). `formatter_fn` is already `Option<String>` (free-form), so `"currency"` as a value needs no Rust change.
  - `validation.ts` line ~32 (column `format`): add `"currency"` to the `formatterFn` `choice([...])` list AND add `optional(f, "currency", text)`.
  - `validation.ts` line ~295-296 (row `cellFormats`): add `'currency'` to the allowed-keys list at line 295, add `"currency"` to the `formatterFn` `choice([...])` list at line 296, AND add `optional(format, "currency", text)`.

- [ ] **Step 4: Run `npm run pivot:test` — expect PASS.**

- [ ] **Step 5: Commit** `feat(pivot-core): carry currency through the cell-format contract`.

> Spec note resolved: the spec lists "a currency measure surviving a pivot" under `format.test.ts`. `format.ts` has no pivot; that assertion lives in this task's worker-contract tests (`wireCodec` + Rust). Flagged in the final report.

---

### Task 4: Static column-group headers in the renderer

**Files:**
- Modify: `src/lib/types.ts` (`ColumnSpec`, add `groupPath?: string[]` ~line 204)
- Modify: `src/lib/tableColumns.ts` (`TableColumn` type ~line 47; `declared()` ~line 157 copies `groupPath`)
- Modify: `src/components/renderers/TableRenderer.tsx` (`hasSplit` ~line 817)
- Test: `src/components/renderers/TableRenderer.test.tsx`

**Interfaces:**
- Consumes: the existing `nestDefs` spanning-header builder (~line 662) and the `{ def, path: column.groupPath ?? [] }` pairing (~line 1028) — both already read a column-level `groupPath`; today only the pivot path sets it. On the worker path, `schemaColumns` (`LocalTableRenderer.tsx:173-177`) spreads the declared `TableColumn` for a non-split column, so it inherits `groupPath` the moment `declared()` sets it — no LocalTableRenderer change needed.
- Produces: `ColumnSpec.groupPath?: string[]` and `TableColumn.groupPath?: string[]`; `tableColumns()` now emits `groupPath` for statically-grouped columns.

- [ ] **Step 1: Write failing tests in `TableRenderer.test.tsx`.**

```tsx
test("a static column group draws a spanning header with no split active", () => {
  // spec.columns: two leaves sharing groupPath ["Prices"] (no `source`), one with no groupPath; no pivotPreset, no card pivot
  // assert a header cell "Prices" spans the two leaf columns, AND the filter row renders (filterRow=true)
});
test("an active pivot split still replaces columns and hides the filter row", () => {
  // same table, but apply a pivot split via pivotPreset; the split columns carry `source` + groupPath
  // assert split headers present and filter row absent
});
```

- [ ] **Step 2: Run `npx vitest run src/components/renderers/TableRenderer.test.tsx` — expect FAIL** (no spanning header for the static group; or the static group wrongly suppresses the filter row).

- [ ] **Step 3: Implement.**
  - `types.ts`: add `groupPath?: string[]` to `ColumnSpec` with a one-line comment: "static column-group headers (outermost first); set by the AG translator, never by the reference manifest."
  - `tableColumns.ts`: add `groupPath?: string[]` to `TableColumn`; in `declared()` add `groupPath: column.groupPath` (leave `undeclared()` without it; do NOT add `source` to `TableColumn` — `source` stays only on the pivot/execution column shapes).
  - `TableRenderer.tsx` line 817: discriminate a split column from a static group by `source`, which only a split/pivot leaf carries:
    `const hasSplit = columns.some((c) => (c.groupPath?.length ?? 0) > 0 && c.source !== undefined);`

  - Decision (why `source`, not `pivotResult`): verified that split leaves always carry `source` while grouped-only pivot columns have an EMPTY groupPath and static declared columns have NO `source`:
    - in-thread pivot: split leaf `{ ...column, source: measure.sourceFieldId, groupPath: [...] }` (`pivotTable.ts:415`); grouped-only column `{ ...column, groupPath: [], splitKeys: [] }` (`pivotTable.ts:420`).
    - worker pivot: a split column takes the else-branch with `source: c.sourceFieldId` (`LocalTableRenderer.tsx:177`); a declared static-group column takes the `declared` branch, which carries `groupPath` but no `source`.
    So `groupPath.length > 0 && source !== undefined` is true for a split on BOTH paths and false for a static group on both. A `pivotResult !== undefined` guard would wrongly suppress the filter row during an ACTIVE worker split (worker uses `execution`, not `pivotResult`).
  - Decision ("anything besides line 817?"): the only other column-level `groupPath` read is line ~1028 (`path: column.groupPath ?? []`), which feeds `nestDefs` to draw spanning headers — correct for static groups and left unchanged. Column-order/hidden memos (~888, ~893) branch on `execution || pivotResult`, not on `groupPath`. Row-level `groupPath` (exports, `ExecutionSlot`, `DatasetRow`) is a different field and is untouched.

- [ ] **Step 4: Run `npx vitest run src/components/renderers/TableRenderer.test.tsx` — expect PASS.**

- [ ] **Step 5: Commit** `feat(table): draw static column-group headers without triggering split behaviour`.

---

### Task 5: The AG Grid translator

**Files:**
- Create: `src/lib/agGrid.ts`
- Test: `src/lib/agGrid.test.ts`

**Interfaces:**
- Consumes: `ColumnSpec` (incl. `groupPath` from Task 4, `formatterFn: "currency"` + `currency` from Task 1), `TableSpec`, `PivotConfig`, `TableSort`, `AggName`/`AGG_NAMES`, `CELL_DATA_TYPES` discipline; helpers `asRecord`/`isRecord`/`str` from `src/lib/isRecord.ts`.
- Produces:
  `agGridToTable(data: unknown, widgetData?: unknown): { rows: Row[]; table?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[]; rowIdColumn?: string } | null`
  where `Row = Record<string, unknown>`. Returns `null` for input it cannot map (caller falls back to `RawJsonView`).

- [ ] **Step 1: Write failing tests in `src/lib/agGrid.test.ts`** — one block per behaviour below, with a representative fixture each:
  - **Response shapes** (as upstream `grid.js normalizeData`): grid object (`columnDefs` OR `rowData` an array); a bare records list; pandas split `{columns, data}`; a dict of columns bare and under `data`. Each yields rows; an unmappable value yields `null`.
  - **Column table** (assert each mapping): `field`/`headerName`/`headerTooltip`/`hide`/`pinned`/`width`/`minWidth`/`maxWidth` pass by same name; `cellDataType` → six names, `dateTime`/`dateTimeString` → `date`, `bigint` → `number`; `type` containing `numericColumn` → `align: "right"`; `enableCellChangeFlash` → `enableCellChangeWs`; a column with no `headerName` → field with first letter capitalised; wrong-typed keys dropped.
  - **`bq-ag-grid` `valueFormat`**: `decimal`/`decimals` → `decimalPlaces` (digit count); `percent` → `formatterFn: "normalizedPercent"`; `currency` → `formatterFn: "currency"` + `currency` ISO code; anything else dropped.
  - **Sorting**: `sort` + `sortIndex` → `sorting` ordered by `sortIndex`.
  - **Column groups**: `children` → each leaf's `groupPath` is the enclosing `headerName`s, leaves emitted contiguously.
  - **rowIdColumn**: every row has an `id` → `rowIdColumn: "id"`; a missing `id` on any row → absent.
  - **Starting pivot**: `rowGroup`(by `rowGroupIndex`) → `grouping`; `pivot`(by `pivotIndex`) → `split`; `aggFunc` → `aggregationFns` with `avg`→`mean`, others passed through only when in `AGG_NAMES`; `pivotMode` → `enabled`; only a declared `aggFunc` aggregates; a response with no grouping/split returns no `pivot` (mirror `toPivot`'s "nothing to group/split ⇒ undefined").
  - **`defaultColDef` merge**: `gridOptions.defaultColDef` merged under each column first.
  - **`widgetData` fallback**: `widgetData["bq-ag-grid"]` supplies `columnDefs`/`gridOptions`; a grid-object response overrides them.
  - **Safety**: `valueFormatter`/`valueGetter`/`cellRenderer` strings dropped; a `field` of `__proto__`/`toString` lands as an own property and does not crash; empty/null input → `null`.

- [ ] **Step 2: Run `npx vitest run src/lib/agGrid.test.ts` — expect FAIL** (`agGridToTable` not defined).

- [ ] **Step 3: Implement `agGridToTable` in `src/lib/agGrid.ts`.** Structure:
  1. Resolve declared config: `const declared = asRecord(asRecord(widgetData)?.["bq-ag-grid"])` → its `columnDefs`/`gridOptions`.
  2. Normalize `data` to `{ columnDefs?, rowData, gridOptions? }` following upstream `normalizeData`: grid object (override declared), records list, pandas split, column dict (bare or under `data`). If no rows and no columnDefs can be derived → `return null`.
  3. Columns: for each leaf `columnDef`, merge `gridOptions.defaultColDef` under it, then map through the AG→BDOBB table (typed-copy discipline; wrong type ⇒ absent). Build `groupPath` from enclosing `children` `headerName`s. Only a declared `aggFunc` aggregates (my-call: BDOBB sums nothing until asked).
  4. Pivot: build `PivotConfig` from `rowGroup`(by `rowGroupIndex`)/`pivot`(by `pivotIndex`)/`aggFunc`(`avg`→`mean`, else only if in `AGG_NAMES`)/`pivotMode`(→`enabled`), validated by the same rules as `toPivot` (`widgetsJson.ts:413`). Return it only when it has grouping or split.
  5. Sorting: collect `{field, sort, sortIndex}`, order by `sortIndex`, emit `TableSort[]` (`desc: sort === "desc"`).
  6. `rowIdColumn`: `"id"` when every row owns an `id`.
  7. Build `TableSpec` from the columns; return `{ rows, table, pivot, sorting, rowIdColumn }` with absent keys omitted. Use own-property reads and `Object.fromEntries` throughout.

  - Decisions carried from spec "My calls": only declared `aggFunc` aggregates; upstream display defaults (6 decimals, Yes/No booleans) not copied; dropped keys dropped silently. The `enable*` switches are NOT consulted (the revised spec's Starting-arrangement section drops them).

- [ ] **Step 4: Run `npx vitest run src/lib/agGrid.test.ts` — expect PASS.**

- [ ] **Step 5: Commit** `feat(agGrid): translate AG Grid responses to BDOBB rows, spec and pivot`.

---

### Task 6: Treat a translated AG widget as a backend table (WidgetCard + store)

**Files:**
- Modify: `src/lib/builtins.ts` (add `AG_GRID_TYPES` + `isTableType`)
- Modify: `src/lib/widgetsJson.ts` (`normalizeWidgets`, preserve raw `data` for the two types ~line 614)
- Modify: `src/lib/types.ts` (`WidgetDef`, add the opaque field)
- Modify: `src/lib/tableExecution/eligibility.ts` (`isBackendTable`, line 19)
- Modify: `src/components/WidgetCard.tsx` (translate once at data derivation ~line 395; shared predicate at the type gates; feed translated spec/pivot/sorting/rows to the store and renderers)
- Modify: `src/stores/tableExecutionStore.ts` (`backendRows` entry, `setBackendRows`, `backendTableSource.acquire` ~line 112, `defaultHidden` ~line 107, definition build ~line 513)
- Test: `src/lib/widgetsJson.test.ts`; the WidgetCard/dispatch test file that already covers the `chart-vegalite` → `RawJsonView` fallback; `src/stores/tableExecutionStore.test.ts` (worker-path pivot default)

**Interfaces:**
- Consumes: `agGridToTable` (Task 5); `isBackendTable`/`isWorkerTableProducer`/`fitsTableWorker` (`eligibility.ts`); `TableRenderer`/`LocalTableRenderer` props as used by `case "table"` (~lines 1244-1277).
- Produces:
  - `isTableType(type: string | undefined): boolean` — `type === "table" || AG_GRID_TYPES.has(type)` (one shared predicate).
  - `WidgetDef.agGridData?: Record<string, unknown>` — raw manifest `data` block, opaque, set only for the two AG types.
  - `backendRows` entry gains `{ spec?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[] }`; `setBackendRows(d, id, data, defaults?)` carries them.

- [ ] **Step 1: Write failing tests.**
  - `widgetsJson.test.ts`: a `bq-ag-grid` widget whose manifest `data` is `{ "bq-ag-grid": { columnDefs: [...] } }` → `WidgetDef.agGridData` holds it; a `table` widget → `agGridData` absent.
  - Card test (per spec Success criteria): an `aggrid-table` widget with a mappable response shows the same Pivot toggle, filter (⌕) toggle and Columns/Reset menu items as a `type: "table"` widget with the same rows; an untranslatable response shows `RawJsonView` with none of them.
  - Worker-path test (`tableExecutionStore.test.ts`): a card whose `setBackendRows` carried a `pivot` default and that has no `card.table.pivot` builds a definition whose `table.pivot` is that default; a card WITH `card.table.pivot` keeps its own; a carried `undefined` pivot builds a flat definition; the default is not written back to the card.

- [ ] **Step 2: Run the three files — expect FAIL.**

- [ ] **Step 3: Implement.**
  - **Shared predicate.** `builtins.ts`: `export const AG_GRID_TYPES = new Set(["aggrid-table", "bq-ag-grid"]);` and `export const isTableType = (type: string | undefined): boolean => type === "table" || (type !== undefined && AG_GRID_TYPES.has(type));`.
  - **Manifest.** `types.ts`: add `agGridData?: Record<string, unknown>;` to `WidgetDef` (comment: raw `data` block for the two AG types, opaque, for the render-time translator). `widgetsJson.ts`: `agGridData: AG_GRID_TYPES.has(w.type as string) ? (data ?? undefined) : undefined` (mirrors the `udfChart` gate at ~line 634; `data` is the computed `asRecord(w.data)`).
  - **`isBackendTable`** (`eligibility.ts:19`): `return isTableType(useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.type);`. This is the single external registry-type gate (confirmed by grep: no other `=== "table"` reads a registry widget type).
  - **WidgetCard — translate once.** After `const data = fiscalRows.data;` (line 395) replace with:
    `const ag = AG_GRID_TYPES.has(widget?.type ?? "") ? agGridToTable(fiscalRows.data, widget?.agGridData) : null;`
    `const agOk = !AG_GRID_TYPES.has(widget?.type ?? "") || ag !== null;`
    `const data = ag ? ag.rows : fiscalRows.data;` (effective rows; the AG envelope stays for an untranslatable card so the non-table paths show it raw)
    `const tableSpec = ag ? ag.table : widget?.table;` (effective spec)
    Then replace every `widget?.table` in the table-consuming code with `tableSpec` (sites: `backendRows` ~471, `modes` ~493/494/516, `exportRows`/`exportLabels` ~557/566, `transposed` ~553, `showsTable` ~585, `menuColumns` ~598/599, and the `case "table"` renderer `spec` prop ~1257/1266). Leave `widget?.table` in places that must describe the manifest widget, if any (none expected).
  - **WidgetCard — gate with `agOk` and the predicate.** `backendTable` (469) → `isBackendTable(card) && agOk`. `workerTable` (472) → `isWorkerTableProducer(card) && agOk && (!backendTable || fitsTableWorker(data))`. `backendPivot` (474), `showsTable` (581): replace `widget?.type === "table"` with `isTableType(widget?.type)` AND add `&& agOk`. Modes `statement` (497) / `transposed` (511) and `TRANSPOSABLE_TYPES` uses (460, 464, 1234): replace the literal `"table"` membership with `isTableType(...)` (keep `local_table` as its own arm) — these already carry a `tableRows(...) !== null` data guard, so an untranslatable AG card drops out naturally.
  - **WidgetCard — body switch.** Before the `switch (type)` (~1243), map the two AG types onto the table path only when translated: `const renderType = isTableType(type) && agOk ? "table" : type;` then `switch (renderType)`. In `case "table"` pass `spec={tableSpec}`, `rowIdColumn={ag?.rowIdColumn}`, and seed sorting `state={ag?.sorting && !card.table?.sorting ? { ...card.table, sorting: ag.sorting } : card.table}` on BOTH the `LocalTableRenderer` and `TableRenderer` returns; on the in-thread `TableRenderer` return also pass `pivotPreset={ag?.pivot ?? widget?.pivot}` so a >2M-cell AG card (worker-ineligible) gets the same starting pivot in-thread (`TableRenderer.tsx:531` reads `tableState.pivot ?? pivotPreset`). An untranslatable AG card has `renderType !== "table"` → falls to `default` → `RawJsonView`.
  - **WidgetCard — feed the store.** The effect at ~479 calls `setBackendRows(dashboardId, card.id, data)`; for an AG card pass the carried defaults: `setBackendRows(dashboardId, card.id, data, ag ? { spec: ag.table, pivot: ag.pivot, sorting: ag.sorting } : undefined)`. (`data` is already the translated rows.)
  - **Store — carry and apply the defaults.** `tableExecutionStore.ts`:
    - `backendRows` map value (line 92) gains `spec?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[]`.
    - `setBackendRows` (567) takes a 4th arg `defaults?: { spec?; pivot?; sorting? }`; store it on the entry.
    - `backendTableSource.acquire` (112-123): `const entry = rowsEntry(card.id); … const spec = entry.spec ?? useWidgetRegistryStore…?.table;` — use the carried spec for `tableRows`/`tableColumns`/dataset columns so group paths and `currency` formats reach the worker dataset.
    - `defaultHidden` (107): take the resolved `spec` as a parameter instead of reading the registry, so an AG card hides its translated `hide: true` columns.
    - Add `defaultPivot(card, table, suggestion?)` and `defaultSorting(card, table, suggestion?)` beside `defaultHidden`: fill `table.pivot` / `table.sorting` from the suggestion ONLY when the card supplies none — the exact `defaultHidden` precedent (a default, never an overwrite, never persisted to the card).
    - Definition build (513): `const entry = backendRows.get(card.id); const spec = entry?.spec ?? registrySpec; … table: defaultSorting(card, defaultPivot(card, defaultHidden(card, card.table ?? card.tableDefinition?.table ?? {}, spec), entry?.pivot), entry?.sorting)`.
    - First-load timing: the suggestion arrives with the rows (async), after the initial reconcile. In `setBackendRows`, after storing a NEW `defaults` for a node whose card has no saved pivot/sorting, recompute that node's `view.definition` from the same build expression so the just-arrived default takes effect — UNLESS the implementer confirms the existing `invalidate(runtime, id, true)` path already rebuilds the definition from the card (verify against `invalidate`/`ensure`; if it does, the defaultPivot read alone suffices).

  - Decision (where translation lives): at the single data-derivation point (`WidgetCard.tsx:395`), per spec "translate once, where it derives the card's data." Effective `data`/`tableSpec` then flow to `setBackendRows`, exports, linked children and both renderers; the AG envelope is only seen by the raw/default path for an untranslatable card.
  - Decision (how the pivot reaches the worker): it rides the existing backend-rows channel (`setBackendRows`/`backendRows.get(card.id)`), not the registry, because — unlike `defaultHidden`'s source — the suggestion arrives in the response. A `defaultPivot`/`defaultSorting` pair mirrors `defaultHidden` (`tableExecutionStore.ts:107`): a default filled only when the card has none, so it is never persisted to the dashboard file, and **Reset table** (which clears `card.table` and re-reconciles) rebuilds the definition and re-reads the still-present entry suggestion. Verified the worker accepts a legacy `PivotConfig` (grouping/split/aggregationFns, no `measures`): `PivotConfig.measures` is optional and "absence loads legacy field settings" (`types.ts:496`), and the worker migrates it via `migratePivot` (`LocalTableRenderer.tsx:335`).
  - Decision (untranslatable AG): gated by `agOk`, which only WidgetCard can compute (`isBackendTable` cannot see the fetched payload). `backendTable`/`workerTable`/`backendPivot`/`showsTable`/`renderType` all include `agOk`, so a null translation is a plain `RawJsonView` with no table affordances and nothing fed to the worker. Known, bounded limitation: because `isBackendTable`/`isWorkerTableProducer` answer by registry type, the store's reconcile still creates a worker node for an untranslatable AG card; with no `setBackendRows` ever called its `acquire` stays pending, but it is never rendered (WidgetCard shows `RawJsonView`) and is disposed on card removal (`backendRows.delete`, `:507`/`:758`). Avoiding it entirely would require the store to know the payload failed to translate, which it cannot; left as-is per minimal scope.
  - Decision (static groups on the worker path): no LocalTableRenderer change — `schemaColumns` (`LocalTableRenderer.tsx:177`) spreads the declared `TableColumn`, which carries `groupPath` after Task 4; the worker dataset's columns come from the carried translated spec via `acquire`.

- [ ] **Step 4: Run the three test files — expect PASS**, then `npm run typecheck`.

- [ ] **Step 5: Commit** `feat(aggrid): render AG Grid widgets as backend tables with a starting pivot`.

---

### Task 7: Whole-change verification

**Files:** none (verification only).

- [ ] **Step 1:** `npm run typecheck` — expect no errors.
- [ ] **Step 2:** `npm run lint` — expect clean.
- [ ] **Step 3:** `npm run test:run` — expect all JS tests pass.
- [ ] **Step 4:** `npm run pivot:test` — expect Rust + wire-codec pass.
- [ ] **Step 5: Commit** (if any lint/format fixes) `chore: verify ag-grid adapter change`.

---

### Task 8: Carry-forward checklist to later Home lines (planning only, no code here)

This change ships on **v5** and PRs into `release/v5`. It must be carried forward to each later line as a **port with its own test run** (re-apply by hand against that line's code; do **not** cherry-pick — line numbers, surrounding code, and the pivot contract differ per line). Later lines also have Rita/AI-library settings tabs and may have extra `formatterFn` copy sites, extra settings-bundle exclusion sets, and a different `CellFormat` wire path — re-run the "where does `formatterFn` travel?" and "where is `maxDecimalPlaces` wired?" sweeps on each line before porting.

- [ ] Port to `release/v6` — then run that line's `typecheck` / `lint` / JS tests / Rust+wire tests.
- [ ] Port to `release/v7` — then run that line's full test set.
- [ ] Port to `release/v8` — then run that line's full test set.
- [ ] Port to `release/v9` — then run that line's full test set.
- [ ] Port to `release/v10` — then run that line's full test set.
- [ ] Port to `main` — then run `main`'s full test set.

Each port re-verifies, per line: the `defaultCurrency` settings-bundle completeness check (`satisfies`), the `NATIVE_KEYS` account-sync round trip, the Rust `CellFormat` `deny_unknown_fields` field, and the renderer `formatCell` threading (that line may have more than the three v5 call sites).
