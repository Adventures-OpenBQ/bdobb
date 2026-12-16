// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { BUILTIN_BACKEND_ID, LINKED_TABLE_ID } from '../builtins';
import type { DashboardCard } from '../types';
export type SqlBinding = { alias: string; sourceWidgetId: string } | { alias: string; missing: true };
export type SqlDefinition = { version: 1; sources: SqlBinding[]; sql: string };

// @duckdb/duckdb-wasm 1.32.0 (v1.4.3). Refresh when upgrading with
// SELECT keyword_name FROM duckdb_keywords() ORDER BY keyword_name.
const reserved = new Set(`
  abort absolute access action add admin after aggregate all also alter always analyse analyze and
  anti any array as asc asof assertion assignment asymmetric at attach attribute authorization
  backward before begin between bigint binary bit boolean both by cache call called cascade cascaded
  case cast catalog centuries century chain char character characteristics check checkpoint class
  close cluster coalesce collate collation column columns comment comments commit committed
  compression concurrently configuration conflict connection constraint constraints content continue
  conversion copy cost create cross csv cube current cursor cycle data database day days deallocate
  dec decade decades decimal declare default defaults deferrable deferred definer delete delimiter
  delimiters depends desc describe detach dictionary disable discard distinct do document domain
  double drop each else enable encoding encrypted end enum error escape event except exclude excluding
  exclusive execute exists explain export export_state extension extensions external extract false
  family fetch filter first float following for force foreign forward freeze from full function
  functions generated glob global grant granted group grouping grouping_id groups handler having
  header hold hour hours identity if ignore ilike immediate immutable implicit import in include
  including increment index indexes inherit inherits initially inline inner inout input insensitive
  insert install instead int integer intersect interval into invoker is isnull isolation join json key
  label lambda language large last lateral leading leakproof left level like limit listen load local
  location lock locked logged macro map mapping match matched materialized maxvalue merge method
  microsecond microseconds millennia millennium millisecond milliseconds minute minutes minvalue mode
  month months move name names national natural nchar new next no none not nothing notify notnull
  nowait null nullif nulls numeric object of off offset oids old on only operator option options or
  order ordinality others out outer over overlaps overlay overriding owned owner parallel parser
  partial partition partitioned passing password percent persistent pivot pivot_longer pivot_wider
  placing plans policy position positional pragma preceding precision prepare prepared preserve
  primary prior privileges procedural procedure program publication qualify quarter quarters quote
  range read real reassign recheck recursive ref references referencing refresh reindex relative
  release rename repeatable replace replica reset respect restart restrict returning returns revoke
  right role rollback rollup row rows rule sample savepoint schema schemas scope scroll search second
  seconds secret security select semi sequence sequences serializable server session set setof sets
  share show similar simple skip smallint snapshot some sorted source sql stable standalone start
  statement statistics stdin stdout storage stored strict strip struct subscription substring
  summarize symmetric sysid system table tables tablesample tablespace target temp template temporary
  text then ties time timestamp to trailing transaction transform treat trigger trim true truncate
  trusted try_cast type types unbounded uncommitted unencrypted union unique unknown unlisten unlogged
  unpack unpivot until update use user using vacuum valid validate validator value values varchar
  variable variadic varying verbose version view views virtual volatile week weeks when where
  whitespace window with within without work wrapper write xml xmlattributes xmlconcat xmlelement
  xmlexists xmlforest xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable year years yes zone
`.trim().split(/\s+/));
reserved.delete('source'); // The default binding in SELECT * FROM source.presented.
const internalNames = new Set([
  'memory', 'information_schema', 'bdobb', 'pg_catalog', 'duckdb', 'main',
  'current_catalog', 'current_date', 'current_role', 'current_time', 'current_timestamp',
  'current_user', 'localtime', 'localtimestamp', 'session_user',
]);

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Structural validation only. Query policy and execution trust are separate gates. */
export function validateDefinition(raw: unknown, local: boolean): SqlDefinition {
  if (!record(raw) || raw.version !== 1 || typeof raw.sql !== 'string' || !raw.sql.trim()
      || !Array.isArray(raw.sources) || !raw.sources.length || Object.keys(raw).length !== 3)
    throw new Error('Invalid linked SQL definition');
  const aliases = new Set<string>(), ids = new Set<string>();
  const sources: SqlBinding[] = [];
  for (const binding of raw.sources) {
    if (!record(binding) || typeof binding.alias !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(binding.alias))
      throw new Error('Invalid source alias');
    const { alias, sourceWidgetId } = binding;
    const key = alias.toLowerCase();
    if (aliases.has(key) || reserved.has(key) || internalNames.has(key) || /^(duckdb|pg|bdobb)_/.test(key))
      throw new Error('Duplicate or reserved source alias');
    aliases.add(key);
    if (Object.keys(binding).length !== 2) throw new Error('Invalid source binding');
    if (local && binding.missing === true && !('sourceWidgetId' in binding)) {
      sources.push({ alias, missing: true });
      continue;
    }
    if (typeof sourceWidgetId !== 'string' || !sourceWidgetId.trim() || ids.has(sourceWidgetId))
      throw new Error('Missing or duplicate source identity');
    ids.add(sourceWidgetId);
    sources.push({ alias, sourceWidgetId });
  }
  return { version: 1, sources, sql: raw.sql };
}

/** Missing local bindings retain their alias but have no live edge. */
export function parentIds(card: DashboardCard): string[] {
  if (card.linkedSql === undefined) return card.linkedSource ? [card.linkedSource.sourceWidgetId] : [];
  if (card.backendId !== BUILTIN_BACKEND_ID || card.widgetId !== LINKED_TABLE_ID || card.linkedSource
      || ("queryBinding" in card) || card.managedSource || card.linkedChart || ("linkedMetric" in card))
    throw new Error('Linked SQL requires an exclusive linked table');
  const ids = validateDefinition(card.linkedSql, true).sources.flatMap(s => 'sourceWidgetId' in s ? [s.sourceWidgetId] : []);
  if (ids.includes(card.id)) throw new Error('Linked SQL dependency cycle');
  return ids;
}
