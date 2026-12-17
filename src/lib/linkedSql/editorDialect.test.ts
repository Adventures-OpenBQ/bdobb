// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import { duckdbDialect } from './editorDialect';

describe('duckdbDialect', () => {
  it('keywords include DuckDB words and exclude column-like PostgreSQL words', () => {
    const words = new Set(duckdbDialect.spec.keywords!.split(' '));
    for (const w of ['qualify', 'asof', 'pivot', 'exclude', 'describe']) expect(words).toContain(w);
    for (const w of ['close', 'symbol', 'sector', 'quantity']) expect(words).not.toContain(w);
    expect(duckdbDialect.spec.types!.split(' ')).toContain('hugeint');
  });
});
