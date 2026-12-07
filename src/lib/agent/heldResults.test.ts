// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_CHARS,
  MATCH_CONTEXT_CHARS,
  MAX_HELD_RESULTS,
  MAX_PAGE_CHARS,
  MAX_PAGE_ROWS,
  MAX_TEXT_MATCHES,
  forgetHeldResults,
  heldResult,
  holdResult,
  isHeldPage,
  readHeldResult,
  type HeldResult,
} from "./heldResults";

const text = (t: string): HeldResult => ({ kind: "text", origin: "tool", label: "t", text: t });
const rows = (r: unknown[]): HeldResult => ({ kind: "rows", origin: "widget", label: "w", rows: r });

describe("the held-result store", () => {
  beforeEach(() => forgetHeldResults());

  it("gives each result its own id and never reuses one after forgetting", () => {
    const a = holdResult(text("a"))!;
    const b = holdResult(text("b"))!;
    expect(a).not.toBe(b);
    expect(heldResult(a)).toMatchObject({ text: "a" });
    forgetHeldResults();
    expect(heldResult(a)).toBeUndefined();
    const c = holdResult(text("c"))!;
    expect([a, b]).not.toContain(c);
  });

  it("drops the oldest result past MAX_HELD_RESULTS", () => {
    const ids = Array.from({ length: MAX_HELD_RESULTS + 2 }, (_, i) => holdResult(text(String(i)))!);
    expect(heldResult(ids[0])).toBeUndefined();
    expect(heldResult(ids[1])).toBeUndefined();
    expect(heldResult(ids[2])).toBeDefined();
    expect(heldResult(ids.at(-1)!)).toBeDefined();
  });
});

describe("readHeldResult on text", () => {
  const body = "0123456789".repeat(6000); // 60,000 characters

  it("pages by characters and says where to continue", () => {
    const first = readHeldResult(text(body), {});
    expect(first).toMatchObject({ kind: "text", total_chars: 60_000, offset: 0, returned_chars: DEFAULT_PAGE_CHARS, next_offset: DEFAULT_PAGE_CHARS });
    expect(first.text).toBe(body.slice(0, DEFAULT_PAGE_CHARS));
    const last = readHeldResult(text(body), { offset: 55_000, limit: 10_000 });
    expect(last).toMatchObject({ offset: 55_000, returned_chars: 5_000 });
    expect(last.next_offset).toBeUndefined();
  });

  it("bounds limit and offset rather than refusing them", () => {
    expect(readHeldResult(text(body), { limit: 10_000_000 }).returned_chars).toBe(MAX_PAGE_CHARS);
    expect(readHeldResult(text(body), { offset: -5, limit: 0 })).toMatchObject({ offset: 0, returned_chars: 1 });
    expect(readHeldResult(text(body), { offset: 999_999 })).toMatchObject({ offset: 60_000, returned_chars: 0 });
    expect(readHeldResult(text(body), { offset: "x", limit: Number.NaN })).toMatchObject({ offset: 0, returned_chars: DEFAULT_PAGE_CHARS });
  });

  it("searches case-insensitively and returns each match with context", () => {
    const hay = `${"a".repeat(1000)}Needle${"b".repeat(1000)}needle`;
    const found = readHeldResult(text(hay), { query: "NEEDLE" }) as { total_matches: number; matches: { offset: number; text: string }[] };
    expect(found.total_matches).toBe(2);
    expect(found.matches.map((m) => m.offset)).toEqual([1000, 2006]);
    expect(found.matches[0].text).toBe(hay.slice(1000 - MATCH_CONTEXT_CHARS, 1006 + MATCH_CONTEXT_CHARS));
  });

  it("counts every match but returns at most MAX_TEXT_MATCHES", () => {
    const found = readHeldResult(text("ab ".repeat(100)), { query: "ab" });
    expect(found).toMatchObject({ total_matches: 100, returned_matches: MAX_TEXT_MATCHES });
  });

  it("answers a search with no match as zero matches", () => {
    expect(readHeldResult(text("abc"), { query: "zzz" })).toMatchObject({ total_matches: 0, matches: [] });
  });
});

describe("readHeldResult on rows", () => {
  const data = Array.from({ length: 450 }, (_, i) => ({ i, symbol: i % 2 === 0 ? "AAPL" : "MSFT" }));

  it("pages by rows", () => {
    expect(readHeldResult(rows(data), {})).toMatchObject({ kind: "rows", total_rows: 450, offset: 0, returned_rows: 200, next_offset: 200 });
    const last = readHeldResult(rows(data), { offset: 400 });
    expect(last).toMatchObject({ offset: 400, returned_rows: 50 });
    expect(last.next_offset).toBeUndefined();
    expect(readHeldResult(rows(data), { limit: 1_000_000 }).returned_rows).toBe(Math.min(450, MAX_PAGE_ROWS));
  });

  it("filters to the rows that contain the query, then pages those", () => {
    const found = readHeldResult(rows(data), { query: "msft", limit: 10 });
    expect(found).toMatchObject({ total_rows: 450, matching_rows: 225, returned_rows: 10, next_offset: 10 });
    expect((found.rows as { symbol: string }[]).every((r) => r.symbol === "MSFT")).toBe(true);
  });
});

describe("isHeldPage", () => {
  it("is true for a page and false for a refusal or anything else", () => {
    expect(isHeldPage(readHeldResult(text("abc"), {}))).toBe(true);
    expect(isHeldPage(readHeldResult(rows([1]), {}))).toBe(true);
    expect(isHeldPage({ error: { code: "UNKNOWN_RESULT", message: "x" } })).toBe(false);
    expect(isHeldPage(null)).toBe(false);
  });
});
