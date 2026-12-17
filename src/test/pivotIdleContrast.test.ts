// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, it } from 'vitest';
import { readPivotIdleContrast } from '../../e2e/helpers/pivotIdleContrast';

afterEach(() => document.body.replaceChildren());

function footer() {
  const card = document.createElement('article');
  card.className = 'widget-card';
  card.style.backgroundColor = '#fff';
  const button = document.createElement('button');
  button.style.color = '#000';
  card.append(button);
  return { card, button };
}

it('waits for the footer to belong to a connected card', () => {
  const { card, button } = footer();
  expect(readPivotIdleContrast(button)).toBeNull();
  document.body.append(card);
  expect(readPivotIdleContrast(button)).toBe(21);
});

it('handles a transient detached control without measuring a substitute ancestor', () => {
  const { card, button } = footer();
  document.body.append(card);
  button.remove();
  expect(readPivotIdleContrast(button)).toBeNull();
  document.body.append(button);
  expect(readPivotIdleContrast(button)).toBeNull();
  card.append(button);
  expect(readPivotIdleContrast(button)).toBe(21);
});

it('still reports genuinely insufficient contrast', () => {
  const { card, button } = footer();
  document.body.append(card);
  card.style.backgroundColor = '#000';
  expect(readPivotIdleContrast(button)).toBe(1);
});
