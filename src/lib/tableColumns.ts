// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { colorRules, type ColorRule } from "./columnRender";
import { moveBefore } from "./dragDrop";
import { columnsOf } from "./export";
import { cellFormat, type CellFormat } from "./format";
import { isRecord } from "./isRecord";
import { parseSparkline, type SparklineConfig } from "./sparkline";
import type { AggregationHint, ColumnSpec, PinSide, TableCardState, TableSpec } from "./types";

export { tableRows } from './tableRowValues';
export type { Row } from './tableRowValues';
import type { Row } from './tableRowValues';

/** Object.hasOwn, as everywhere a row is read by a computed key: it came from JSON.parse. */
export const read = (row: Row, field: string): unknown =>
  Object.hasOwn(row, field) ? row[field] : undefined;

/** The dataTransfer type a dragged header cell carries. */
export const COLUMN_DRAG_TYPE = "application/x-bdobb-column";

/**

 * A column's `renderFn: "cellOnClick"` with `actionType: "groupBy"`, already
 * validated. Clicking such a cell assigns the cell's value to `paramName`.
 *
 * `forceUpdate` also refetches the SOURCE table, which is the only thing that
 * refreshes it when its own effective params did not change. `valueField`
 * names a different row key to take the value from than the one the column
 * displays. One paramName only: the reference documents no more.
 */
export type CellClick = { paramName: string; forceUpdate: boolean; valueField?: string };

/**
 * A column's `renderFn: "hoverCard"`, already validated. The cell holds an
 * object; `cellField` names the key the cell displays, and `markdown` is a
 * template whose `{key}` placeholders are filled from that same object.
 */
export type HoverCard = { cellField: string; title?: string; markdown: string };

/**
 * Which band a range bar is colouring. Declared here rather than beside the
 * component that paints it, so this module keeps its no-imports-from-
 * components direction; RangeBar owns the gradients, this owns the name.
 */
export type RangePalette = "week52" | "day";

/**
 * A validated `renderFn: "rangeBar"`. `palette` matters because a row shows a
 * day range and a 52-week range side by side, and two identically coloured
 * bars read as one repeated column. `valueKey` is the ROW field marked on the
 * bar, never the column's own: a rangeBar column is presentation-only, and no
 * row carries a `day_range` field.
 */
export type RangeBarSpec = {
  lowKey: string;
  highKey: string;
  valueKey: string;
  palette: RangePalette;
};

/**
 * One rendered column: everything the spec says about it, already resolved,
 * plus the two defaults (its place in the order and whether it starts hidden)
 * that the card's persisted state may override.
 */
