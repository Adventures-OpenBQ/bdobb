// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { Completion } from '@codemirror/autocomplete';
import { describe, expect, it } from 'vitest';
import { aliasRanges, duckdbDialect, sqlNamespace } from './editorLanguage';

type Node = { self: Completion; children: Record<string, Node> | readonly Completion[] };
const children = (ns: unknown, name: string) => (ns as Record<string, Node>)[name].children as Record<string, Node>;
const labels = (level: Record<string, Node>) =>
  Object.values(level).map(n => n.self).sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0)).map(c => c.label);

describe('duckdbDialect', () => {
  it('keywords include DuckDB words and exclude column-like PostgreSQL words', () => {
    const words = new Set(duckdbDialect.spec.keywords!.split(' '));
    for (const w of ['qualify', 'asof', 'pivot', 'exclude', 'describe']) expect(words).toContain(w);
    for (const w of ['close', 'symbol', 'sector', 'quantity']) expect(words).not.toContain(w);
    expect(duckdbDialect.spec.types!.split(' ')).toContain('hugeint');
  });
});

describe('sqlNamespace', () => {
  it('orders fields, then views, then the flag columns', () => {
    const ns = sqlNamespace([{ alias: 'holdings', input: [{ name: 'lot_id', dtype: 'VARCHAR' }] }]);
    const level = children(ns, 'holdings');
    expect(labels(level)).toEqual(['lot_id', 'filtered', 'selected', 'presented', '_row_id', '_filtered', '_selected']);
    expect(level.lot_id.self).toMatchObject({ boost: 3, detail: 'VARCHAR' });
    for (const v of ['filtered', 'selected', 'presented']) expect(level[v].self.boost).toBe(2);
    for (const f of ['_row_id', '_filtered', '_selected']) expect(level[f].self.boost).toBe(1);
  });

  it('offers views and flag columns for a source with no inspected fields', () => {
    const level = children(sqlNamespace([{ alias: 'prices' }]), 'prices');
    expect(labels(level)).toEqual(['filtered', 'selected', 'presented', '_row_id', '_filtered', '_selected']);
  });

  it('completes the presented view with presented names', () => {
    const ns = sqlNamespace([{ alias: 'holdings', input: [{ name: 'lot_id', dtype: 'VARCHAR' }],
      presented: [{ name: 'Lot', dtype: 'VARCHAR' }] }]);
    const presented = children(ns, 'holdings').presented.children as Record<string, Node>;
    expect(Object.keys(presented)).toEqual(['Lot']);
    const filtered = children(ns, 'holdings').filtered.children as Record<string, Node>;
    expect(Object.keys(filtered)).toEqual(['lot_id', '_row_id', '_filtered', '_selected']);
  });
});

describe('aliasRanges', () => {
  it('finds bare and quoted occurrences of the alias', () => {
    expect(aliasRanges('SELECT * FROM profiles p JOIN x ON profiles.id=1', 'profiles'))
      .toEqual([{ from: 14, to: 22 }, { from: 35, to: 43 }]);
    expect(aliasRanges('SELECT * FROM "profiles"', 'profiles')).toEqual([{ from: 14, to: 24 }]);
  });

  it('ignores longer identifiers and string literals', () => {
    expect(aliasRanges("SELECT profiles_2.a, 'profiles' FROM profiles_2", 'profiles')).toEqual([]);
  });
});
