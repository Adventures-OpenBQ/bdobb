// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { CFB } from "xlsx";
import { columnLetter, excelFormula, pivotFormulas, pivotWorkbookParts, planPivot, toPivotXlsx } from "./pivotWorkbook";
import { sourceRows } from "./tableExecution/sourceExport";
import type { FormulaAst, TableModelV1 } from "./tableModel/types";
import { validateTableModel } from "./tableModel/validation";
import type { WidgetDataset } from "./widgetData/types";

const field = (id: string): FormulaAst => ({ kind: "reference", target: "field", id });
const raw = {
  params: { promotePage: false, filters: [] }, schemaVersion: 1, enabled: true,
  categories: [
    { id: "c_sector", name: "Sector", sourceFieldId: "sector", transform: "native" },
    { id: "c_quarter", name: "Quarter", sourceFieldId: "date", transform: "Q" },
    { id: "c_region", name: "Region", sourceFieldId: "region", transform: "native" },
  ],
  measures: [
    { id: "m1", sourceFieldId: "revenue", aggregation: "sum" },
    { id: "m2", sourceFieldId: "units", aggregation: "mean" },
    { id: "m3", sourceFieldId: "revenue", aggregation: "median" },
    { id: "m4", sourceFieldId: "region", aggregation: "uniqueCount" },
    { id: "m5", sourceFieldId: "revenue", aggregation: "first" },
    { id: "m6", sourceFieldId: "revenue", aggregation: "last" },
    { id: "m7", sourceFieldId: "price", aggregation: "max" },
  ],
  formulas: [{ id: "price", name: "Price", scope: "source", expression: "revenue / units", ast: { kind: "binary", operator: "/", left: field("revenue"), right: field("units") } }],
  layout: { rows: ["c_sector"], columns: ["c_quarter"], values: ["m1", "m2", "m3", "m4", "m5", "m6", "m7"], page: { categoryId: "c_region", memberKeys: ["US"] } },
  checklists: [], resultFilters: [], subtotals: { grandTotal: true, groups: true },
};
// Deliberately not in date order: the Data sheet must keep this order.
const data = [
  ["Tech", "US", "2024-05-10", 120, 12], ["Tech", "EU", "2024-02-01", 50, 4], ["Energy", "US", "2024-01-15", 80, 8],
  ["Tech", "US", "2024-01-20", 100, 10], ["Energy", "EU", "2024-06-30", 70, 6], ["Energy", "US", "2024-04-02", 90, 9],
];
const ids = ["sector", "region", "date", "revenue", "units"];
const input = {
  columns: [{ id: "sector", label: "Sector" }, { id: "region", label: "Region" }, { id: "date", label: "Date", dtype: "date" }, { id: "revenue", label: "Revenue", dtype: "number" }, { id: "units", label: "Units", dtype: "number" }],
  rows: data.map((r, i) => ({ id: `r${i}`, values: Object.fromEntries(ids.map((id, c) => [id, r[c]])) })),
  resultRevision: 1, outputRevision: 1, provenance: { sourceWidgetId: "w" }, completeness: { kind: "complete" }, freshness: { availability: "available", stale: false },
} as unknown as WidgetDataset;

function workbook(model: unknown = raw) {
  const checked = validateTableModel(model);
  expect(checked.diagnostics).toEqual([]);
  return { ...sourceRows(input, { table: {}, search: "", analytical: model }), model: checked.model as TableModelV1 };
}

describe("sourceRows", () => {
  it("keeps the received order and adds the engine's formula and period columns", () => {
    const { columns, rows } = workbook();
    expect(columns.map((c) => c.id)).toEqual([...ids, "price", "c_quarter"]);
    expect(rows.map((r) => r.values.date)).toEqual(data.map((r) => r[2]));
    expect(rows[1].values).toMatchObject({ price: 12.5, c_quarter: "2024-Q1" });
  });

  it("answers the plain input when the table has no report model", () => {
    const plain = sourceRows(input, { table: {}, search: "" });
    expect(plain.rows).toEqual(input.rows);
    expect(plain.columns.map((c) => c.id)).toEqual(input.columns.map((c) => c.id));
  });

  it("types an untyped date column the way the table view does, with or without a model", () => {
    const untyped = { ...input, columns: input.columns.map(({ id, label }) => ({ id, label })) };
    for (const analytical of [undefined, raw])
      expect(sourceRows(untyped, { table: {}, search: "", analytical }).columns.slice(0, 5).map((c) => c.dtype)).toEqual(["text", "text", "dateString", "number", "number"]);
  });
});

