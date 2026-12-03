// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { agGridToTable } from "./agGrid";

describe("agGridToTable — response shapes", () => {
  it("maps a grid object with columnDefs and rowData", () => {
    const res = agGridToTable({
      columnDefs: [{ field: "a", headerName: "A" }],
      rowData: [{ a: 1 }, { a: 2 }],
    });
    expect(res).not.toBeNull();
    expect(res!.rows).toEqual([{ a: 1 }, { a: 2 }]);
    expect(res!.table?.columns.map((c) => c.field)).toEqual(["a"]);
  });

  it("maps a grid object with only rowData (no columnDefs ⇒ no table)", () => {
    const res = agGridToTable({ rowData: [{ x: 1 }] });
    expect(res!.rows).toEqual([{ x: 1 }]);
    expect(res!.table).toBeUndefined();
  });

  it("maps a grid object with only columnDefs (empty rows, keeps table)", () => {
    const res = agGridToTable({ columnDefs: [{ field: "a" }], rowData: [] });
    expect(res!.rows).toEqual([]);
    expect(res!.table!.columns.map((c) => c.field)).toEqual(["a"]);
  });

  it("maps a bare records list", () => {
    const res = agGridToTable([{ a: 1 }, { a: 2 }]);
    expect(res!.rows).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("maps pandas split { columns, data }", () => {
    const res = agGridToTable({ columns: ["a", "b"], data: [[1, 2], [3, 4]] });
    expect(res!.rows).toEqual([{ a: 1, b: 2 }, { a: 3, b: 4 }]);
  });

  it("maps a bare dict of columns", () => {
    const res = agGridToTable({ a: [1, 2], b: [3, 4] });
    expect(res!.rows).toEqual([{ a: 1, b: 3 }, { a: 2, b: 4 }]);
  });

  it("maps a dict of columns under data", () => {
    const res = agGridToTable({ data: { a: [1, 2], b: [3, 4] } });
    expect(res!.rows).toEqual([{ a: 1, b: 3 }, { a: 2, b: 4 }]);
  });

  it("returns null for a records list holding a non-record", () => {
    expect(agGridToTable([{ a: 1 }, 5])).toBeNull();
  });

  it("returns null for pandas split with mismatched row length", () => {
    expect(agGridToTable({ columns: ["a", "b"], data: [[1]] })).toBeNull();
  });

  it("returns null for a dict of columns of unequal length", () => {
    expect(agGridToTable({ a: [1, 2], b: [3] })).toBeNull();
  });

  it("returns null for empty / null / unmappable input", () => {
    expect(agGridToTable(null)).toBeNull();
    expect(agGridToTable(undefined)).toBeNull();
    expect(agGridToTable(5)).toBeNull();
    expect(agGridToTable("x")).toBeNull();
    expect(agGridToTable({})).toBeNull();
    expect(agGridToTable([])).toBeNull();
  });
});

describe("agGridToTable — column table", () => {
  const col = (def: Record<string, unknown>) =>
    agGridToTable({ columnDefs: [def], rowData: [] })!.table!.columns[0];

  it("passes field/headerName/headerTooltip/hide/pinned/width/minWidth/maxWidth by name", () => {
    const c = col({
      field: "p",
      headerName: "P",
      headerTooltip: "tip",
      hide: true,
      pinned: "right",
      width: 120,
      minWidth: 50,
      maxWidth: 300,
    });
    expect(c).toMatchObject({
      field: "p",
      headerName: "P",
      headerTooltip: "tip",
      hide: true,
      pinned: "right",
      width: 120,
      minWidth: 50,
      maxWidth: 300,
    });
  });

  it("passes the six cellDataType names through", () => {
    for (const t of ["text", "number", "boolean", "date", "dateString", "object"]) {
      expect(col({ field: "f", cellDataType: t }).cellDataType).toBe(t);
    }
  });

  it("maps dateTime/dateTimeString → date and bigint → number", () => {
    expect(col({ field: "f", cellDataType: "dateTime" }).cellDataType).toBe("date");
    expect(col({ field: "f", cellDataType: "dateTimeString" }).cellDataType).toBe("date");
    expect(col({ field: "f", cellDataType: "bigint" }).cellDataType).toBe("number");
  });

  it("drops an unknown cellDataType", () => {
    expect(col({ field: "f", cellDataType: "weird" }).cellDataType).toBeUndefined();
  });

  it("maps type containing numericColumn to align right", () => {
    expect(col({ field: "f", type: "numericColumn" }).align).toBe("right");
    expect(col({ field: "f", type: ["numericColumn", "foo"] }).align).toBe("right");
    expect(col({ field: "f", type: "textColumn" }).align).toBeUndefined();
  });

  it("maps enableCellChangeFlash → enableCellChangeWs", () => {
    expect(col({ field: "f", enableCellChangeFlash: false }).enableCellChangeWs).toBe(false);
    expect(col({ field: "f", enableCellChangeFlash: true }).enableCellChangeWs).toBe(true);
  });

  it("defaults a missing headerName to the field, first letter capitalised", () => {
    expect(col({ field: "price" }).headerName).toBe("Price");
  });

  it("drops wrong-typed keys", () => {
    const c = col({ field: "f", headerName: 5, width: "wide", hide: "yes", pinned: "middle" });
    expect(c.headerName).toBe("F");
    expect(c.width).toBeUndefined();
    expect(c.hide).toBeUndefined();
    expect(c.pinned).toBeUndefined();
  });
});

describe("agGridToTable — bq-ag-grid valueFormat", () => {
  const col = (vf: unknown) =>
    agGridToTable({ columnDefs: [{ field: "f", valueFormat: vf }], rowData: [] })!.table!.columns[0];

  it("maps a decimal format to decimalPlaces (digit count)", () => {
    expect(col({ type: "decimal", decimals: 2 }).decimalPlaces).toBe(2);
  });

  it("maps a percent format to formatterFn normalizedPercent", () => {
    expect(col({ type: "percent" }).formatterFn).toBe("normalizedPercent");
  });

  it("maps a currency format to formatterFn currency plus the ISO code", () => {
    const c = col({ type: "currency", currency: "EUR" });
    expect(c.formatterFn).toBe("currency");
    expect(c.currency).toBe("EUR");
  });

  it("drops an unknown valueFormat", () => {
    const c = col({ type: "scientific" });
    expect(c.decimalPlaces).toBeUndefined();
    expect(c.formatterFn).toBeUndefined();
    expect(c.currency).toBeUndefined();
  });
});

describe("agGridToTable — sorting", () => {
  it("orders sort by sortIndex into TableSort[]", () => {
    const res = agGridToTable({
      columnDefs: [
        { field: "a", sort: "asc", sortIndex: 1 },
        { field: "b", sort: "desc", sortIndex: 0 },
      ],
      rowData: [],
    });
    expect(res!.sorting).toEqual([
      { id: "b", desc: true },
      { id: "a", desc: false },
    ]);
  });

  it("omits sorting when no column declares a sort", () => {
    expect(agGridToTable({ columnDefs: [{ field: "a" }], rowData: [] })!.sorting).toBeUndefined();
  });
});

describe("agGridToTable — column groups", () => {
  it("builds each leaf's groupPath from enclosing headerNames, leaves contiguous", () => {
    const res = agGridToTable({
      columnDefs: [
        {
          headerName: "Group 1",
          children: [
            { field: "a" },
            { headerName: "Sub", children: [{ field: "b" }] },
          ],
        },
        { field: "c" },
      ],
      rowData: [],
    });
    const cols = res!.table!.columns;
    expect(cols.map((c) => c.field)).toEqual(["a", "b", "c"]);
    expect(cols[0].groupPath).toEqual(["Group 1"]);
    expect(cols[1].groupPath).toEqual(["Group 1", "Sub"]);
    expect(cols[2].groupPath).toBeUndefined();
  });
});

describe("agGridToTable — rowIdColumn", () => {
  it("sets rowIdColumn when every row owns an id", () => {
    expect(agGridToTable([{ id: "x", a: 1 }, { id: "y", a: 2 }])!.rowIdColumn).toBe("id");
  });

  it("omits rowIdColumn when any row lacks an id", () => {
    expect(agGridToTable([{ id: "x" }, { a: 1 }])!.rowIdColumn).toBeUndefined();
  });
});

describe("agGridToTable — starting pivot", () => {
  it("maps rowGroup/pivot/aggFunc/pivotMode into a PivotConfig", () => {
    const res = agGridToTable({
      columnDefs: [
        { field: "region", rowGroup: true, rowGroupIndex: 1 },
        { field: "country", rowGroup: true, rowGroupIndex: 0 },
        { field: "year", pivot: true, pivotIndex: 0 },
        { field: "sales", aggFunc: "avg" },
      ],
      rowData: [],
      gridOptions: { pivotMode: true },
    });
    expect(res!.pivot).toEqual({
      enabled: true,
      grouping: ["country", "region"],
      split: ["year"],
      aggregationFns: { sales: "mean" },
    });
  });

  it("drops an unknown aggFunc and passes a known one through", () => {
    const res = agGridToTable({
      columnDefs: [
        { field: "a", rowGroup: true, rowGroupIndex: 0 },
        { field: "s", aggFunc: "sum" },
        { field: "w", aggFunc: "weird" },
      ],
      rowData: [],
    });
    expect(res!.pivot!.aggregationFns).toEqual({ s: "sum" });
  });

  it("returns no pivot when nothing groups or splits", () => {
    const res = agGridToTable({ columnDefs: [{ field: "a", aggFunc: "sum" }], rowData: [] });
    expect(res!.pivot).toBeUndefined();
  });

  it("maps pivotMode false onto enabled false while keeping the grouping", () => {
    const res = agGridToTable({
      columnDefs: [{ field: "a", rowGroup: true, rowGroupIndex: 0 }],
      rowData: [],
      gridOptions: { pivotMode: false },
    });
    expect(res!.pivot).toMatchObject({ enabled: false, grouping: ["a"] });
  });
});

describe("agGridToTable — defaultColDef merge", () => {
  it("merges gridOptions.defaultColDef under each column, the column winning", () => {
    const res = agGridToTable({
      columnDefs: [{ field: "a" }, { field: "b", hide: true }],
      rowData: [],
      gridOptions: { defaultColDef: { hide: false, width: 90 } },
    });
    const cols = res!.table!.columns;
    expect(cols[0]).toMatchObject({ field: "a", hide: false, width: 90 });
    expect(cols[1]).toMatchObject({ field: "b", hide: true, width: 90 });
  });
});

describe("agGridToTable — widgetData fallback", () => {
  const widgetData = {
    "bq-ag-grid": {
      columnDefs: [{ field: "a", headerName: "Declared" }],
      gridOptions: { defaultColDef: { width: 77 } },
    },
  };

  it("uses declared columnDefs/gridOptions for a bare records response", () => {
    const res = agGridToTable([{ a: 1 }], widgetData);
    expect(res!.table!.columns[0]).toMatchObject({ field: "a", headerName: "Declared", width: 77 });
  });

  it("lets a grid-object response override the declared columnDefs", () => {
    const res = agGridToTable({ columnDefs: [{ field: "b", headerName: "Live" }], rowData: [{ b: 2 }] }, widgetData);
    expect(res!.table!.columns.map((c) => c.field)).toEqual(["b"]);
    expect(res!.table!.columns[0].headerName).toBe("Live");
  });
});

describe("agGridToTable — safety", () => {
  it("drops valueFormatter/valueGetter/cellRenderer strings, never evaluating them", () => {
    const c = agGridToTable({
      columnDefs: [{ field: "f", valueFormatter: "x*2", valueGetter: "data.f", cellRenderer: "evil()" }],
      rowData: [],
    })!.table!.columns[0];
    expect(c).not.toHaveProperty("valueFormatter");
    expect(c).not.toHaveProperty("valueGetter");
    expect(c).not.toHaveProperty("cellRenderer");
    expect(Object.keys(c)).toEqual(["field", "headerName"]);
  });

  it("lands a __proto__ field as an own property without polluting the prototype", () => {
    const res = agGridToTable({ columnDefs: [{ field: "__proto__" }], rowData: [{}] });
    expect(res).not.toBeNull();
    const c = res!.table!.columns[0];
    expect(Object.hasOwn(c, "field")).toBe(true);
    expect(c.field).toBe("__proto__");
    expect((({} as Record<string, unknown>).polluted)).toBeUndefined();
  });

  it("builds a pandas column named __proto__ as an own row property", () => {
    const res = agGridToTable({ columns: ["__proto__"], data: [["v"]] });
    const row = res!.rows[0];
    expect(Object.hasOwn(row, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
  });

  it("does not read the prototype for a toString field or cellDataType", () => {
    const res = agGridToTable({ columnDefs: [{ field: "toString", cellDataType: "toString" }], rowData: [] });
    const c = res!.table!.columns[0];
    expect(c.field).toBe("toString");
    expect(c.cellDataType).toBeUndefined();
  });
});