export type TableColumn = {
  hint?: AggregationHint;
  signed?: boolean;
  /** Opaque later-renderer metadata preserved/stripped by the maintained engine. */
  editable?: boolean;
  /** `renderFn: "logo"`: the column's own value is an image URL, and the cell is the image. */
  isLogo?: boolean;
  flash?: boolean;
  /** `renderFn: "rangeBar"` with both ends named. Absent renders plainly. */
  rangeBar?: RangeBarSpec;
  rangeMeter?: unknown;
  /**
   * `renderFnParams.percentKey`: a second row key shown in parentheses after
   * this column's own value, as a percentage of a fraction (0.034 -> 3.4%).
   */
  percentKey?: string;
  /** columnsDefs `align`: which edge the cell's content (and its header) sits against. */
  align?: "left" | "right" | "center";
  field: string;
  /** Static column-group headers, outermost first; a pivot split sets its own on PivotColumn. */
  groupPath?: string[];
  /** headerName ?? field, wrapped in the spec's prefix and suffix. */
  header: string;
  tooltip?: string;
  cellDataType?: ColumnSpec["cellDataType"];
  format?: CellFormat;
  /** Always an array, empty when the column names no renderFn. */
  renderFn: string[];
  /**
   * `renderFnParams.colorRules`, validated HERE — once per column rather than
   * once per cell, because cellVisual runs on every cell of every render.
   * Always an array, empty when the column declares no usable rule.
   */
  colorRules: ColorRule[];
  /**
   * `renderFnParams.colorValueKey`, when a non-empty string: colorRules test
   * that field of the row instead of the cell. showCellChange's own use of the
   * same key (cellChange below) is separate and unchanged.
   */
  colorValueKey?: string;
  /**
   * `renderFn: "showCellChange"`: flash the cell when its value changes,
   * coloured by the sign of `renderFnParams.colorValueKey`'s field. `enabled`
   * is false when the column set `enableCellChangeWs: false`. Absent when the
   * column names no showCellChange.
   */
  cellChange?: { colorValueKey?: string; enabled: boolean };
  /**
   * columnsDefs `sparkline`, resolved once here. When set and a cell is a
   * non-empty number array, TableRenderer draws a SparklineCell instead of text.
   */
  sparkline?: SparklineConfig;
  /**
   * `renderFn: "cellOnClick"`, validated HERE for the same reason colorRules
   * is: the body loop runs on every cell of every render. Absent when the
   * column declares no usable groupBy, and the column then renders plainly.
   */
  cellClick?: CellClick;
  /**
   * `renderFn: "cellOnClick"` with `actionType: "sendToAgent"`, validated HERE
   * for the same reason cellClick is. Absent when the column declares no
   * usable sendToAgent, and the column then renders plainly.
   */
  sendToAgent?: SendToAgent;
  /** `renderFn: "hoverCard"`, validated once per column like cellClick. */
  hoverCard?: HoverCard;
  pinned?: "left" | "right";
  /** columnsDefs `hide: true` — the default, before the card's own state. */
  hiddenByDefault: boolean;
  size?: number;
  minSize?: number;
  maxSize?: number;
};

/**
 * The `groupBy` cell click out of an opaque `renderFnParams`. Every one of
 * these checks must pass or the answer is `undefined` and the column renders
 * as a plain cell — a half-declared action would otherwise become a button
 * that does nothing when clicked, which is worse than no button at all.
 *
 * `forceUpdate` is read from a literal `true` only, and `valueField` only
 * from a non-empty string: the manifest is untrusted JSON, and coercing
 * `"true"` or `1` would refetch a table whose author never asked for it.
 *
 * The rest of renderFnParams stays opaque; hoverCard has its own reader
 * below, and colorValueKey is read in `declared`.
 */
export function cellClickOf(spec: ColumnSpec): CellClick | undefined {
  if (!spec.renderFn?.includes("cellOnClick")) return undefined;
  const params = spec.renderFnParams;
  if (!params || params.actionType !== "groupBy") return undefined;
  const g = params.groupBy;
  if (!isRecord(g)) return undefined;
  if (typeof g.paramName !== "string" || g.paramName === "") return undefined;

  const click: CellClick = { paramName: g.paramName, forceUpdate: g.forceUpdate === true };
  if (typeof g.valueField === "string" && g.valueField !== "") click.valueField = g.valueField;
  return click;
}

/** A `cellOnClick` column with `actionType: "sendToAgent"`: its row becomes a chat message. */
export type SendToAgent = { markdown: string; agentId?: string };

/**
 * Validated here, at the boundary, exactly as cellClickOf validates groupBy:
 * `markdown` must be a non-empty string and `agentId`, when present, a
 * string. Anything else leaves the column plain, logged once per column.
 */
export function sendToAgentOf(spec: ColumnSpec): SendToAgent | undefined {
  if (!spec.renderFn?.includes("cellOnClick")) return undefined;
  const params = spec.renderFnParams;
  if (!params || params.actionType !== "sendToAgent") return undefined;
  const raw = params.sendToAgent;
  const s = isRecord(raw) ? raw : null;
  if (!s || typeof s.markdown !== "string" || s.markdown === "" || (s.agentId !== undefined && typeof s.agentId !== "string")) {
    // Lazy: this module is in the table worker's import graph (localTableData),
    // and a static logger import would pull plugin-fs into the worker.
    void import("./logger")
      .then((m) => m.logOnce(`send-to-agent-malformed:${spec.field}`, `column ${spec.field}: sendToAgent needs a markdown string; rendered plainly`))
      .catch(() => {});
    return undefined;
  }
  return typeof s.agentId === "string" ? { markdown: s.markdown, agentId: s.agentId } : { markdown: s.markdown };
}

