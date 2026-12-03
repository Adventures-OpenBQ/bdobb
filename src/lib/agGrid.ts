// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { asRecord, isRecord, str } from "./isRecord";
import type { ColumnSpec, PivotConfig, TableSort, TableSpec } from "./types";
import { CELL_DATA_TYPES, toPivot } from "./widgetsJson";

/**
 * Translates an AG Grid widget response (the FINOS `aggrid-table` and openbq
 * `bq-ag-grid` shapes) into BDOBB rows, a `TableSpec`, a starting `PivotConfig`
 * and initial sort, in the style of `vegaLiteToPlotly` (`src/lib/vegaLite.ts`):
 * data in, native table parts out, or `null` for a shape it cannot map (the
 * caller then falls back to `RawJsonView`). No AG Grid dependency, and AG's
 * `valueFormatter`/`valueGetter`/`cellRenderer` JavaScript strings are dropped,
 * never run.
 *
 * Upstream `grid.js normalizeData` is not vendored in this repo, so the four
 * response shapes (grid object, records list, pandas split, column dict) are
 * implemented here from the spec. Reads use `Object.hasOwn`/`Object.fromEntries`
 * so a field named `__proto__`/`toString` lands as an own property and is never
 * read from the prototype, exactly as `toColumnSpec`/`toPivot` do.
 */

type Row = Record<string, unknown>;

export type AgGridTable = {
  rows: Row[];
  table?: TableSpec;
  pivot?: PivotConfig;
  sorting?: TableSort[];
  rowIdColumn?: string;
};

/** AG cellDataType aliases that are not already one of the six BDOBB names. */
const AG_CELL_ALIAS: Record<string, NonNullable<ColumnSpec["cellDataType"]>> = {
  dateTime: "date",
  dateTimeString: "date",
  bigint: "number",
};

type Normalized = { columnDefs?: unknown[]; rowData: Row[]; gridOptions?: Record<string, unknown> };

/** An array of records, or null if any element is not a record (never a silent drop). */
function asRows(arr: unknown[]): Row[] | null {
  const out: Row[] = [];
  for (const x of arr) {
    if (!isRecord(x)) return null;
    out.push(x);
  }
  return out;
}

/**
 * Resolve the response into `{ columnDefs?, rowData, gridOptions? }`, or null
 * when it matches none of the four shapes. A grid object's columnDefs and
 * gridOptions override the declared ones (undefined here means "keep declared").
 */
function normalize(data: unknown): Normalized | null {
  // Grid object: either columnDefs or rowData being an array is enough.
  if (isRecord(data) && (Array.isArray(data.columnDefs) || Array.isArray(data.rowData))) {
    let rowData: Row[] = [];
    if (Array.isArray(data.rowData)) {
      const r = asRows(data.rowData);
      if (r === null) return null;
      rowData = r;
    }
    return {
      columnDefs: Array.isArray(data.columnDefs) ? data.columnDefs : undefined,
      rowData,
      gridOptions: asRecord(data.gridOptions),
    };
  }

  // Bare records list.
  if (Array.isArray(data)) {
    const r = asRows(data);
    return r === null ? null : { rowData: r };
  }

  // Pandas split: { columns: [...], data: [[...], ...] }.
  if (isRecord(data) && Array.isArray(data.columns) && Array.isArray(data.data)) {
    const cols = data.columns;
    const rows: Row[] = [];
    for (const rec of data.data) {
      if (!Array.isArray(rec) || rec.length !== cols.length) return null;
      rows.push(Object.fromEntries(cols.map((c, i) => [String(c), rec[i]])));
    }
    return { rowData: rows };
  }

  // Dict of columns, bare or wrapped under `data`. Only array-valued entries
  // are columns; they must share one length (else the shape is malformed).
  if (isRecord(data)) {
    const dict = isRecord(data.data) ? data.data : data;
    const entries = Object.entries(dict).filter((e): e is [string, unknown[]] => Array.isArray(e[1]));
    if (entries.length === 0) return null;
    const len = entries[0][1].length;
    if (entries.some(([, v]) => v.length !== len)) return null;
    const rows: Row[] = [];
    for (let i = 0; i < len; i++) rows.push(Object.fromEntries(entries.map(([k, v]) => [k, v[i]])));
    return { rowData: rows };
  }

  return null;
}

type Leaf = { leaf: Record<string, unknown>; groupPath: string[] };

/** Flatten columnDefs, resolving `children` groups; each leaf carries its enclosing headerNames. */
function flattenLeaves(defs: unknown[], path: string[]): Leaf[] {
  const out: Leaf[] = [];
  for (const d of defs) {
    const def = asRecord(d);
    if (!def) continue;
    if (Array.isArray(def.children)) {
      const name = str(def.headerName);
      out.push(...flattenLeaves(def.children, name !== undefined ? [...path, name] : path));
    } else {
      out.push({ leaf: def, groupPath: path });
    }
  }
  return out;
}

const INT_0_20 = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 20 ? v : undefined;

/** The AG `type` as a list of strings (it may be a bare string or an array). */
function typeList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === "string") : [];
}

function cellDataType(value: unknown): ColumnSpec["cellDataType"] | undefined {
  if (typeof value !== "string") return undefined;
  if (CELL_DATA_TYPES.has(value)) return value as ColumnSpec["cellDataType"];
  return Object.hasOwn(AG_CELL_ALIAS, value) ? AG_CELL_ALIAS[value] : undefined;
}