describe("planPivot", () => {
  it("maps the layout onto pivot fields and splits measures by what a PivotTable can aggregate", () => {
    const plan = planPivot(workbook());
    expect(plan.headers).toEqual(["Sector", "Region", "Date", "Revenue", "Units", "Price", "Quarter"]);
    expect(plan).toMatchObject({ rowFields: [0], colFields: [6], pageFields: [1], dateCol: 2 });
    expect(plan.dataFields).toEqual([
      { col: 3, name: "Revenue — Total", subtotal: "sum" }, { col: 4, name: "Units — Average", subtotal: "average" }, { col: 5, name: "Price — Max", subtotal: "max" },
    ]);
    expect(plan.formulaFields.map((f) => f.aggregation)).toEqual(["median", "uniqueCount", "first", "last"]);
    expect(plan.notes).toEqual(['The page filter "Region" is exported showing all members; choose the members in Excel.']);
  });

  it("carries the table's model warnings first, each once", () => {
    const warning = "Weekly observations assigned to calendar buckets may straddle period boundaries; summing them is approximate.";
    expect(planPivot({ ...workbook(), warnings: [warning, warning] }).notes).toEqual([warning, 'The page filter "Region" is exported showing all members; choose the members in Excel.']);
  });

  it("names what it leaves out", () => {
    const model = { ...raw, categories: raw.categories.slice(0, 1), layout: { rows: ["c_sector"], columns: [], values: [] }, measures: [{ id: "m5", sourceFieldId: "revenue", aggregation: "first" }, { id: "m8", sourceFieldId: "units" }], resultFilters: [] };
    const plan = planPivot({ ...workbook(model), filtered: true });
    expect(plan.formulaFields).toEqual([]);
    expect(plan.notes).toEqual([
      "The table's column filters and search are not applied; the Data sheet holds every source row.",
      '"Revenue — First" needs exactly one report date to order by and was left out.',
      'The measure "Units" has no aggregation and was left out.',
    ]);
  });
});

describe("excelFormula", () => {
  const ref = (id: string) => ({ revenue: "D2", units: "E2" })[id];
  it("translates arithmetic, comparison and IF", () => {
    const ast: FormulaAst = { kind: "call", function: "IF", args: [{ kind: "binary", operator: "!=", left: field("units"), right: { kind: "literal", value: 0 } }, { kind: "binary", operator: "/", left: field("revenue"), right: field("units") }, { kind: "literal", value: 'n"a' }] };
    expect(excelFormula(ast, ref)).toBe('IF((E2<>0),(D2/E2),"n""a")');
  });
  it("answers null for what Excel has no like-for-like form for", () => {
    expect(excelFormula({ kind: "call", function: "sum", args: [field("revenue")] }, ref)).toBeNull();
    expect(excelFormula({ kind: "reference", target: "measure", id: "m1" }, ref)).toBeNull();
    expect(excelFormula(field("missing"), ref)).toBeNull();
  });
});

