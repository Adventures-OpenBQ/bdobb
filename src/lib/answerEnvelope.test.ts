// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { describeHttpError, envelopeNotices, retryAfterSeconds } from "./dataClient";

// The shapes are those Libre Terminal 1.2.0's computed views answered with on 2026-11-30; the values are made up.
const sources = [{ name: "Yahoo Finance", detail: "quotes", url: "https://finance.yahoo.com" }];

describe("an answer envelope's notices", () => {
  it("passes the envelope's own notes through as they are written", () => {
    const notes = ["Partial answer: no data from news feed example.com just now (asked again within a minute)"];
    expect(envelopeNotices({ results: [], sources, status: "partial", notes, as_of: "2026-11-30T08:36:10Z" })).toEqual(notes);
    expect(envelopeNotices({ results: [], sources, status: "ok", notes: ["Prices are delayed 15 minutes."] })).toEqual(["Prices are delayed 15 minutes."]);
  });

  it("says a degraded answer is degraded when it gives no reason", () => {
    expect(envelopeNotices({ data: [], layout: {}, sources, status: "stale" })).toEqual(["The backend marked this answer stale."]);
    expect(envelopeNotices({ results: [], sources, status: "partial", notes: [] })).toEqual(["The backend marked this answer partial."]);
    expect(envelopeNotices({ results: [], sources, status: "fallback", notes: ["", 3] })).toEqual(["The backend answered from a fallback source."]);
  });

  it("says nothing for a clean answer", () => {
    expect(envelopeNotices({ results: [], sources, status: "ok" })).toEqual([]);
    expect(envelopeNotices({ content: "# text", sources, status: "ok", as_of_na: "no dated figure" })).toEqual([]);
  });

  it("leaves another backend's fields alone: both sources and a known status are needed", () => {
    expect(envelopeNotices({ results: [], notes: ["a column of the data"], status: "ok" })).toEqual([]);
    expect(envelopeNotices({ results: [], sources, notes: ["x"] })).toEqual([]);
    expect(envelopeNotices({ results: [], sources, status: "shipped", notes: ["x"] })).toEqual([]);
    expect(envelopeNotices([{ notes: ["x"], sources, status: "partial" }])).toEqual([]);
    expect(envelopeNotices("text")).toEqual([]);
    expect(envelopeNotices(null)).toEqual([]);
  });
});

describe("a typed error's wait", () => {
  const typed = (error: Record<string, unknown>, detail = "Too many requests to the provider.") => JSON.stringify({ error: { message: detail, ...error }, detail, sources: [] });

  it("is said the way the retry countdown reads it", () => {
    const message = describeHttpError(429, typed({ kind: "rate_limited", retryable: true, retry_after: 30 }));
    expect(message).toBe("HTTP 429: Too many requests to the provider. Retry after 30 s.");
    expect(retryAfterSeconds(message)).toBe(30);
  });

  it("is not added twice, nor believed outside the range the countdown accepts", () => {
    expect(describeHttpError(503, typed({ kind: "unavailable", retry_after: 5 }, "All view slots are busy. Retry after 5 s."))).toBe("HTTP 503: All view slots are busy. Retry after 5 s.");
    expect(describeHttpError(429, typed({ retry_after: 99999 }))).toBe("HTTP 429: Too many requests to the provider.");
    expect(describeHttpError(429, typed({ retry_after: "30" }))).toBe("HTTP 429: Too many requests to the provider.");
    expect(describeHttpError(429, typed({ retry_after: 0 }))).toBe("HTTP 429: Too many requests to the provider.");
  });

  it("leaves an ordinary error as it was", () => {
    expect(describeHttpError(502, typed({ kind: "upstream", retryable: true }, "The source is not reachable."))).toBe("HTTP 502: The source is not reachable.");
    expect(describeHttpError(500, JSON.stringify({ detail: "Unexpected error." }))).toBe("HTTP 500: Unexpected error.");
  });
});
