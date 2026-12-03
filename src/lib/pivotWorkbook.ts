// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A report model as an Excel workbook whose first sheet is a native,
 * rearrangeable PivotTable over a Data sheet of the source rows.
 *
 * The pivot ships no cache records: `refreshOnLoad` has Excel build it from
 * the Data sheet on open, so nothing here computes a pivot result. What a
 * classic PivotTable cannot aggregate (median, unique count, first, last) goes
 * on a "Pivot formulas" sheet as one spilling PIVOTBY/GROUPBY formula over the
 * same Data cells. Anything with no Excel equivalent is named on the Notes
 * sheet rather than silently dropped.
 *
 * SheetJS Community writes no pivot parts, so the package is written here and
 * zipped with the CFB writer SheetJS already bundles.
 */

import type { AggName } from "./types";
import { dataIds } from "./tableModel/layoutValues";
import { measureLabel } from "./tableModel/measures";
import { temporalContext } from "./tableModel/totals";
import type { FormulaAst, TableModelV1 } from "./tableModel/types";
import type { DatasetColumn, DatasetRow } from "./widgetData/types";

export type PivotWorkbookInput = {
  /** Data sheet columns, as sourceRows (tableExecution/sourceExport.ts) lists them. */
  columns: DatasetColumn[];
  /** Source rows in received order. */
  rows: DatasetRow[];
  model: TableModelV1;
  /** The table has column filters or a search the Data sheet does not apply. */
  filtered?: boolean;
  /** The model warnings the table shows (approximate or incomplete periods, fiscal alignment); they describe the data, so they hold in Excel too. */
  warnings?: string[];
};

const NATIVE: Partial<Record<AggName, string>> = { sum: "sum", mean: "average", min: "min", max: "max", count: "count" };
type FormulaAgg = "median" | "uniqueCount" | "first" | "last";
const MAX_ROWS = 1_048_575; // Excel's sheet limit, less the header row

export type PivotPlan = {
  headers: string[];
  rowFields: number[];
  colFields: number[];
  pageFields: number[];
  dataFields: { col: number; name: string; subtotal: string }[];
  formulaFields: { col: number; name: string; aggregation: FormulaAgg }[];
  /** Column of the one report date, for first/last. */
  dateCol?: number;
  notes: string[];
};

