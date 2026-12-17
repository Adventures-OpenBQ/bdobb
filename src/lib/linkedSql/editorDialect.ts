// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// The DuckDB dialect for the lazy SQL editor. Only SqlCodeEditor imports it,
// so @codemirror/lang-sql stays out of the entry chunk.
import { PostgreSQL, SQLDialect } from '@codemirror/lang-sql';

// PostgreSQL's grammar plus DuckDB's words. Column names the fixtures and
// common portfolio queries use are dropped from the keyword list so they
// highlight as identifiers.
const notKeywords = new Set(['close', 'symbol', 'sector', 'quantity']);
export const duckdbDialect = SQLDialect.define({
  ...PostgreSQL.spec,
  keywords: PostgreSQL.spec.keywords!.split(' ').filter(w => !notKeywords.has(w)).join(' ') +
    ' qualify asof positional pivot unpivot exclude replace columns describe summarize',
  types: PostgreSQL.spec.types + ' hugeint ubigint uinteger usmallint utinyint list struct map union varchar',
});
