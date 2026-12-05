// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { isRecord } from "./isRecord";

// Plotly 6 serializes numeric columns as little-endian typed arrays. The IMF
// figures use both that representation and ordinary JSON arrays in one trace.
export function numbers(input: unknown): number[] | undefined {
  if (Array.isArray(input)) return input.every(Number.isFinite) ? input as number[] : undefined;
  if (!isRecord(input) || typeof input.bdata !== "string" || input.bdata.length > 1_100_000) return;
  const types = {f8: Float64Array, f4: Float32Array, i4: Int32Array, u4: Uint32Array,
    i2: Int16Array, u2: Uint16Array, i1: Int8Array, u1: Uint8Array};
  if (typeof input.dtype !== "string" || !Object.hasOwn(types, input.dtype)) return;
  const Type = types[input.dtype as keyof typeof types];
  try {
    const bytes = Uint8Array.from(atob(input.bdata), c => c.charCodeAt(0));
    const values = Array.from(new Type(bytes.buffer));
    return values.every(Number.isFinite) ? values : undefined;
  } catch { return; }
}

// IMF uses bold, breaks and padding in its Plotly hover text. Return only
// text to the add-in. No provider markup is inserted into the document.
export function plain(value: string): string {
  return value.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&")
    .split("\n").map(line => line.trim().replace(/[ \t]+/g, " ")).join("\n").trim();
}
