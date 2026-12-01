// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { availableLineIds } from './availability';
import { statementTemplate } from './catalog';
import { statementOwnedIds } from './types';

const template = statementTemplate('income', '1.1.0')!;
const ids = statementOwnedIds(template);

it('a wide source has the lines it maps, the required ones and the formulas', () => {
  const mapped = ids.line('total_revenue');
  const available = availableLineIds(template, { shape: 'wide', mappings: [{ sourceFieldId: 'total_revenue', lineId: mapped }] });
  const expected = template.lines.filter((line) => line.id === mapped || line.required || line.formula !== undefined).map((line) => line.id);
  expect([...available].sort()).toEqual(expected.sort());
  expect(available.has(mapped)).toBe(true);
  expect(available.size).toBeLessThan(template.lines.length);
});

it('a long source names its own lines, so every line may appear', () => {
  expect(availableLineIds(template, { shape: 'long', mappings: [] }).size).toBe(template.lines.length);
});
