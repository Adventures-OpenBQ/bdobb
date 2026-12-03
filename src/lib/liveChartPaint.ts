// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { UdfBar } from "./udf";

export type CandlePaint = { kind: "replace" | "update"; bars: UdfBar[] };

function equal(a: UdfBar, b: UdfBar) {
  return a.time === b.time && a.open === b.open && a.high === b.high &&
    a.low === b.low && a.close === b.close && a.volume === b.volume;
}

/** The series update API can replace its last candle or append later ones. */
export function nextPaint(previous: UdfBar[], bars: UdfBar[]): CandlePaint | null {
  if (previous.length === 0 || previous.length > bars.length) return { kind: "replace", bars };
  const tail = previous.length - 1;
  for (let i = 0; i < tail; i++) {
    if (!equal(previous[i], bars[i])) return { kind: "replace", bars };
  }
  if (previous[tail].time !== bars[tail].time) return { kind: "replace", bars };
  const from = equal(previous[tail], bars[tail]) ? tail + 1 : tail;
  return from < bars.length ? { kind: "update", bars: bars.slice(from) } : null;
}