/**
 * The hover card out of an opaque `renderFnParams.hoverCard`. Without a
 * string `cellField` and `markdown` there is nothing to show in the cell or
 * on hover, so the column renders plainly.
 */
export function hoverCardOf(spec: ColumnSpec): HoverCard | undefined {
  if (!spec.renderFn?.includes("hoverCard")) return undefined;
  const h = spec.renderFnParams?.hoverCard;
  if (!isRecord(h)) return undefined;
  if (typeof h.cellField !== "string" || typeof h.markdown !== "string") return undefined;
  const card: HoverCard = { cellField: h.cellField, markdown: h.markdown };
  if (typeof h.title === "string") card.title = h.title;
  return card;
}

/** A field no columnsDefs entry declares. It still inherits the table default. */
function undeclared(field: string, spec: TableSpec | undefined): TableColumn {
  return {
    field,
    header: field,
    format: cellFormat(undefined, spec),
    renderFn: [],
    colorRules: [],
    hiddenByDefault: false,
  };
}

/** A non-empty string at `key` in an opaque renderFnParams, or undefined. */
function stringParam(params: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = params?.[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * `renderFn: "logo"` -- this column's own value is an image URL. No `urlKey`:
 * the column carries the URL itself. It is used verbatim and never derived
 * from the symbol (the logo CDN's filenames are case-inconsistent, `aapl.png`
 * but `MSFT.png`, so a derived one 404s).
 */
export function isLogoOf(spec: ColumnSpec): boolean {
  return spec.renderFn?.includes("logo") ?? false;
}

/**
 * The value a range bar marks when the column names no `valueKey`: the row's
 * `price`, the last-trade field both the stack's live-grid and the donor's
 * rows carry. openbb-docker v10.1.7's live-grid manifest declares its two
 * bars with `lowKey`/`highKey` only, so without a default those bars would
 * never draw (the donor's own client required valueKey). V10-P2.
 */
export const RANGE_BAR_DEFAULT_VALUE_KEY = "price";

/**
 * `renderFn: "rangeBar"` -- the row keys holding the range's ends. BOTH must
 * be present: a bar with one end is not a shorter bar, it is an undrawable
 * one, and answering undefined renders the column plainly instead. An
 * unknown palette falls back to week52 rather than failing the column.
 */
export function rangeBarOf(spec: ColumnSpec): RangeBarSpec | undefined {
  if (!spec.renderFn?.includes("rangeBar")) return undefined;
  const lowKey = stringParam(spec.renderFnParams, "lowKey");
  const highKey = stringParam(spec.renderFnParams, "highKey");
  if (lowKey === undefined || highKey === undefined) return undefined;
  const valueKey = stringParam(spec.renderFnParams, "valueKey") ?? RANGE_BAR_DEFAULT_VALUE_KEY;
  const palette: RangePalette = stringParam(spec.renderFnParams, "palette") === "day" ? "day" : "week52";
  return { lowKey, highKey, valueKey, palette };
}

/**
 * `renderFnParams.percentKey` -- deliberately NOT gated on a renderFn: it
 * decorates the column's own rendering rather than replacing it, which is
 * why `change` can be both `greenRed` and percent-suffixed at once.
 */
export function percentKeyOf(spec: ColumnSpec): string | undefined {
  return stringParam(spec.renderFnParams, "percentKey");
}

function declared(column: ColumnSpec, spec: TableSpec): TableColumn {
  const colorValueKey = column.renderFnParams?.colorValueKey;
  return {
    field: column.field,
    groupPath: column.groupPath,
    ...(column.signed ? { signed: true } : {}),
    header: `${column.prefix ?? ""}${column.headerName ?? column.field}${column.suffix ?? ""}`,
    tooltip: column.headerTooltip,
    cellDataType: column.cellDataType,
    format: cellFormat(column, spec),
    renderFn: column.renderFn ?? [],
    colorRules: colorRules(column.renderFnParams),
    colorValueKey: typeof colorValueKey === "string" && colorValueKey !== "" ? colorValueKey : undefined,
    cellChange: (column.renderFn ?? []).includes("showCellChange")
      ? {
          colorValueKey:
            typeof column.renderFnParams?.colorValueKey === "string"
              ? column.renderFnParams.colorValueKey
              : undefined,
          // enableCellChangeWs defaults to true; only an explicit false opts out.
          enabled: column.enableCellChangeWs !== false,
        }
      : undefined,
    sparkline: parseSparkline(column.sparkline),
    cellClick: cellClickOf(column),
    sendToAgent: sendToAgentOf(column),
    hoverCard: hoverCardOf(column),
    hint: column.aggregation,
    pinned: column.pinned,
    ...(column.align !== undefined ? { align: column.align } : {}),
    ...(isLogoOf(column) ? { isLogo: true } : {}),
    ...(rangeBarOf(column) !== undefined ? { rangeBar: rangeBarOf(column) } : {}),
    ...(percentKeyOf(column) !== undefined ? { percentKey: percentKeyOf(column) } : {}),
    hiddenByDefault: column.hide === true,
    size: column.width,
    minSize: column.minWidth,
    maxSize: column.maxWidth,
  };
}

/**
 * The column set, before any persisted state is applied.
 *
 * With NO spec this is exactly what the renderer did before columnsDefs was
 * parsed at all: the FIRST row's keys, in their own order. Deliberately not
 * the union of every row's keys — widening it would change what a widget
 * without columnsDefs renders, which the design forbids.
 *
 * With a spec: every declared field the payload actually carries, in
 * columnsDefs order, then every remaining field in first-seen order across
 * the whole payload (measured at 12 ms over 133k rows x 10 keys, and the
 * caller memoises on `rows`).
 */
export function tableColumns(rows: Row[], spec: TableSpec | undefined): TableColumn[] {
  if (!spec) return Object.keys(rows[0] ?? {}).map((field) => undeclared(field, undefined));

  const fields = columnsOf(rows).filter(field => field !== spec.rowFormatField);
  const present = new Set(fields);
  const taken = new Set<string>();
  const out: TableColumn[] = [];
  for (const column of spec.columns) {
    if (column.field === spec.rowFormatField) continue;
    if (taken.has(column.field)) continue;
    // A rangeBar column is presentation-only: its content comes from other
    // keys of the row (lowKey/highKey/valueKey), so no row carries its own
    // field, and the "does the payload have it" test would drop the column
    // the manifest asked for.
    // An empty response has no rows to infer a schema from. Its declared
    // columns still describe the table and its saved sort.
    if (rows.length > 0 && !present.has(column.field) && rangeBarOf(column) === undefined) continue;
    taken.add(column.field);
    out.push(declared(column, spec));
  }
  for (const field of fields) {
    if (taken.has(field)) continue;
    taken.add(field);
    out.push(undeclared(field, spec));
  }
  return out;
}

/**
 * The rendered order: the persisted order first, minus anything the payload no
 * longer carries, then every column it does not mention in spec order — so a
 * backend that adds a column does not hide it behind stale state.
 */
export function orderFields(columns: TableColumn[], persisted: string[] | undefined): string[] {
  const all = columns.map((c) => c.field);
  if (!persisted) return all;
  const known = new Set(all);
  const kept = persisted.filter((f) => known.has(f));
  const seen = new Set(kept);
  return [...kept, ...all.filter((f) => !seen.has(f))];
}

/**
 * Which columns are hidden. The card's own list wins outright once it exists —
 * an EMPTY list included, which is how a user un-hides a column the widget
 * ships with `hide: true`.
 */
export function hiddenFields(columns: TableColumn[], persisted: string[] | undefined): string[] {
  if (persisted) return persisted.filter((f) => columns.some((c) => c.field === f));
  return columns.filter((c) => c.hiddenByDefault).map((c) => c.field);
}

/**
 * A column's effective pin side: the card's own override when it has one,
 * otherwise the widget spec's. The ONE place either source is consulted, so
 * the header menu, the pinned groups, the drag rule and the card's Columns
 * list can never disagree about where a column sits.
 *
 * Object.hasOwn rather than `persisted?.[field] !== undefined`: this map comes
 * back from JSON.parse and therefore inherits Object.prototype, so a column
 * named "toString" or "constructor" would otherwise read a function as its
 * side. A `null` entry is the user unpinning a column the widget pins.
 */
export function effectivePinned(
  column: TableColumn,
  persisted: TableCardState["pinned"] | undefined,
): PinSide | undefined {
  if (persisted && Object.hasOwn(persisted, column.field)) {
    return persisted[column.field] ?? undefined;
  }
  return column.pinned;
}

/**
 * Pin `field` to `side`, or unpin it with `null`. Returns the next override
 * map AND the re-positioned order together, so one user action is one patch
 * and one dashboard write.
 *
 * The map never holds an entry that agrees with the widget's own default
 * (`undefined` from the backend and `null` from the user mean the same thing
 * here), and an empty map comes back as `undefined` so the key leaves the
 * card entirely rather than being written as `{}`.
 *
 * `order` is the current effective order (orderFields' output, hidden fields
 * included) and the returned order is the same set, with `field` moved to the
 * inner edge of its new group: pinned left, it lands after the last
 * effective-left column; pinned right, before the first effective-right one;
 * unpinned, directly after the left group, which is where the first unpinned
 * column sits. Those positions are computed against the OTHER columns'
 * effective sides under the NEXT map, not the spec's. Neither input is
 * mutated.
 */
/** A field's effective pinned side under `pinned`, or undefined for an unknown field. */
function sideOf(columns: TableColumn[], pinned: TableCardState["pinned"] | undefined, field: string) {
  const column = columns.find((c) => c.field === field);
  return column ? effectivePinned(column, pinned) : undefined;
}

export function setPinned(
  columns: TableColumn[],
  order: string[],
  persisted: TableCardState["pinned"] | undefined,
  field: string,
  side: PinSide | null,
): { pinned: Record<string, PinSide | null> | undefined; columnOrder: string[] } {
  const backend = columns.find((c) => c.field === field)?.pinned;
  const entries = Object.entries(persisted ?? {}).filter(([f]) => f !== field);
  if (side !== (backend ?? null)) entries.push([field, side]);
  // fromEntries, not `{ ...persisted, [field]: side }`: a field named
  // "__proto__" must land as an own data property, not on the prototype
  // setter, or its own pin would be invisible to every later read.
  const pinned = entries.length > 0 ? Object.fromEntries(entries) : undefined;

  const at = (f: string) => sideOf(columns, pinned, f);
  const rest = order.filter((f) => f !== field);
  let index = 0;
  if (side === "left") {
    rest.forEach((f, i) => {
      if (at(f) === "left") index = i + 1;
    });
  } else {
    const first = rest.findIndex((f) => (side === "right" ? at(f) === "right" : at(f) !== "left"));
    index = first === -1 ? rest.length : first;
  }
  return { pinned, columnOrder: [...rest.slice(0, index), field, ...rest.slice(index)] };
}

/**
 * A header dropped on another header. Returns the new order, or null when the
 * move is refused: a column may only move within its own effective pinned
 * group, and an unpinned one only among unpinned columns, because a drag must
 * never silently pin or unpin anything — that is the header menu's job. The
 * input array is never mutated.
 *
 * `persisted` is the card's pin overrides: the rule follows what the user can
 * SEE, so a column they unpinned drags among the unpinned ones even though
 * the widget spec still pins it.
 *
 * The dragged column takes the target's own index in the shortened array,
 * which is the standard list-reorder rule; `moveBefore` in dragDrop.ts spells
 * that rule out and is shared with the rail and the tab strip.
 */
export function moveColumn(
  order: string[],
  columns: TableColumn[],
  from: string,
  to: string,
  persisted?: TableCardState["pinned"],
): string[] | null {
  if (from === to) return null;
  if (!order.includes(from) || !order.includes(to)) return null;
  if (sideOf(columns, persisted, from) !== sideOf(columns, persisted, to)) return null;
  return moveBefore(order, order.indexOf(from), order.indexOf(to));
}