describe("pivotWorkbookParts", () => {
  const { parts, plan } = pivotWorkbookParts(workbook());

  it("opens on the Pivot sheet with the Data sheet as the second tab", () => {
    expect(parts["xl/workbook.xml"]).toContain('<sheet name="Pivot" sheetId="1" r:id="rId1"/><sheet name="Data" sheetId="2" r:id="rId2"/><sheet name="Pivot formulas" sheetId="3" r:id="rId3"/><sheet name="Notes"');
    expect(parts["xl/workbook.xml"]).not.toContain("hidden");
  });

  it("ships no cache records: Excel builds the pivot from the Data sheet on open", () => {
    expect(parts["xl/pivotCache/pivotCacheDefinition1.xml"]).toContain('refreshOnLoad="1"');
    expect(parts["xl/pivotCache/pivotCacheDefinition1.xml"]).toContain('<worksheetSource ref="A1:G7" sheet="Data"/>');
    expect(Object.keys(parts).some((p) => p.includes("pivotCacheRecords"))).toBe(false);
  });

  it("presets rows, columns, the page filter and the value fields", () => {
    const table = parts["xl/pivotTables/pivotTable1.xml"];
    expect(table).toContain('<rowFields count="1"><field x="0"/></rowFields><colFields count="2"><field x="6"/><field x="-2"/></colFields><pageFields count="1"><pageField fld="1" hier="-1"/></pageFields>');
    expect(table).toContain('<dataField name="Units — Average" fld="4" subtotal="average"/>');
  });

  it("lists no subtotal item on a field whose subtotals are off, which Excel would repair", () => {
    const off = pivotWorkbookParts(workbook({ ...raw, subtotals: { grandTotal: false, groups: false } })).parts["xl/pivotTables/pivotTable1.xml"];
    expect(off).toContain(' defaultSubtotal="0"></pivotField>');
    expect(off).not.toContain('<item t="default"/>');
    expect(parts["xl/pivotTables/pivotTable1.xml"]).toContain('<items count="1"><item t="default"/></items>');
  });

  it("writes the Data sheet in source order with dates as dates and source formulas live", () => {
    const sheet = parts["xl/worksheets/sheet2.xml"];
    // 2024-05-10 is serial 45422; the first source row stays first.
    expect(sheet).toContain('<row r="2"><c r="A2" t="inlineStr"><is><t xml:space="preserve">Tech</t></is></c><c r="B2" t="inlineStr"><is><t xml:space="preserve">US</t></is></c><c r="C2" s="1"><v>45422</v></c>');
    expect(sheet).toContain('<c r="F3"><f>(D3/E3)</f><v>12.5</v></c>');
  });

  it("orders first/last by the report date inside the formula, leaving the sheet alone", () => {
    const first = pivotFormulas(plan, 6, true)[2];
    expect(first.title).toBe("Revenue — First");
    expect(first.formula).toBe('_xlfn.PIVOTBY(_xlfn.SORTBY(Data!$A$2:$A$7,Data!$C$2:$C$7),_xlfn.SORTBY(Data!$G$2:$G$7,Data!$C$2:$C$7),_xlfn.SORTBY(Data!$D$2:$D$7,Data!$C$2:$C$7),_xlfn.LAMBDA(_xlpm.x,IFERROR(_xlfn.XLOOKUP(TRUE,_xlpm.x<>"",_xlpm.x),"")),0,1,,1,,_xlfn.SORTBY(Data!$C$2:$C$7,Data!$C$2:$C$7)<>"")');
  });

  it("marks each formula as a spilling array", () => {
    expect(parts["xl/worksheets/sheet3.xml"].match(/<c r="A\d+" cm="1"><f t="array" ref="A\d+">/g)).toHaveLength(4);
    expect(parts["xl/metadata.xml"]).toContain('fDynamic="1"');
  });

  it("heads the Pivot sheet with what was left out and starts the pivot below it", () => {
    expect(parts["xl/worksheets/sheet1.xml"]).toContain('<row r="1"><c r="A1" s="2" t="inlineStr"><is><t xml:space="preserve">The page filter &#34;Region&#34; is exported showing all members; choose the members in Excel.</t></is></c></row>');
    // One note, a blank row, the page filter on row 3, a blank row, the table on row 5.
    expect(parts["xl/pivotTables/pivotTable1.xml"]).toContain('<location ref="A5:C7"');
  });

  it("adds no formulas sheet when every measure is one a PivotTable can aggregate", () => {
    const native = pivotWorkbookParts(workbook({ ...raw, measures: raw.measures.slice(0, 2), layout: { ...raw.layout, values: ["m1", "m2"], page: undefined } })).parts;
    expect(native["xl/workbook.xml"]).toContain('<sheet name="Pivot" sheetId="1" r:id="rId1"/><sheet name="Data" sheetId="2" r:id="rId2"/><sheet name="Notes" sheetId="3" r:id="rId3"/>');
    expect(native["xl/metadata.xml"]).toBeUndefined();
    // Nothing left out, so nothing above the pivot.
    expect(native["xl/worksheets/sheet1.xml"]).toContain("<sheetData></sheetData>");
    expect(native["xl/pivotTables/pivotTable1.xml"]).toContain('<location ref="A1:C3"');
  });

  it("refuses more rows than an Excel sheet holds", () => {
    const wb = workbook();
    expect(() => pivotWorkbookParts({ ...wb, rows: Array.from({ length: 1_048_576 }, () => wb.rows[0]) })).toThrow(/at most 1,048,575 rows/);
  });
});

describe("toPivotXlsx", () => {
  it("writes a zip package holding exactly the parts", async () => {
    const wb = workbook();
    const zip = CFB.read(await toPivotXlsx(wb), { type: "array" });
    const names = (zip.FullPaths as string[]).filter((p) => !p.endsWith("/")).map((p) => p.replace(/^Root Entry\//, ""))
      // CFB.read seeds its own marker entry on every container it opens; `unzip -l` shows the file has none.
      .filter((p) => p !== "\u0001Sh33tJ5").sort();
    expect(names).toEqual(Object.keys(pivotWorkbookParts(wb).parts).sort());
  });
});

it("columnLetter goes past Z", () => {
  expect([0, 25, 26, 701, 702].map(columnLetter)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
});
