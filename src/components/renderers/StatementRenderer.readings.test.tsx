// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { statementFixture } from "../../lib/statementModel/fixtures/load";
import { statementRows } from "../../lib/statementRows";
import { StatementRenderer } from "./StatementRenderer";

afterEach(cleanup);
const rows = (name: string) => statementRows(statementFixture(name).rows)!;
const show = (statement = rows("libre/aapl-yfinance-income-annual")) => render(<StatementRenderer statement={statement} collapsed={new Set()} onToggle={() => undefined} />);
const cells = (label: string) => within(screen.getByText(label).closest("tr")!).getAllByRole("cell").slice(1).map((cell) => cell.textContent);

describe("the Statement view's readings", () => {
  it("opens on the reported figures and switches to each line's share of revenue", () => {
    show();
    const readings = within(screen.getByRole("group", { name: "Reading" }));
    expect(readings.getByRole("button", { name: "Reported" })).toHaveAttribute("aria-pressed", "true");
    const reported = cells("Gross Profit");
    fireEvent.click(readings.getByRole("button", { name: "% of Total Revenue" }));
    expect(readings.getByRole("button", { name: "% of Total Revenue" })).toHaveAttribute("aria-pressed", "true");
    expect(cells("Total Revenue")[0]).toBe("100 %");
    expect(cells("Gross Profit")[0]).toMatch(/^\d+(\.\d)? %$/);
    fireEvent.click(readings.getByRole("button", { name: "Reported" }));
    expect(cells("Gross Profit")).toEqual(reported);
  });

  it("shows the change on the year before, and nothing for the earliest year", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Change on year" }));
    const change = cells("Total Revenue");
    expect(change[0]).toMatch(/^-?\d+(\.\d)? %$/);
    expect(change.at(-1)).toBe("—");
  });

  it("names total assets for a balance sheet and offers a cash flow statement no share", () => {
    show(rows("libre/aapl-yfinance-balance-annual"));
    expect(screen.getByRole("button", { name: "% of Total Assets" })).toBeVisible();
    cleanup();
    show(rows("libre/aapl-yfinance-cash-annual"));
    expect(screen.queryByRole("button", { name: /^% of/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Change on year" })).toBeVisible();
  });

  it("offers no readings where there is only the one", () => {
    show(statementRows([{ period_ending: "2026-12-31", free_cash_flow: 10, net_income: 2 }])!);
    expect(screen.queryByRole("group", { name: "Reading" })).toBeNull();
  });
});

describe("the Statement view's line filter", () => {
  it("keeps the lines whose name matches, drops emptied sections and says how many remain", () => {
    show();
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter lines" }), { target: { value: "tax" } });
    expect(screen.queryByText("Total Revenue")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/^\d+ of \d+ lines$/);
    const visible = screen.getAllByRole("row").filter((row) => row.querySelector("td.statement-label"));
    expect(visible.length).toBeGreaterThan(0);
    for (const row of visible) expect(row.querySelector("td.statement-label")!.textContent!.toLowerCase()).toContain("tax");
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter lines" }), { target: { value: "" } });
    expect(screen.getByText("Total Revenue")).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
