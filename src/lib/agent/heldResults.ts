// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { isRecord } from "../isRecord";

/**
 * Tool results too large to send whole. The model gets the leading part and a
 * `result_id`; the rest stays here, in memory, and is read back in pages with
 * the local `read_result` tool. Nothing is written to disk: a restart or
 * Clear forgets every id, and read_result then says to run the call again.
 */
export type HeldResult =
  | { kind: "text"; origin: HeldOrigin; label: string; text: string }
  | { kind: "rows"; origin: HeldOrigin; label: string; rows: unknown[] };

/** `widget` results are card data, so read_result gates them on Context sharing like get_widget_data. */
export type HeldOrigin = "widget" | "tool";

/** Oldest results are dropped past either bound. */
export const MAX_HELD_RESULTS = 16;
export const MAX_HELD_CHARS = 32_000_000;

/** A page of text: default and ceiling, in characters. */
export const DEFAULT_PAGE_CHARS = 20_000;
export const MAX_PAGE_CHARS = 50_000;
/** A page of rows: default and ceiling. */
export const DEFAULT_PAGE_ROWS = 200;
export const MAX_PAGE_ROWS = 2_000;
/** Matches returned by one text search, and the characters of context around each. */
export const MAX_TEXT_MATCHES = 20;
export const MATCH_CONTEXT_CHARS = 300;

const held = new Map<string, { result: HeldResult; chars: number }>();
let seq = 0;
let generation = 0;

/** Captured before asynchronous work so Clear also invalidates late writers. */
export const heldResultsGeneration = (): number => generation;

function sizeOf(result: HeldResult): number {
  return result.kind === "text" ? result.text.length : (JSON.stringify(result.rows) ?? "").length;
}

/** Keeps `result` and returns its id, or undefined when one result alone is over the store's bound. */
export function holdResult(result: HeldResult, expectedGeneration = generation): string | undefined {
  if (expectedGeneration !== generation) return undefined;
  const chars = sizeOf(result);
  if (chars > MAX_HELD_CHARS) return undefined;
  const id = `r${++seq}`;
  held.set(id, { result, chars });
  let total = 0;
  for (const entry of held.values()) total += entry.chars;
  // A Map iterates in insertion order, so the first key is the oldest.
  while (held.size > MAX_HELD_RESULTS || total > MAX_HELD_CHARS) {
    const oldest = held.keys().next().value;
    if (oldest === undefined || oldest === id) break;
    total -= held.get(oldest)?.chars ?? 0;
    held.delete(oldest);
  }
  return id;
}

export function heldResult(id: string): HeldResult | undefined {
  return held.get(id)?.result;
}

/** Clear, and tests. Ids are not reused, so a stale id can never name a newer result. */
export function forgetHeldResults(): void {
  held.clear();
  generation++;
}

function wholeNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * One page of a held result, as read_result answers it. `query` searches
 * rather than pages: a text result returns each match with context, a rows
 * result returns the matching rows (then paged by offset and limit).
 */
export function readHeldResult(result: HeldResult, args: Record<string, unknown>): Record<string, unknown> {
  const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
  if (result.kind === "text") {
    const total = result.text.length;
    if (query !== "") {
      const hay = result.text.toLowerCase();
      const matches: { offset: number; text: string }[] = [];
      let found = 0;
      for (let at = hay.indexOf(query); at !== -1; at = hay.indexOf(query, at + query.length)) {
        found++;
        if (matches.length < MAX_TEXT_MATCHES) {
          const start = Math.max(0, at - MATCH_CONTEXT_CHARS);
          matches.push({ offset: at, text: result.text.slice(start, at + query.length + MATCH_CONTEXT_CHARS) });
        }
      }
      return { kind: "text", label: result.label, total_chars: total, total_matches: found, returned_matches: matches.length, matches };
    }
    const offset = wholeNumber(args.offset, 0, 0, total);
    const limit = wholeNumber(args.limit, DEFAULT_PAGE_CHARS, 1, MAX_PAGE_CHARS);
    const end = Math.min(total, offset + limit);
    return {
      kind: "text",
      label: result.label,
      total_chars: total,
      offset,
      returned_chars: end - offset,
      ...(end < total ? { next_offset: end } : {}),
      text: result.text.slice(offset, end),
    };
  }
  const rows = query === "" ? result.rows : result.rows.filter((row) => (JSON.stringify(row) ?? "").toLowerCase().includes(query));
  const offset = wholeNumber(args.offset, 0, 0, rows.length);
  const limit = wholeNumber(args.limit, DEFAULT_PAGE_ROWS, 1, MAX_PAGE_ROWS);
  const page = rows.slice(offset, offset + limit);
  return {
    kind: "rows",
    label: result.label,
    total_rows: result.rows.length,
    ...(query === "" ? {} : { matching_rows: rows.length }),
    offset,
    returned_rows: page.length,
    ...(offset + page.length < rows.length ? { next_offset: offset + page.length } : {}),
    rows: page,
  };
}

/** True for a read_result page that carries held data (not a refusal), so the caller brackets it as untrusted. */
export function isHeldPage(value: unknown): boolean {
  return isRecord(value) && (value.kind === "text" || value.kind === "rows") && value.error === undefined;
}
