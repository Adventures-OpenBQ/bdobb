// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// @vitest-environment node
import { createRequire } from 'node:module';
import { createDuckDB, NODE_RUNTIME, VoidLogger } from '@duckdb/duckdb-wasm/blocking';
import { expect, test } from 'vitest';
import { valuationDefinition as valuation } from './fixtures';
import { assertOutputNames, checkSql } from './policy';

const query = (sql: string) => ({ ...valuation, sql });
const presentedJoin = query(`WITH "Holdings" AS (SELECT * FROM holdings.presented)
  SELECT a.symbol, b.symbol AS other FROM holdings a
  JOIN (SELECT * FROM "HOLDINGS"."Presented") b USING (symbol)`);
const totals = query(`SELECT sum(market_value) AS portfolio,
    sum(market_value) FILTER (WHERE _selected = 1) AS chosen FROM holdings`);
const literal = query(`SELECT 'a'';--' AS "a"";b" FROM holdings;`);
const forbidden = [
  'SELECT * FROM unknown', 'SELECT * FROM holdings.other', 'SELECT * FROM main.holdings',
  'SELECT * FROM information_schema.tables', 'SELECT * FROM "holdings.presented"',
  'SELECT * FROM holdings.selected.t', 'SELECT * FROM duckdb_tables()',
  "SELECT * FROM 'file.csv'", "SELECT * FROM read_csv('x')", "SELECT * FROM query('select 1')",
  'SELECT * FROM holdings; SELECT 2', 'SELECT * FROM holdings;;', 'SET threads=2',
  'INSTALL httpfs', 'LOAD httpfs', 'DELETE FROM holdings', 'SELECT * INTO t FROM holdings',
  'WITH RECURSIVE x AS (SELECT * FROM x) SELECT * FROM x',
  'WITH x AS (SELECT * FROM x) SELECT * FROM x',
  'WITH x AS (SELECT * FROM y), y AS (SELECT * FROM holdings) SELECT * FROM x',
  'SELECT * FROM (WITH x AS (SELECT * FROM holdings) SELECT * FROM x) a JOIN x USING (symbol)',
  "SELECT sum(coalesce(current_setting('threads'),0)) FROM holdings",
  "SELECT * FROM holdings WHERE EXISTS (SELECT * FROM read_parquet('x'))",
  'SELECT (SELECT * FROM secret) FROM holdings', 'SELECT "current_user" FROM holdings',
  'SELECT "read_blob"(symbol) FROM holdings', 'SELECT x.foo() FROM holdings',
  'SELECT a.symbol, b."SYMBOL" FROM holdings a JOIN holdings b USING(symbol)',
  'SELECT symbol AS x, symbol AS "X" FROM holdings', 'SELECT 1 AS x, 2 AS x',
  'SELECT count(*), COUNT(*) FROM holdings', 'SELECT 1, 1 FROM holdings',
  'SELECT SUM(x) FILTER (WHERE bad(x)) FROM holdings',
  'SELECT row_number() OVER (ORDER BY bad()) FROM holdings',
  'SELECT * FROM holdings JOIN prices ON bad()',
  'SELECT * FROM holdings WHERE symbol IN (SELECT symbol FROM bad)',
  'SELECT * FROM holdings SEMI JOIN companies USING (symbol)',
  'SELECT * FROM holdings ANTI JOIN companies USING (symbol)',
  'SELECT * FROM holdings ASOF JOIN companies ON holdings.quantity >= companies.quantity',
  'SELECT * FROM holdings ORDER BY ALL', 'SELECT symbol FROM holdings GROUP BY ALL',
  'SELECT count(*) FROM holdings UNION SELECT 1', 'SELECT * FROM holdings\0',
].map(query);

test('scopePolicy', () => {
  expect(checkSql(valuation).presentedAliases).toEqual([]);
  expect(checkSql(presentedJoin).presentedAliases).toEqual(['holdings']);
  for (const d of forbidden) expect(() => checkSql(d), d.sql).toThrow();
  expect(() => checkSql({ ...valuation, sources: [{ alias: 'holdings', missing: true }] })).toThrow();
});

test.each([
  '+ '.repeat(65) + 'quantity',
  'CASE WHEN true THEN '.repeat(65) + 'quantity' + ' END'.repeat(65),
  'NOT '.repeat(5000) + 'true',
])('recursion has a policy limit', value => {
  expect(() => checkSql(query('SELECT ' + value + ' FROM holdings'))).toThrow('Unsupported linked SQL');
});

test('canonical queries agree with DuckDB-Wasm 1.32.0, including shadowing and duplicate names', async () => {
  const mainModule = createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm');
  const db = await createDuckDB({ mvp: { mainModule, mainWorker: '' } }, new VoidLogger(), NODE_RUNTIME);
  await db.instantiate();
  const c = db.connect();
  try {
    c.query(`CREATE TABLE holdings AS SELECT 'A' symbol, 'A1' lot_id, 2 quantity, 1 _selected, 20 market_value, 'shadow' AS "ALL";
      CREATE SCHEMA holdings;
      CREATE VIEW holdings.selected AS SELECT * FROM holdings;
      CREATE TABLE holdings.presented AS SELECT 'B' symbol;
      CREATE SCHEMA prices;
      CREATE TABLE prices.filtered AS SELECT 'A' symbol, DATE '2026-12-15' trade_date, 10 AS close;
      CREATE TABLE companies AS SELECT 'A' symbol, 'Tech' sector`);
    for (const d of [valuation, presentedJoin, totals, literal,
      query('SELECT quantity ISNULL, quantity NOTNULL FROM holdings'),
      query('SELECT ALL symbol FROM holdings'),
      query('SELECT "ALL" AS "ISNULL" FROM holdings'),
      query('WITH holdings AS (SELECT * FROM holdings) SELECT symbol FROM holdings'),
      query('SELECT a.symbol FROM holdings a JOIN holdings b USING(symbol)'),
      query('SELECT symbol, count(*) AS n FROM holdings GROUP BY symbol HAVING count(*) > 0 ORDER BY n LIMIT 1'),
      query('SELECT CASE WHEN _selected = 1 THEN CAST(quantity AS double) ELSE 0 END AS n FROM holdings'),
      query('SELECT * FROM holdings WHERE symbol IN (SELECT symbol FROM companies)'),
      query('SELECT symbol FROM holdings WHERE quantity > (SELECT avg(quantity) FROM holdings)'),
    ]) {
      const checked = checkSql(d);
      const original = c.query(d.sql);
      const emitted = c.query(checked.sql);
      expect(emitted.schema.fields.map(String)).toEqual(original.schema.fields.map(String));
      expect(emitted.toArray().map(String)).toEqual(original.toArray().map(String));
    }
    const duplicate = checkSql(query('SELECT * FROM holdings a CROSS JOIN holdings b'));
    const names = c.query('DESCRIBE ' + duplicate.sql).toArray().map(row => row.column_name);
    expect(() => assertOutputNames(names)).toThrow();
    expect(names).toEqual(c.query(duplicate.sql).schema.fields.map(field => field.name));
  } finally {
    c.close();
    db.reset();
  }
});

test('permits calendar extraction from cast dates for monthly return grids', () => {
  const sql = 'SELECT year(CAST("date" AS DATE)) AS yr, month(CAST("date" AS DATE)) AS mo FROM prices';
  expect(checkSql(query(sql)).sql).toMatch(/year .*month /);
});
