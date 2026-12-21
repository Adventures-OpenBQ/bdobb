// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Perspective's Superstore demo data, the pivot model every variant edits, and a
// small engine that renders it into the same row model as the app's shared
// Pivot presentation layer (src/lib/pivotPresentation/policy.ts).

export type Kind = "date" | "text" | "number";
export type Agg = "sum" | "mean" | "median" | "min" | "max" | "count" | "first" | "last";
export type Grain = "D" | "M" | "Q" | "Y";
export type Field = { id: string; label: string; kind: Kind; suggested?: Agg };
export type Group = { id: string; field: string; grain?: Grain; auto?: boolean };
export type Value = { id: string; field: string; agg: Agg | null; auto?: boolean };
export type Filter = { id: string; field: string; grain?: Grain; keep: string[] | null; page?: boolean };
/** A result filter: keep row groups at one level whose overall value passes a test (main's Result filters tab). */
export type GroupFilter = { id: string; level: number; value: string; op: ">" | "<"; n: number };
export type Model = { enabled: boolean; rows: Group[]; columns: Group[]; values: Value[]; filters: Filter[]; groupFilters: GroupFilter[]; grandTotal: boolean };

/** Suggestions stand in for provider hints; Superstore ships none of its own. */
export const FIELDS: Field[] = [
  { id: "Order Date", label: "Order Date", kind: "date" },
  { id: "Region", label: "Region", kind: "text" },
  { id: "State", label: "State", kind: "text" },
  { id: "Category", label: "Category", kind: "text" },
  { id: "Sub-Category", label: "Sub-Category", kind: "text" },
  { id: "Segment", label: "Segment", kind: "text" },
  { id: "Ship Mode", label: "Ship Mode", kind: "text" },
  { id: "Sales", label: "Sales", kind: "number", suggested: "sum" },
  { id: "Profit", label: "Profit", kind: "number", suggested: "sum" },
  { id: "Quantity", label: "Quantity", kind: "number", suggested: "sum" },
  { id: "Discount", label: "Discount", kind: "number", suggested: "mean" },
];
export const field = (id: string) => FIELDS.find(f => f.id === id)!;
export const AGG_LABEL: Record<Agg, string> = { sum: "Sum", mean: "Mean", median: "Median", min: "Min", max: "Max", count: "Count", first: "First", last: "Last" };
export const aggsFor = (id: string): Agg[] => (field(id).kind === "number" ? ["sum", "mean", "median", "min", "max", "count", "first", "last"] : ["count", "first", "last"]);
export const GRAIN_LABEL: Record<Grain, string> = { D: "Day", M: "Month", Q: "Quarter", Y: "Year" };
export const GRAINS: Grain[] = ["D", "M", "Q", "Y"];