/** Apply a `bq-ag-grid` `valueFormat` to the column; anything unrecognised is dropped. */
function applyValueFormat(col: ColumnSpec, value: unknown): void {
  const vf = asRecord(value);
  const kind = str(vf?.type);
  if (kind === "percent") {
    col.formatterFn = "normalizedPercent";
  } else if (kind === "currency") {
    col.formatterFn = "currency";
    const iso = str(vf?.currency);
    if (iso !== undefined) col.currency = iso;
  } else if (kind === "decimal" || kind === "decimals") {
    const places = INT_0_20(vf?.decimals) ?? INT_0_20(vf?.decimal);
    if (places !== undefined) col.decimalPlaces = places;
  }
}

/** Map one AG leaf (already merged under defaultColDef) to a ColumnSpec. */
function toColumn(field: string, c: Record<string, unknown>, groupPath: string[]): ColumnSpec {
  const col: ColumnSpec = { field };
  const headerName = str(c.headerName);
  if (headerName !== undefined) col.headerName = headerName;
  const headerTooltip = str(c.headerTooltip);
  if (headerTooltip !== undefined) col.headerTooltip = headerTooltip;
  if (typeof c.hide === "boolean") col.hide = c.hide;
  if (c.pinned === "left" || c.pinned === "right") col.pinned = c.pinned;
  if (typeof c.width === "number" && Number.isFinite(c.width)) col.width = c.width;
  if (typeof c.minWidth === "number" && Number.isFinite(c.minWidth)) col.minWidth = c.minWidth;
  if (typeof c.maxWidth === "number" && Number.isFinite(c.maxWidth)) col.maxWidth = c.maxWidth;
  const cdt = cellDataType(c.cellDataType);
  if (cdt !== undefined) col.cellDataType = cdt;
  if (typeList(c.type).includes("numericColumn")) col.align = "right";
  if (typeof c.enableCellChangeFlash === "boolean") col.enableCellChangeWs = c.enableCellChangeFlash;
  applyValueFormat(col, c.valueFormat);
  if (groupPath.length > 0) col.groupPath = groupPath;
  // Upstream names an unlabelled column by its field with the first letter upper-cased.
  if (col.headerName === undefined) col.headerName = field.charAt(0).toUpperCase() + field.slice(1);
  return col;
}

const BIG = Number.MAX_SAFE_INTEGER;
const orderIndex = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : BIG);

/** avg → mean; any other string is passed through for `toPivot` to validate against AGG_NAMES. */
function aggName(value: unknown): string | undefined {
  const s = str(value);
  if (s === undefined) return undefined;
  return s === "avg" ? "mean" : s;
}

export function agGridToTable(data: unknown, widgetData?: unknown): AgGridTable | null {
  const declared = asRecord(asRecord(widgetData)?.["bq-ag-grid"]);
  let columnDefs: unknown[] | undefined = Array.isArray(declared?.columnDefs) ? declared.columnDefs : undefined;
  let gridOptions = asRecord(declared?.gridOptions);

  const norm = normalize(data);
  if (norm === null) return null;
  if (norm.columnDefs !== undefined) columnDefs = norm.columnDefs;
  if (norm.gridOptions !== undefined) gridOptions = norm.gridOptions;
  const rows = norm.rowData;

  const defaultColDef = asRecord(gridOptions?.defaultColDef) ?? {};
  const leaves = columnDefs ? flattenLeaves(columnDefs, []) : [];

  const columns: ColumnSpec[] = [];
  const sorts: { id: string; desc: boolean; at: number }[] = [];
  const grouping: { field: string; at: number }[] = [];
  const split: { field: string; at: number }[] = [];
  const aggEntries: [string, string][] = [];

  for (const { leaf, groupPath } of leaves) {
    const merged = { ...defaultColDef, ...leaf };
    const field = str(merged.field);
    if (field === undefined) continue;
    columns.push(toColumn(field, merged, groupPath));

    if (merged.sort === "asc" || merged.sort === "desc") {
      sorts.push({ id: field, desc: merged.sort === "desc", at: orderIndex(merged.sortIndex) });
    }
    if (merged.rowGroup === true || typeof merged.rowGroupIndex === "number") {
      grouping.push({ field, at: orderIndex(merged.rowGroupIndex) });
    }
    if (merged.pivot === true || typeof merged.pivotIndex === "number") {
      split.push({ field, at: orderIndex(merged.pivotIndex) });
    }
    const agg = aggName(merged.aggFunc);
    if (agg !== undefined) aggEntries.push([field, agg]);
  }

  if (rows.length === 0 && columns.length === 0) return null;

  // Build the pivot through toPivot, so its validation (dedup across
  // grouping/split, AGG_NAMES check, "nothing to group/split ⇒ undefined") is
  // reused rather than duplicated. avg→mean is applied above.
  const rawPivot: Record<string, unknown> = {
    grouping: grouping.sort((a, b) => a.at - b.at).map((g) => g.field),
    split: split.sort((a, b) => a.at - b.at).map((s) => s.field),
  };
  if (aggEntries.length > 0) rawPivot.aggregationFns = Object.fromEntries(aggEntries);
  if (typeof gridOptions?.pivotMode === "boolean") rawPivot.enabled = gridOptions.pivotMode;
  const pivot = toPivot({ table: { pivot: rawPivot } });

  const sorting = sorts.length > 0
    ? sorts.sort((a, b) => a.at - b.at).map(({ id, desc }): TableSort => ({ id, desc }))
    : undefined;

  const rowIdColumn = rows.length > 0 && rows.every((r) => Object.hasOwn(r, "id")) ? "id" : undefined;

  const result: AgGridTable = { rows };
  if (columns.length > 0) result.table = { columns };
  if (pivot) result.pivot = pivot;
  if (sorting) result.sorting = sorting;
  if (rowIdColumn) result.rowIdColumn = rowIdColumn;
  return result;
}
