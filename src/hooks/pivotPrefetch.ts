// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { RowRequest } from '../lib/tableExecution/types';

export interface PivotMotion {
  top: number;
  time: number;
  direction: 1 | -1;
  streak: number;
}

// Keep scroll history local to one table revision. Ignore small layout
// corrections and never treat a scrollbar jump as sustained motion.
export function adjacentPages(
  motion: PivotMotion, top: number, now: number, pages: RowRequest[], count: number, size: number,
): RowRequest[] {
  const delta = top - motion.top;
  const distance = Math.abs(delta);
  const elapsed = Math.max(8, now - motion.time);
  if (distance >= 48) {
    const direction = delta > 0 ? 1 : -1;
    const fast = distance <= 480 && distance / elapsed >= 4;
    const continuing = direction === motion.direction && elapsed <= 60;
    motion.streak = fast ? (continuing ? motion.streak + 1 : 1) : 0;
    motion.direction = direction;
    motion.top = top;
    motion.time = now;
  }
  if (!pages.length || pages.some(p => p.groupPath.length)) return [];
  const depth = motion.streak >= 3 && now - motion.time < 100 ? 2 : 1;
  const offsets = pages.map(p => p.offset);
  const edge = motion.direction > 0 ? Math.max(...offsets) : Math.min(...offsets);
  const targets: RowRequest[] = [];
  for (let step = 1; step <= depth; step++) {
    const offset = edge + step * motion.direction * size;
    if (offset >= 0 && offset < count) targets.push({ groupPath: [], offset, limit: size });
  }
  return targets;
}