/** Excel matches pivot field names without case, so headers are made unique that way. */
function uniqueHeaders(columns: DatasetColumn[]): string[] {
  const used = new Set<string>();
  return columns.map((c) => {
    const base = c.label.trim() || c.id;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function planPivot(input: Pick<PivotWorkbookInput, "columns" | "model" | "filtered" | "warnings">): PivotPlan {
  const { columns, model } = input;
  const headers = uniqueHeaders(columns);
  const colOf = new Map(columns.map((c, i) => [c.id, i]));
  const notes: string[] = [...new Set(input.warnings ?? [])];
  const categories = new Map(model.categories.map((c) => [c.id, c]));
  const onAxis = new Set<number>();
  const axis = (ids: string[], where: string): number[] => ids.flatMap((id) => {
    const category = categories.get(id);
    // A native category is its source column; any other has its own derived column.
    const col = category && colOf.get(category.transform === "native" && !category.legacyBucket ? category.sourceFieldId : category.id);
    if (col === undefined) { notes.push(`${where} "${category?.name ?? id}" has no column in the data and was left out.`); return []; }
    if (onAxis.has(col)) { notes.push(`"${headers[col]}" is used more than once in the layout; Excel allows a field in one place, so the ${where.toLowerCase()} copy was left out.`); return []; }
    onAxis.add(col);
    return [col];
  });
  const rowFields = axis(model.layout.rows, "Row group");
  const colFields = axis(model.layout.columns, "Column group");
  const page = model.layout.page;
  const pageFields = page ? axis([page.categoryId], "Page filter") : [];
  if (page?.memberKeys.length && pageFields.length) notes.push(`The page filter "${headers[pageFields[0]]}" is exported showing all members; choose the members in Excel.`);
  if (model.checklists.some((c) => c.memberKeys.length)) notes.push("Member checklists are not applied; every member is included.");
  if (model.resultFilters.length) notes.push("Result filters are not applied.");
  if (input.filtered) notes.push("The table's column filters and search are not applied; the Data sheet holds every source row.");

  const dateId = temporalContext(model).dateFieldId;
  const dateCol = dateId === undefined ? undefined : colOf.get(dateId);
  const measures = new Map(model.measures.map((m) => [m.id, m]));
  const taken = new Set(headers.map((h) => h.toLowerCase()));
  const dataFields: PivotPlan["dataFields"] = [];
  const formulaFields: PivotPlan["formulaFields"] = [];
  for (const id of dataIds(model)) {
    const measure = measures.get(id);
    if (!measure) { notes.push(`The aggregate formula "${model.formulas.find((f) => f.id === id)?.name ?? id}" has no Excel pivot equivalent and was left out.`); continue; }
    const col = colOf.get(measure.sourceFieldId);
    if (col === undefined) { notes.push(`The measure "${measure.customLabel ?? measure.sourceFieldId}" reads a column that is not in the data and was left out.`); continue; }
    let name = measureLabel(measure, headers[col], model.measures);
    // Excel refuses a value field named exactly like a source field or another value field.
    while (taken.has(name.toLowerCase())) name += " ";
    taken.add(name.toLowerCase());
    const fn = measure.aggregation;
    if (fn === undefined) notes.push(`The measure "${name.trim()}" has no aggregation and was left out.`);
    else if (NATIVE[fn]) dataFields.push({ col, name, subtotal: NATIVE[fn] });
    else if ((fn === "first" || fn === "last") && dateCol === undefined) notes.push(`"${name.trim()}" needs exactly one report date to order by and was left out.`);
    else formulaFields.push({ col, name, aggregation: fn as FormulaAgg });
  }
  return { headers, rowFields, colFields, pageFields, dataFields, formulaFields, dateCol, notes };
}

// ---- XML ----

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** Text as XML: the five entities, and no character XML 1.0 forbids. */
// eslint-disable-next-line no-control-regex
const esc = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function columnLetter(index: number): string {
  let out = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Serial days since 1899-12-30, in UTC so no timezone shifts the day (as toXlsx does, #28). */
function dateSerial(value: string): number | undefined {
  const m = ISO_DATE.exec(value);
  return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86_400_000 : undefined;
}

/** A cell's value part: raw, never display-formatted, exactly as the other exporters write it. */
function valueXml(value: unknown, date: boolean): { attrs: string; body: string } | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? { attrs: "", body: `<v>${value}</v>` } : null;
  if (typeof value === "boolean") return { attrs: ' t="b"', body: `<v>${value ? 1 : 0}</v>` };
  const serial = date && typeof value === "string" ? dateSerial(value) : undefined;
  if (serial !== undefined) return { attrs: ' s="1"', body: `<v>${serial}</v>` };
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return { attrs: ' t="inlineStr"', body: `<is><t xml:space="preserve">${esc(text)}</t></is>` };
}

/**
 * A source formula as an Excel formula for one row, or null when it uses
 * something Excel has no like-for-like form for (the cell then keeps the
 * engine's value only). `ref` answers a field or formula ID's cell.
 */
export function excelFormula(ast: FormulaAst, ref: (id: string) => string | undefined): string | null {
  const go = (node: FormulaAst): string | null => {
    switch (node.kind) {
      case "literal":
        return typeof node.value === "number" ? (Number.isFinite(node.value) ? String(node.value) : null)
          : typeof node.value === "boolean" ? (node.value ? "TRUE" : "FALSE")
          : typeof node.value === "string" ? `"${node.value.replace(/"/g, '""')}"` : null;
      case "reference": return node.target === "measure" ? null : ref(node.id) ?? null;
      case "unary": { const x = go(node.operand); return x === null ? null : `(${node.operator}${x})`; }
      case "binary": { const a = go(node.left), b = go(node.right); return a === null || b === null ? null : `(${a}${node.operator === "!=" ? "<>" : node.operator}${b})`; }
      case "call": {
        if (node.function !== "IF" && node.function !== "LN" && node.function !== "SQRT") return null;
        const args = node.args.map(go);
        return args.some((a) => a === null) ? null : `${node.function}(${args.join(",")})`;
      }
      case "member": return null;
    }
  };
  return go(ast);
}

function dataSheet(input: PivotWorkbookInput, headers: string[]): string {
  const { columns, rows, model } = input;
  const colOf = new Map(columns.map((c, i) => [c.id, i]));
  const isDate = columns.map((c) => c.dtype === "date" || c.dtype === "dateString");
  const formulas = new Map(model.formulas.filter((f) => f.scope === "source" && colOf.has(f.id)).map((f) => [colOf.get(f.id)!, f.ast]));
  const out = [`<row r="1">${headers.map((h, c) => `<c r="${columnLetter(c)}1" t="inlineStr"><is><t xml:space="preserve">${esc(h)}</t></is></c>`).join("")}</row>`];
  rows.forEach((row, i) => {
    const r = i + 2;
    const cells = columns.map((column, c) => {
      const value = valueXml(Object.hasOwn(row.values, column.id) ? row.values[column.id] : null, isDate[c]);
      const ast = formulas.get(c);
      const f = ast && excelFormula(ast, (id) => (colOf.has(id) ? `${columnLetter(colOf.get(id)!)}${r}` : undefined));
      if (!value && !f) return "";
      // A formula cell keeps the engine's value as its cached result; a string result is typed `str`.
      const attrs = f && value?.attrs === ' t="inlineStr"' ? ' t="str"' : value?.attrs ?? "";
      const body = f && value?.attrs === ' t="inlineStr"' ? `<v>${/<t[^>]*>(.*)<\/t>/s.exec(value.body)![1]}</v>` : value?.body ?? "";
      return `<c r="${columnLetter(c)}${r}"${attrs}>${f ? `<f>${esc(f)}</f>` : ""}${body}</c>`;
    });
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  return `${HEAD}<worksheet ${MAIN}><sheetData>${out.join("")}</sheetData></worksheet>`;
}

/** `firstRow` is the sheet row the pivot area starts on, below any notes written above it. */
function pivotParts(plan: PivotPlan, rowCount: number, subtotals: TableModelV1["subtotals"], firstRow: number): { cache: string; table: string } {
  const { headers, rowFields, colFields, pageFields, dataFields } = plan;
  const lastRef = `${columnLetter(headers.length - 1)}${rowCount + 1}`;
  const cache = `${HEAD}<pivotCacheDefinition ${MAIN} ${R} refreshOnLoad="1" saveData="0" refreshedBy="BDOBB" createdVersion="3" refreshedVersion="3" minRefreshableVersion="3" recordCount="0">`
    + `<cacheSource type="worksheet"><worksheetSource ref="A1:${lastRef}" sheet="Data"/></cacheSource>`
    + `<cacheFields count="${headers.length}">${headers.map((h) => `<cacheField name="${esc(h)}" numFmtId="0"><sharedItems/></cacheField>`).join("")}</cacheFields></pivotCacheDefinition>`;
  const axisOf = new Map<number, string>([...rowFields.map((c) => [c, "axisRow"] as const), ...colFields.map((c) => [c, "axisCol"] as const), ...pageFields.map((c) => [c, "axisPage"] as const)]);
  const isData = new Set(dataFields.map((d) => d.col));
  const fields = headers.map((_, c) => {
    const axis = axisOf.get(c);
    const data = isData.has(c) ? ' dataField="1"' : "";
    if (!axis) return `<pivotField${data} showAll="0"/>`;
    // Members are unknown until Excel reads the data; the one default item is replaced on refresh.
    // The default item IS the subtotal: Excel repairs a field that lists it with subtotals off.
    return `<pivotField axis="${axis}"${data} showAll="0" sortType="ascending"${subtotals.groups ? '><items count="1"><item t="default"/></items>' : ' defaultSubtotal="0">'}</pivotField>`;
  });
  // -2 is the Values pseudo-field: several value fields sit side by side under the column groups.
  const cols = [...colFields, ...(dataFields.length > 1 ? [-2] : [])];
  const list = (tag: string, xs: number[]) => (xs.length ? `<${tag} count="${xs.length}">${xs.map((x) => `<field x="${x}"/>`).join("")}</${tag}>` : "");
  // Excel puts the page filters above the table with one blank row between.
  const top = firstRow + (pageFields.length ? pageFields.length + 1 : 0);
  const totals = subtotals.grandTotal ? "" : ' rowGrandTotals="0" colGrandTotals="0"';
  const table = `${HEAD}<pivotTableDefinition ${MAIN} name="PivotTable1" cacheId="1" dataCaption="Values" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="1" updatedVersion="3" minRefreshableVersion="3" createdVersion="3" useAutoFormatting="1" itemPrintTitles="1" indent="0" outline="1" outlineData="1"${totals}>`
    + `<location ref="A${top}:C${top + 2}" firstHeaderRow="1" firstDataRow="${cols.length ? 2 : 1}" firstDataCol="1"${pageFields.length ? ` rowPageCount="${pageFields.length}" colPageCount="1"` : ""}/>`
    + `<pivotFields count="${fields.length}">${fields.join("")}</pivotFields>`
    + list("rowFields", rowFields) + list("colFields", cols)
    + (pageFields.length ? `<pageFields count="${pageFields.length}">${pageFields.map((c) => `<pageField fld="${c}" hier="-1"/>`).join("")}</pageFields>` : "")
    + (dataFields.length ? `<dataFields count="${dataFields.length}">${dataFields.map((d) => `<dataField name="${esc(d.name)}" fld="${d.col}" subtotal="${d.subtotal}"/>`).join("")}</dataFields>` : "")
    + `<pivotTableStyleInfo name="PivotStyleLight16" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/></pivotTableDefinition>`;
  return { cache, table };
}

/**
 * One spilling formula per measure. Each reads the Data sheet's cells, so it
 * recalculates when they change. Function names carry the prefixes Excel
 * stores for functions newer than the file format. Not one stacked formula:
 * Excel 16.115 returns blanks for first/last when several PIVOTBY calls share
 * a VSTACK, though each is correct on its own.
 */
export function pivotFormulas(plan: PivotPlan, rowCount: number, grandTotal: boolean): { title: string; formula: string }[] {
  if (rowCount === 0) return [];
  const range = (col: number, header: boolean) => `Data!$${columnLetter(col)}$${header ? 1 : 2}:$${columnLetter(col)}$${rowCount + 1}`;
  const blank = (x: string) => `_xlfn._xlws.FILTER(${x},${x}<>"")`;
  const body: Record<FormulaAgg, (x: string) => string> = {
    median: (x) => `IFERROR(MEDIAN(${x}),"")`,
    uniqueCount: (x) => `IFERROR(ROWS(_xlfn.UNIQUE(${blank(x)})),0)`,
    // XLOOKUP answers one cell. TAKE or a one-argument INDEX answers a 1x1 array, which PIVOTBY
    // refuses (#VALUE!) for any group of more than one row (Excel 16.115, entered as a spilling formula).
    first: (x) => `IFERROR(_xlfn.XLOOKUP(TRUE,${x}<>"",${x}),"")`,
    last: (x) => `IFERROR(_xlfn.XLOOKUP(TRUE,${x}<>"",${x},"",0,-1),"")`,
  };
  const total = grandTotal ? 1 : 0;
  return plan.formulaFields.map(({ col, name, aggregation }) => {
    // first/last read values in report-date order: every argument is sorted by
    // the date (a stable sort, so equal dates keep source order) and rows with
    // no date are filtered out. Sorted arrays carry no header row.
    const chrono = aggregation === "first" || aggregation === "last";
    const date = chrono ? range(plan.dateCol!, false) : "";
    const one = (c: number) => (chrono ? `_xlfn.SORTBY(${range(c, false)},${date})` : range(c, true));
    const many = (cs: number[]) => (cs.length === 1 ? one(cs[0]) : `_xlfn.HSTACK(${cs.map(one).join(",")})`);
    const fn = `_xlfn.LAMBDA(_xlpm.x,${body[aggregation]("_xlpm.x")})`;
    const headers = chrono ? 0 : 3;
    const filter = chrono ? `,,_xlfn.SORTBY(${date},${date})<>""` : "";
    const { rowFields: rows, colFields: cols } = plan;
    const formula = rows.length && cols.length ? `_xlfn.PIVOTBY(${many(rows)},${many(cols)},${one(col)},${fn},${headers},${total},,${total}${filter})`
      : rows.length ? `_xlfn.GROUPBY(${many(rows)},${one(col)},${fn},${headers},${total}${filter})`
      : cols.length ? `TRANSPOSE(_xlfn.GROUPBY(${many(cols)},${one(col)},${fn},${headers},${total}${filter}))`
      : body[aggregation](chrono ? `_xlfn.SORTBY(${range(col, false)},${date})` : range(col, false));
    return { title: name.trim(), formula };
  });
}

const rels = (items: [type: string, target: string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${target}"/>`).join("")}</Relationships>`;

const textSheet = (lines: string[]) => `${HEAD}<worksheet ${MAIN}><sheetData>${lines.map((line, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(line)}</t></is></c></row>`).join("")}</sheetData></worksheet>`;

/** Every part of the package by path. Pure, so the layout is testable without a zip. */
export function pivotWorkbookParts(input: PivotWorkbookInput): { parts: Record<string, string>; plan: PivotPlan } {
  if (input.rows.length > MAX_ROWS) throw new Error(`Excel holds at most ${MAX_ROWS.toLocaleString("en-US")} rows on a sheet; this table has ${input.rows.length.toLocaleString("en-US")}.`);
  const plan = planPivot(input);
  // What was left out heads the Pivot sheet, where it is seen; the pivot starts a blank row below it.
  const { cache, table } = pivotParts(plan, input.rows.length, input.model.subtotals, plan.notes.length ? plan.notes.length + 2 : 1);
  const formulas = pivotFormulas(plan, input.rows.length, input.model.subtotals.grandTotal);
  const formula = formulas.length > 0;
  const notes = [
    "Pivot: an Excel PivotTable built from the Data sheet when the workbook opens. Rearrange it from the PivotTable field list.",
    ...(formula ? ["Pivot formulas: aggregations an Excel PivotTable cannot do, as formulas over the Data sheet. Needs Excel for Microsoft 365."] : []),
    "Data: the source rows in the order they were received. After editing it, use Refresh on the PivotTable.",
    ...(input.model.formulas.some((f) => f.scope === "source") ? ["Formula columns on the Data sheet are recalculated by Excel's own rules: a blank input counts as zero and an error shows as an Excel error."] : []),
    ...plan.notes,
  ];
  // Pivot first, so the workbook opens on it; the raw rows are the next tab.
  const sheets = ["Pivot", "Data", ...(formula ? ["Pivot formulas"] : []), "Notes"];
  const id = (name: string) => sheets.indexOf(name) + 1;
  const sheetPath = (name: string) => `worksheets/sheet${id(name)}.xml`;
  const parts: Record<string, string> = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>`
      + sheets.map((s) => `<Override PartName="/xl/${sheetPath(s)}" ContentType="${CT}.worksheet+xml"/>`).join("")
      + `<Override PartName="/xl/pivotTables/pivotTable1.xml" ContentType="${CT}.pivotTable+xml"/><Override PartName="/xl/pivotCache/pivotCacheDefinition1.xml" ContentType="${CT}.pivotCacheDefinition+xml"/>`
      + (formula ? `<Override PartName="/xl/metadata.xml" ContentType="${CT}.sheetMetadata+xml"/>` : "") + "</Types>",
    "_rels/.rels": rels([["officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": `${HEAD}<workbook ${MAIN} ${R}><sheets>${sheets.map((s) => `<sheet name="${s}" sheetId="${id(s)}" r:id="rId${id(s)}"/>`).join("")}</sheets>`
      + `<pivotCaches><pivotCache cacheId="1" r:id="rId${sheets.length + 1}"/></pivotCaches></workbook>`,
    "xl/_rels/workbook.xml.rels": rels([...sheets.map((s): [string, string] => ["worksheet", sheetPath(s)]), ["pivotCacheDefinition", "pivotCache/pivotCacheDefinition1.xml"], ["styles", "styles.xml"], ...(formula ? [["sheetMetadata", "metadata.xml"] as [string, string]] : [])]),
    // Style 1 is the ISO date format the flat export uses for date columns; style 2 is the bold red of a note on the Pivot sheet.
    "xl/styles.xml": `${HEAD}<styleSheet ${MAIN}><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    [`xl/${sheetPath("Pivot")}`]: `${HEAD}<worksheet ${MAIN}><sheetData>${plan.notes.map((note, i) => `<row r="${i + 1}"><c r="A${i + 1}" s="2" t="inlineStr"><is><t xml:space="preserve">${esc(note)}</t></is></c></row>`).join("")}</sheetData></worksheet>`,
    [`xl/worksheets/_rels/sheet${id("Pivot")}.xml.rels`]: rels([["pivotTable", "../pivotTables/pivotTable1.xml"]]),
    "xl/pivotTables/pivotTable1.xml": table,
    "xl/pivotTables/_rels/pivotTable1.xml.rels": rels([["pivotCacheDefinition", "../pivotCache/pivotCacheDefinition1.xml"]]),
    "xl/pivotCache/pivotCacheDefinition1.xml": cache,
    [`xl/${sheetPath("Data")}`]: dataSheet(input, plan.headers),
    [`xl/${sheetPath("Notes")}`]: textSheet(notes),
  };
  if (formula) {
    // `cm="1"` with this metadata part is what marks the formula as a dynamic (spilling) array.
    // Blocks are stacked with room for today's groups: header rows, one row per distinct row group, a total.
    // shortcut: groups added to the Data sheet later can run into the next block (#SPILL!); move the block down.
    const ids = plan.rowFields.map((c) => input.columns[c].id);
    const height = new Set(input.rows.map((row) => JSON.stringify(ids.map((id) => row.values[id])))).size + 4;
    const cells = formulas.map(({ title, formula: f }, i) => {
      const r = 1 + i * (height + 3);
      return `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t xml:space="preserve">${esc(title)}</t></is></c></row><row r="${r + 1}"><c r="A${r + 1}" cm="1"><f t="array" ref="A${r + 1}">${esc(f)}</f></c></row>`;
    });
    parts[`xl/${sheetPath("Pivot formulas")}`] = `${HEAD}<worksheet ${MAIN}><sheetData>${cells.join("")}</sheetData></worksheet>`;
    parts["xl/metadata.xml"] = `${HEAD}<metadata ${MAIN} xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`;
  }
  return { parts, plan };
}

/** Lazy for the reason toXlsx is: SheetJS is its own chunk, fetched on the first Excel export. */
export async function toPivotXlsx(input: PivotWorkbookInput): Promise<Uint8Array> {
  const { parts } = pivotWorkbookParts(input);
  const { CFB } = await import("xlsx");
  const zip = CFB.utils.cfb_new();
  // cfb_new seeds an OLE marker entry that has no place in a zip package.
  CFB.utils.cfb_del(zip, "/\u0001Sh33tJ5");
  const encoder = new TextEncoder();
  for (const [path, xml] of Object.entries(parts)) CFB.utils.cfb_add(zip, `/${path}`, encoder.encode(xml));
  return new Uint8Array(CFB.write(zip, { fileType: "zip", type: "array" }) as ArrayBuffer);
}
