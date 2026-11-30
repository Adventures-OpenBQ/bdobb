// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { StatementBindings, StatementTemplate } from './types';

type Line = StatementTemplate['lines'][number];

/**
 * Whether a template line can carry a value under these bindings. One rule,
 * asked by the compiler (which lines a Statement outputs) and by the panel
 * (which lines it draws), so the two cannot disagree about what a card has.
 *
 * A long source names its lines in its rows, so every line may appear. A wide
 * source has a line only where a column is mapped to it; a required line and a
 * formula are always there, the first to say it is missing, the second because
 * it is computed.
 */
export function availableLineIds(template: StatementTemplate, bindings: Pick<StatementBindings, 'shape' | 'mappings'>): Set<string> {
  if (bindings.shape === 'long') return new Set(template.lines.map((line) => line.id));
  const mapped = new Set(bindings.mappings.map((mapping) => mapping.lineId));
  return new Set(template.lines.filter((line: Line) => mapped.has(line.id) || line.required || line.formula !== undefined).map((line) => line.id));
}
