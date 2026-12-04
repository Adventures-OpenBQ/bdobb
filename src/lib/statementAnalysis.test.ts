// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { measureStatement, shareBase, statementMeasures } from "./statementAnalysis";
import { statementFixture } from "./statementModel/fixtures/load";
import { statementRows, type StatementRows } from "./statementRows";

const line = (statement: StatementRows, field: string) => statement.sections.flatMap((s) => s.items).find((i) => i.field === field)!;

// Newest first, as a backend serves them. Two reporters, so a year is matched within its own company.
const income = () => statementRows([
  { symbol: "AAA", period_ending: "2026-12-31", fiscal_year: "2026", fiscal_period: "FY", total_revenue: 200, cost_of_revenue: 80, net_income: 30, diluted_earnings_per_share: 3 },
  { symbol: "AAA", period_ending: "2025-12-31", fiscal_year: "2025", fiscal_period: "FY", total_revenue: 160, cost_of_revenue: 80, net_income: -10, diluted_earnings_per_share: 2 },
  { symbol: "BBB", period_ending: "2026-06-30", fiscal_year: "FY2026", fiscal_period: "FY", total_revenue: 50, cost_of_revenue: null, net_income: 5, diluted_earnings_per_share: 1 },
  { symbol: "BBB", period_ending: "2025-06-30", fiscal_year: "FY2025", fiscal_period: "FY", total_revenue: 0, cost_of_revenue: 10, net_income: 4, diluted_earnings_per_share: 1 },
])!;

describe("share of the statement's base", () => {
  it("divides each money line by revenue in the same period", () => {
    const share = measureStatement(income(), "share");
    expect(line(share, "total_revenue").values).toEqual([1, 1, 1, undefined]);
    expect(line(share, "cost_of_revenue").values).toEqual([0.4, 0.5, undefined, undefined]);
    expect(line(share, "net_income").values).toEqual([0.15, -0.0625, 0.1, undefined]);
    expect(line(share, "net_income").format).toEqual({ formatterFn: "normalizedPercent", decimalPlaces: 1 });
  });

  it("gives a per-share line no share: it is not an amount of money", () => {
    expect(line(measureStatement(income(), "share"), "diluted_earnings_per_share").values).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("uses total assets for a balance sheet, and offers none for a cash flow statement", () => {
    const balance = statementRows(statementFixture("libre/aapl-yfinance-balance-annual").rows)!;
    expect(shareBase(balance)?.field).toBe("total_assets");
    expect(line(measureStatement(balance, "share"), "total_assets").values[0]).toBe(1);
    const cash = statementRows(statementFixture("libre/aapl-yfinance-cash-annual").rows)!;
    expect(shareBase(cash)).toBeUndefined();
    expect(statementMeasures(cash)).not.toContain("share");
  });
});

describe("change on the year before", () => {
  it("sets each line against the same reporter's same period a year earlier", () => {
    const statement = income();
    expect(statement.priorYear).toEqual([1, undefined, 3, undefined]);
    const change = measureStatement(statement, "change");
    expect(line(change, "total_revenue").values).toEqual([0.25, undefined, undefined, undefined]);
    expect(line(change, "cost_of_revenue").values).toEqual([0, undefined, undefined, undefined]);
    expect(line(change, "diluted_earnings_per_share").values).toEqual([0.5, undefined, 0, undefined]);
  });

  it("gives no figure across a change of sign or from zero", () => {
    const change = measureStatement(income(), "change");
    // AAA went from a loss to a profit; BBB's revenue a year earlier was zero.
    expect(line(change, "net_income").values[0]).toBeUndefined();
    expect(line(change, "total_revenue").values[2]).toBeUndefined();
    expect(line(change, "net_income").values[2]).toBe(0.25);
  });

  it("sets a quarter against the same quarter a year before, not the quarter before", () => {
    const quarters = statementRows([
      { period_ending: "2026-03-31", fiscal_year: "2026", fiscal_period: "Q1", total_revenue: 120, net_income: 1 },
      { period_ending: "2025-12-31", fiscal_year: "2025", fiscal_period: "Q4", total_revenue: 300, net_income: 1 },
      { period_ending: "2025-03-31", fiscal_year: "2025", fiscal_period: "Q1", total_revenue: 100, net_income: 1 },
    ])!;
    expect(quarters.priorYear).toEqual([2, undefined, undefined]);
    expect(line(measureStatement(quarters, "change"), "total_revenue").values).toEqual([0.2, undefined, undefined]);
  });

  it("matches years by period end when the rows carry no fiscal labels", () => {
    const apple = statementRows(statementFixture("libre/aapl-yfinance-income-annual").rows)!;
    expect(apple.priorYear?.[0]).toBe(1);
    const revenue = line(apple, "total_revenue").values as number[];
    expect(line(measureStatement(apple, "change"), "total_revenue").values[0]).toBeCloseTo((revenue[0] - revenue[1]) / revenue[1], 12);
  });
});

describe("the readings a statement offers", () => {
  it("offers a change only where an earlier year is held, and reported figures always", () => {
    expect(statementMeasures(income())).toEqual(["values", "share", "change"]);
    const one = statementRows([{ period_ending: "2026-12-31", total_revenue: 10, net_income: 2 }])!;
    expect(statementMeasures(one)).toEqual(["values", "share"]);
  });

  it("returns the statement itself for reported figures and leaves it untouched by the others", () => {
    const statement = income();
    const before = structuredClone(statement);
    expect(measureStatement(statement, "values")).toBe(statement);
    const share = measureStatement(statement, "share");
    expect(statement).toEqual(before);
    expect(share.headers).toEqual(statement.headers);
    expect(share.rows).toHaveLength(statement.rows.length);
  });
});