// ---- data -----------------------------------------------------------------
type Raw = { rows: number; columns: Record<string, string[] | number[] | { dict: string[]; idx: number[] }> };
export type Data = { n: number; get: (fieldId: string, i: number) => string | number };
export let DATA: Data = { n: 0, get: () => "" };
export async function loadData(): Promise<void> {
  const raw: Raw = await (await fetch("./superstore.json")).json();
  const cols = raw.columns;
  DATA = { n: raw.rows, get: (f, i) => { const c = cols[f]; return Array.isArray(c) ? c[i] : c.dict[c.idx[i]]; } };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function member(fieldId: string, i: number, grain?: Grain): { key: string; label: string } {
  const v = String(DATA.get(fieldId, i));
  if (field(fieldId).kind !== "date") return { key: v, label: v };
  const [y, m] = v.split("-").map(Number);
  if (grain === "Y") return { key: `${y}`, label: `${y}` };
  if (grain === "Q") { const q = Math.ceil(m / 3); return { key: `${y}-Q${q}`, label: `${y} Q${q}` }; }
  if (grain === "M") return { key: v.slice(0, 7), label: `${MONTHS[m - 1]} ${y}` };
  return { key: v, label: v };
}
const memberCache = new Map<string, { key: string; label: string }[]>();
export function members(fieldId: string, grain?: Grain) {
  const ck = `${fieldId}|${grain ?? ""}`;
  if (!memberCache.has(ck)) {
    const seen = new Map<string, string>();
    for (let i = 0; i < DATA.n; i++) { const m = member(fieldId, i, grain); seen.set(m.key, m.label); }
    memberCache.set(ck, [...seen].sort((a, b) => a[0].localeCompare(b[0])).map(([key, label]) => ({ key, label })));
  }
  return memberCache.get(ck)!;
}

// ---- presentation (mirrors src/lib/pivotPresentation/policy.ts) -----------
export type Style = { collapsible: boolean; indent: boolean; bold: boolean; keepTotals: boolean; lines: "none" | "sections" | "all" };
export type Role = "group" | "detail" | "subtotal" | "total" | "grand";
export const statementStyle: Style = { collapsible: true, indent: true, bold: true, keepTotals: true, lines: "sections" };
/** card.ts: legacyStatementStyle, re-exported by PresentationPanel as plainPivot. */
export const plainPivot: Style = { ...statementStyle, lines: "all", keepTotals: false };
export const sameStyle = (a: Style, b: Style) => (Object.keys(a) as (keyof Style)[]).every(k => a[k] === b[k]);
export const presetOf = (s: Style) => (sameStyle(s, plainPivot) ? "plain" : sameStyle(s, statementStyle) ? "statement" : "custom");
export type Cell = number | null | "blank" | string;
export type TreeRow = { key: string; parents: string[]; role: Role; depth: number; label: string; cells: Cell[] };
export function visible(r: TreeRow, closed: ReadonlySet<string>, s: Style): boolean {
  if (!s.collapsible) return true;
  for (const [d, k] of r.parents.entries()) if (closed.has(k)) return d === r.parents.length - 1 && s.keepTotals && (r.role === "subtotal" || r.role === "total");
  return true;
}

// ---- engine ----------------------------------------------------------------
type Acc = { sum: number; n: number; min: number; max: number; first: number; last: number; all?: number[] };
const acc = (): Acc => ({ sum: 0, n: 0, min: Infinity, max: -Infinity, first: NaN, last: NaN });
function push(a: Acc, v: number, keepAll: boolean) {
  a.sum += v; a.n++; if (v < a.min) a.min = v; if (v > a.max) a.max = v; if (a.n === 1) a.first = v; a.last = v;
  if (keepAll) (a.all ??= []).push(v);
}
function read(a: Acc | undefined, agg: Agg): number | null {
  if (!a || !a.n) return null;
  switch (agg) {
    case "sum": return a.sum; case "mean": return a.sum / a.n; case "count": return a.n;
    case "min": return a.min; case "max": return a.max; case "first": return a.first; case "last": return a.last;
    case "median": { const s = [...a.all!].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
  }
}
export const valueLabel = (v: Value) => (v.agg ? `${AGG_LABEL[v.agg]} of ${v.field}` : v.field);
export const groupLabel = (g: { field: string; grain?: Grain }) => (field(g.field).kind === "date" ? `${g.field} · ${GRAIN_LABEL[g.grain ?? "D"]}` : g.field);

export type Header = { levels: { label: string; span: number }[][]; leafCount: number };
export type Result =
  | { kind: "flat"; headers: string[]; rows: Cell[][]; total: number; shown: number }
  | { kind: "tree"; rowHead: string; header: Header; rows: TreeRow[]; pending: number; total: number; grouped: boolean };

export function compute(m: Model): Result {
  const keep: number[] = [];
  const filters = m.filters.filter(f => f.keep !== null).map(f => ({ ...f, set: new Set(f.keep) }));
  for (let i = 0; i < DATA.n; i++) if (filters.every(f => f.set.has(member(f.field, i, f.grain).key))) keep.push(i);
  if (!m.enabled || m.rows.length + m.columns.length === 0) {
    return { kind: "flat", headers: FIELDS.map(f => f.label), rows: keep.slice(0, 80).map(i => FIELDS.map(f => DATA.get(f.id, i))), total: keep.length, shown: Math.min(80, keep.length) };
  }
  const vals = m.values; const keepAll = vals.some(v => v.agg === "median");
  const cols = new Map<string, string[]>(); // colKey -> labels per level
  const nodes = new Map<string, { labels: string[]; path: string[]; cells: Map<string, Acc[]> }>();
  const touch = (path: string[], labels: string[]) => {
    const k = JSON.stringify(path);
    if (!nodes.has(k)) nodes.set(k, { labels, path, cells: new Map() });
    return nodes.get(k)!;
  };
  for (const i of keep) {
    const rk = m.rows.map(g => member(g.field, i, g.grain)); const ck = m.columns.map(g => member(g.field, i, g.grain));
    const cKey = ck.map(c => c.key).join("\u0001"); if (!cols.has(cKey)) cols.set(cKey, ck.map(c => c.label));
    const nums = vals.map(v => (field(v.field).kind === "number" ? Number(DATA.get(v.field, i)) : 1));
    for (let d = 0; d <= rk.length; d++) {
      const node = touch(rk.slice(0, d).map(r => r.key), rk.slice(0, d).map(r => r.label));
      let a = node.cells.get(cKey); if (!a) { a = vals.map(acc); node.cells.set(cKey, a); }
      nums.forEach((x, j) => push(a![j], x, keepAll));
      let all = node.cells.get("*"); if (!all) { all = vals.map(acc); node.cells.set("*", all); }
      nums.forEach((x, j) => push(all![j], x, keepAll));
    }
  }
  const colKeys = [...cols.keys()].sort();
  // Header: one row per column level, then value names when they disambiguate.
  const levels: { label: string; span: number }[][] = [];
  const per = Math.max(vals.length, 1);
  for (let l = 0; l < m.columns.length; l++) {
    const row: { label: string; span: number }[] = [];
    colKeys.forEach((ck, idx) => {
      const prefix = colKeys[idx].split("\u0001").slice(0, l + 1).join("\u0001");
      const prev = idx > 0 ? colKeys[idx - 1].split("\u0001").slice(0, l + 1).join("\u0001") : null;
      if (prefix === prev) row[row.length - 1].span += per; else row.push({ label: cols.get(ck)![l], span: per });
    });
    levels.push(row);
  }
  if (vals.length > 1 || m.columns.length === 0 || vals.length === 1) levels.push(colKeys.flatMap(() => vals.map(v => ({ label: valueLabel(v), span: 1 }))));
  const cellsOf = (n: { cells: Map<string, Acc[]> }): Cell[] => colKeys.flatMap(ck => vals.map((v, j) => (v.agg === null ? "blank" : read(n.cells.get(ck)?.[j], v.agg))));
  // Depth-first: a group heading carries its own aggregate cells (no separate total row is invented).
  // Result filters: drop a group (and everything under it) when its overall value fails the test.
  const tests = (m.groupFilters ?? []).map(g => ({ ...g, j: vals.findIndex(v => v.id === g.value) })).filter(g => g.j >= 0 && vals[g.j].agg && g.level < m.rows.length);
  const fails = (n: { path: string[] }) => tests.some(t => {
    if (n.path.length <= t.level) return false;
    const anc = nodes.get(JSON.stringify(n.path.slice(0, t.level + 1))); const x = anc ? read(anc.cells.get("*")?.[t.j], vals[t.j].agg!) : null;
    return typeof x !== "number" || (t.op === ">" ? !(x > t.n) : !(x < t.n));
  });
  const sorted = [...nodes.values()].filter(n => n.path.length > 0 && !fails(n)).sort((a, b) => {
    const n = Math.min(a.path.length, b.path.length);
    for (let i = 0; i < n; i++) { const c = a.path[i].localeCompare(b.path[i]); if (c) return c; }
    return a.path.length - b.path.length;
  });
  const rows: TreeRow[] = sorted.map(n => ({
    key: JSON.stringify(n.path), parents: n.path.slice(0, -1).map((_, i) => JSON.stringify(n.path.slice(0, i + 1))),
    role: n.path.length < m.rows.length ? "group" : "detail", depth: n.path.length - 1, label: n.labels[n.labels.length - 1], cells: cellsOf(n),
  }));
  if (m.grandTotal || m.rows.length === 0) rows.push({ key: "grand", parents: [], role: "grand", depth: 0, label: m.rows.length ? "Grand total" : "Total", cells: cellsOf(nodes.get("[]")!) });
  return { kind: "tree", rowHead: m.rows.map(groupLabel).join(" › "), header: { levels, leafCount: colKeys.length * vals.length }, rows, pending: vals.filter(v => v.agg === null).length, total: keep.length, grouped: m.rows.length > 1 };
}

// ---- the statement card ------------------------------------------------------
/** A Statement template over the same orders: authored sections, details and tagged totals,
 *  fiscal columns latest first. The template is illustrative; the figures are computed. */
export function statementRows(): { header: Header; rows: TreeRow[] } {
  const years = ["2017", "2016", "2015", "2014"]; const cats = ["Furniture", "Office Supplies", "Technology"];
  const tot = new Map<string, number>();
  for (let i = 0; i < DATA.n; i++) {
    const y = String(DATA.get("Order Date", i)).slice(0, 4); const c = String(DATA.get("Category", i));
    for (const f of ["Sales", "Profit", "Quantity"]) { const k = `${f}|${c}|${y}`; tot.set(k, (tot.get(k) ?? 0) + Number(DATA.get(f, i))); }
  }
  const line = (f: string, c: string | null) => years.map(y => (c ? tot.get(`${f}|${c}|${y}`) ?? 0 : cats.reduce((s, cc) => s + (tot.get(`${f}|${cc}|${y}`) ?? 0), 0)));
  const rows: TreeRow[] = [];
  const section = (id: string, name: string, f: string, total: string) => {
    rows.push({ key: id, parents: [], role: "group", depth: 0, label: name, cells: years.map(() => "") });
    for (const c of cats) rows.push({ key: `${id}:${c}`, parents: [id], role: "detail", depth: 1, label: c, cells: line(f, c) });
    rows.push({ key: `${id}:total`, parents: [id], role: "total", depth: 1, label: total, cells: line(f, null) });
  };
  section("sales", "Sales", "Sales", "Total sales"); section("profit", "Profit", "Profit", "Total profit"); section("units", "Units", "Quantity", "Total units");
  const s = line("Sales", null), p = line("Profit", null);
  rows.push({ key: "margin", parents: [], role: "grand", depth: 0, label: "Profit margin %", cells: s.map((x, i) => (p[i] / x) * 100) });
  return { header: { levels: [years.map(y => ({ label: `FY${y}`, span: 1 }))], leafCount: 4 }, rows };
}
export const STATEMENT_SECTIONS = ["Sales", "Profit", "Units", "Profit margin %"];

// ---- task and smart defaults ------------------------------------------------------
export const EMPTY: Model = { enabled: true, rows: [], columns: [], values: [], filters: [], groupFilters: [], grandTotal: false };
let n = 0; export const uid = () => `n${++n}`;
/** Perspective's own Superstore "Sales Report" layout (texodus gist, layout.json). */
export const TASK = "Perspective's Sales Report: Region › State by Category › Sub-Category, Sum of Sales and Sum of Profit";
export function taskChecks(m: Model, style: Style) {
  const has = (list: Group[], a: string, b: string) => list.findIndex(g => g.field === a) === 0 && list.findIndex(g => g.field === b) === 1;
  return [
    { label: "Rows: Region › State", ok: has(m.rows, "Region", "State") },
    { label: "Columns: Category › Sub-Category", ok: has(m.columns, "Category", "Sub-Category") },
    { label: "Sum of Sales", ok: m.values.some(v => v.field === "Sales" && v.agg === "sum") },
    { label: "Sum of Profit", ok: m.values.some(v => v.field === "Profit" && v.agg === "sum") },
    { label: "Pivot is showing", ok: m.enabled && m.rows.length + m.columns.length > 0 },
    { label: "Statement preset (styles regions as sections)", ok: sameStyle(style, statementStyle), bonus: true },
  ];
}
export const STARTERS: { label: string; model: () => Model; style?: Style }[] = [
  { label: "Sales Report (Perspective)", model: () => ({ ...EMPTY, rows: [{ id: uid(), field: "Region" }, { id: uid(), field: "State" }], columns: [{ id: uid(), field: "Category" }, { id: uid(), field: "Sub-Category" }], values: [{ id: uid(), field: "Sales", agg: "sum", auto: true }, { id: uid(), field: "Profit", agg: "sum", auto: true }] }) },
  { label: "Profit by Region × Year", model: () => ({ ...EMPTY, rows: [{ id: uid(), field: "Region" }], columns: [{ id: uid(), field: "Order Date", grain: "Y", auto: true }], values: [{ id: uid(), field: "Profit", agg: "sum", auto: true }] }) },
  { label: "Category statement style", model: () => ({ ...EMPTY, grandTotal: true, rows: [{ id: uid(), field: "Category" }, { id: uid(), field: "Sub-Category" }], columns: [{ id: uid(), field: "Order Date", grain: "Y", auto: true }], values: [{ id: uid(), field: "Sales", agg: "sum", auto: true }] }), style: statementStyle },
];
export type Zone = "rows" | "columns" | "values" | "filters";
export function obviousZone(id: string): Exclude<Zone, "filters"> { const k = field(id).kind; return k === "number" ? "values" : k === "date" ? "columns" : "rows"; }
/** Simplified drop rule: suggestion applied and marked, dates at Year, pivot switched on. */
export function addSmart(m: Model, id: string, zone: Zone, at?: number): Model {
  const f = field(id);
  const ins = <T,>(list: T[], item: T) => { const x = [...list]; x.splice(at ?? x.length, 0, item); return x; };
  if (zone === "values") return { ...m, enabled: true, values: ins(m.values, { id: uid(), field: id, agg: f.suggested ?? (f.kind === "number" ? null : "count"), auto: true }) };
  if (zone === "filters") return m.filters.some(x => x.field === id) ? m : { ...m, filters: [...m.filters, { id: uid(), field: id, keep: null, grain: f.kind === "date" ? "Y" : undefined }] };
  const g: Group = { id: uid(), field: id, grain: f.kind === "date" ? "Y" : undefined, auto: f.kind === "date" };
  const base = { ...m, enabled: true, rows: m.rows.filter(x => x.field !== id), columns: m.columns.filter(x => x.field !== id) };
  return { ...base, [zone]: ins(base[zone], g) };
}
export function moveGroup(m: Model, id: string, zone: Zone, at?: number): Model {
  const g = [...m.rows, ...m.columns].find(x => x.id === id); if (!g) return m;
  const base = { ...m, rows: m.rows.filter(x => x.id !== id), columns: m.columns.filter(x => x.id !== id) };
  if (zone === "rows" || zone === "columns") { const l = [...base[zone]]; l.splice(at ?? l.length, 0, g); return { ...base, enabled: true, [zone]: l }; }
  if (zone === "filters") return addSmart(base, g.field, "filters");
  return addSmart(base, g.field, "values");
}
export const fmt = (v: Cell) => (v === "blank" || v === "" ? "" : v === null ? "—" : typeof v === "string" ? v : Math.abs(v) >= 1000 || Number.isInteger(v) ? Math.round(v).toLocaleString("en-US") : v.toFixed(2));
