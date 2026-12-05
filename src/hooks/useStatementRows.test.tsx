// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const fetchFiscalYearEnd = vi.fn();
vi.mock("../lib/dataClient", async (orig) => ({ ...(await orig<typeof import("../lib/dataClient")>()), fetchFiscalYearEnd: (...a: unknown[]) => fetchFiscalYearEnd(...a) }));

import { __resetStatementYearEndsForTests } from "./useStatementYearEnds";
import { useStatementRows } from "./useStatementRows";

const backend = { id: "b1", name: "API", baseUrl: "https://api.example.com/" } as never;
const statement = { params: [{ paramName: "period", label: "Period", type: "text", value: "quarter", options: [{ label: "Annual", value: "annual" }, { label: "Quarter", value: "quarter" }] }] } as never;
const raw = [{ symbol: "AAPL", period_ending: "2025-12-27", fiscal_period: "Q4", fiscal_year: 2025 }];
const query = { symbol: "AAPL", period: "quarter" };

describe("useStatementRows", () => {
  afterEach(() => { fetchFiscalYearEnd.mockReset(); __resetStatementYearEndsForTests(); });

  it("relabels a statement's rows from the year end; raw until it is known", async () => {
    fetchFiscalYearEnd.mockResolvedValue({ fiscalYearEnd: "September" });
    const { result } = renderHook(() => useStatementRows(statement, backend, query, raw));
    expect(result.current).toEqual({ data: raw, asReported: false, finishLabels: expect.any(Function) });
    await waitFor(() => expect(result.current.data).not.toBe(raw));
    expect(result.current).toEqual({ data: [{ ...raw[0], fiscal_period: "FQ1", fiscal_year: "FY2026" }], asReported: false });
  });

  it("flags rows it cannot relabel as reported", async () => {
    fetchFiscalYearEnd.mockResolvedValue(null);
    const { result } = renderHook(() => useStatementRows(statement, backend, query, raw));
    await waitFor(() => expect(result.current.asReported).toBe(true));
    expect(result.current.data).toEqual(raw);
  });

  it("keeps the detached response intact when its shared lookup fails", async () => {
    let fail!: (err: Error) => void;
    fetchFiscalYearEnd.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    const { result, unmount } = renderHook(() => useStatementRows(statement, backend, query, raw));
    const finish = result.current.finishLabels!;
    unmount();
    const settled = finish();
    await waitFor(() => expect(fetchFiscalYearEnd).toHaveBeenCalledTimes(1));
    fail(new Error("provider unavailable"));
    expect(await settled).toBe(raw);
  });

  it("passes a non-statement widget's rows through without a lookup", () => {
    const { result } = renderHook(() => useStatementRows({ params: [] } as never, backend, query, raw));
    expect(result.current).toEqual({ data: raw, asReported: false });
    expect(fetchFiscalYearEnd).not.toHaveBeenCalled();
  });
});
