// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// Editor support for linked SQL: completion built from source metadata (never
// rows) and the ranges the unknown-source lint marks. LinkedSqlParameters
// loads this eagerly, so it may import CodeMirror types only. The dialect,
// which needs CodeMirror code, lives in editorDialect.ts beside the lazy editor.
import type { Completion } from '@codemirror/autocomplete';
import type { SQLNamespace } from '@codemirror/lang-sql';

export type SourceField = { name: string; dtype: string };
export type SourceFields = { alias: string; input?: SourceField[]; presented?: SourceField[] };

const VIEWS = ['filtered', 'selected', 'presented'] as const;
const FLAGS = ['_row_id', '_filtered', '_selected'] as const;
type Level = Record<string, { self: Completion; children: Record<string, never> | Level }>;

const field = (f: SourceField): Level[string] =>
  ({ self: { label: f.name, detail: f.dtype, type: 'property', boost: 3 }, children: {} });
const flag = (name: string): Level[string] =>
  ({ self: { label: name, detail: 'flag', type: 'constant', boost: 1 }, children: {} });

function columns(fields: SourceField[] | undefined, flags: boolean): Level {
  const level: Level = {};
  for (const f of fields ?? []) level[f.name] = field(f);
  if (flags) for (const name of FLAGS) level[name] = flag(name);
  return level;
}

// alias → fields first (boost 3), then its views (2), then the flag columns
// (1). Each view completes its own columns: input names for base, filtered and
// selected; presented names for presented.
export function sqlNamespace(sources: SourceFields[]): SQLNamespace {
  const ns: Level = {};
  for (const s of sources) {
    const level = columns(s.input, true);
    for (const view of VIEWS) level[view] = {
      self: { label: view, detail: 'view', type: 'type', boost: 2 },
      children: view === 'presented' ? columns(s.presented, false) : columns(s.input, true),
    };
    ns[s.alias] = { self: { label: s.alias, detail: 'source', type: 'type' }, children: level };
  }
  return ns as SQLNamespace;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every occurrence of the alias as an identifier, bare or double-quoted,
// outside string literals and comments. Case-insensitive, as DuckDB is.
export function aliasRanges(sql: string, alias: string): { from: number; to: number }[] {
  const name = escape(alias);
  const token = new RegExp(`'(?:[^']|'')*'|--[^\\n]*|/\\*[\\s\\S]*?\\*/|"((?:[^"]|"")*)"|([A-Za-z_][A-Za-z0-9_$]*)`, 'g');
  const exact = new RegExp(`^${name}$`, 'i');
  const ranges: { from: number; to: number }[] = [];
  for (const m of sql.matchAll(token)) {
    const quoted = m[1]?.replaceAll('""', '"');
    if ((quoted !== undefined && exact.test(quoted)) || (m[2] !== undefined && exact.test(m[2])))
      ranges.push({ from: m.index, to: m.index + m[0].length });
  }
  return ranges;
}
