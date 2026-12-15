// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { type SqlDefinition, validateDefinition } from './model';

// Keep SQL identifiers out of generic exceptions and logs. Only the editor
// uses this parsed relation name to guide repair, after relationKey validation.
export class UnknownRelation extends Error {
  constructor(readonly alias: string) { super('Unsupported linked SQL syntax or scope'); }
}

export type CheckedSql = { sql: string; presentedAliases: string[] };

// Restricted grammar for DuckDB-Wasm 1.32.0 (v1.4.3). Only emit parsed
// productions. No raw clauses or unrecognized tokens reach the engine.
type Node = string | Node[] | { identifier: string } | { literal: string };
function render(node: Node): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(render).join(' ');
  if ('identifier' in node) return '"' + node.identifier.replaceAll('"', '""') + '"';
  return "'" + node.literal.replaceAll("'", "''") + "'";
}
function deny(): never { throw new Error('Unsupported linked SQL syntax or scope'); }

// Run this again on DESCRIBE of the direct SELECT before wrapping or
// materializing it. Star expansion and inferred names require the real schema.
export function assertOutputNames(names: string[]): void {
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length)
    throw new Error('Duplicate SQL output name');
}

const functions = new Set(`abs avg ceil coalesce count dense_rank first_value floor greatest if ifnull
  lag last_value lead least lower max min nullif rank round row_number sqrt sum upper length year month`.split(/\s+/));
const special = new Set(`current_catalog current_date current_role current_schema current_time
  current_timestamp current_user localtime localtimestamp session_user user`.split(/\s+/));
// Ambiguous modifiers must never become implicit aliases. In particular
// SEMI JOIN would otherwise be rendered as AS "SEMI" INNER JOIN.
const clauses = new Set(`all isnull notnull asof semi anti natural positional lateral pivot unpivot
  tablesample sample window returning fetch for select with recursive from as where on using inner left right full outer cross join
  group by having qualify order limit offset asc desc nulls first last filter over partition
  union except intersect into and or is not in like exists case when then else end distinct`.split(/\s+/));
const binary = new Set('= != <> <= >= < > + - * / % || and or like'.split(' '));
const types = new Set('bigint integer double real varchar boolean date timestamp'.split(' '));

function tokenize(sql: string): string[] {
  if (sql.length > 65536 || sql.includes('\0')) deny();
  const token = /\s+|--[^\r\n]*|'(?:''|[^'])*'|"(?:""|[^"])*"|[A-Za-z_]\w*|\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?|<>|!=|<=|>=|\|\||[(),.;+*/%<>=-]/y;
  const tokens: string[] = [];
  let depth = 0;
  for (let i = 0; i < sql.length;) {
    const match = token.exec(sql)?.[0] ?? deny();
    if (match === '(' && ++depth > 64) deny();
    if (match === ')' && --depth < 0) deny();
    if (!/^\s|^--/.test(match)) tokens.push(match);
    i = token.lastIndex;
  }
  return tokens;
}

export function checkSql(d: SqlDefinition): CheckedSql {
  const { sources, sql } = validateDefinition(d, false);
  const bindings = new Map(sources.map(s => [s.alias.toLowerCase(), s.alias]));
  const presented = new Set<string>();
  const tokens = tokenize(sql);
  let pos = 0;
  let scope = new Set<string>();
  const raw = () => tokens[pos] ?? '';
  const peek = () => raw().toLowerCase();
  function take(word: string): boolean {
    if (peek() !== word) return false;
    pos++;
    return true;
  }
  function need(word: string) { if (!take(word)) deny(); }
  function identifier() {
    const token = raw();
    if (!token.startsWith('"') && (!/^[a-z_]/i.test(token) || clauses.has(peek()))) deny();
    pos++;
    const identifier = token.startsWith('"') ? token.slice(1,-1).replaceAll('""','"') : token;
    if (!identifier || special.has(identifier.toLowerCase())) deny();
    return { identifier };
  }
  function relationKey(name: string) {
    // DuckDB folds ASCII only. Do not merge Unicode lookalikes with bindings.
    if (!/^[a-z_]\w*$/i.test(name)) deny();
    return name.toLowerCase();
  }
  function alias() {
    if (take('as') || (/^[a-z_"]/i.test(raw()) && !clauses.has(peek()))) return identifier();
  }
  function list(item: () => Node): Node[] {
    const nodes = [item()];
    while (take(',')) nodes.push(',', item());
    return nodes;
  }
  function parens(body: () => Node): Node[] {
    need('(');
    const node = body();
    need(')');
    return ['(', node, ')'];
  }
  function order(): Node[] {
    if (!take('order')) return [];
    need('by');
    return ['ORDER BY', list(() => {
      const item: Node[] = [expr()];
      if (take('asc')) item.push('ASC');
      else if (take('desc')) item.push('DESC');
      if (take('nulls')) item.push('NULLS', take('first') ? 'FIRST' : take('last') ? 'LAST' : deny());
      return item;
    })];
  }
  function call(name: string): Node[] {
    if (!functions.has(name)) deny();
    const result: Node[] = [name, parens(() => {
      if (peek() === ')') return [];
      if (name === 'count' && take('*')) return '*';
      return [take('distinct') ? 'DISTINCT' : '', list(expr)];
    })];
    if (take('filter')) result.push('FILTER', parens(() => {
      need('where');
      return ['WHERE', expr()];
    }));
    if (take('over')) result.push('OVER', parens(() => {
      const window: Node[] = [];
      if (take('partition')) {
        need('by');
        window.push('PARTITION BY', list(expr));
      }
      return [...window, order()];
    }));
    return result;
  }
  // CASE branches and unary operators can nest without parentheses.
  let expressionDepth = 0;
  function atom(): Node {
    if (++expressionDepth > 64) deny();
    const result = operand();
    expressionDepth--;
    return result;
  }
  function operand(): Node {
    if (take('-')) return ['-', atom()];
    if (take('+')) return ['+', atom()];
    if (take('not')) return ['NOT', atom()];
    if (take('exists')) return ['EXISTS', parens(select)];
    if (peek() === '(') return parens(() => ['select','with'].includes(peek()) ? select() : expr());
    if (raw().startsWith("'")) return { literal: tokens[pos++].slice(1,-1).replaceAll("''","'") };
    if (/^\d/.test(raw()) || ['null','true','false'].includes(peek())) return tokens[pos++];
    if (take('cast')) return ['CAST', parens(() => {
      const value = expr();
      need('as');
      if (!types.has(peek())) deny();
      return [value, 'AS', tokens[pos++]];
    })];
    if (take('case')) {
      const result: Node[] = ['CASE'];
      if (peek() !== 'when') deny();
      while (take('when')) {
        result.push('WHEN', expr());
        need('then');
        result.push('THEN', expr());
      }
      if (take('else')) result.push('ELSE', expr());
      need('end');
      return [...result, 'END'];
    }
    const id = identifier();
    if (peek() === '(') return call(id.identifier.toLowerCase());
    if (take('.')) return [id, '.', identifier()];
    return id;
  }
  // Keep DuckDB operator precedence by preserving operator order and
  // explicit grouping. Each operand is independently checked.
  function expr(): Node[] {
    const operands = [atom()];
    for (;;) {
      if (binary.has(peek())) operands.push(tokens[pos++], atom());
      else if (take('isnull')) operands.push('IS NULL');
      else if (take('notnull')) operands.push('IS NOT NULL');
      else if (take('is')) {
        operands.push('IS', take('not') ? 'NOT' : '');
        need('null');
        operands.push('NULL');
      } else if (take('in')) {
        operands.push('IN', parens(() => ['select','with'].includes(peek()) ? select() : list(expr)));
      } else return operands;
    }
  }
  function relation(): Node[] {
    const table: Node[] = [];
    if (peek() === '(') table.push(parens(select));
    else {
      const id = identifier();
      const key = relationKey(id.identifier);
      table.push(id);
      if (take('.')) {
        const binding = bindings.get(key);
        if (!binding) throw new UnknownRelation(id.identifier);
        const view = identifier();
        const name = relationKey(view.identifier);
        if (!['filtered','selected','presented'].includes(name)) deny();
        if (name === 'presented') presented.add(binding);
        table.push('.', view);
      } else if (!scope.has(key) && !bindings.has(key)) throw new UnknownRelation(id.identifier);
    }
    const as = alias();
    if (as) table.push('AS', as);
    return table;
  }
  function joins(): Node[] {
    const nodes: Node[] = [relation()];
    while (['join','cross','left','right','full','inner'].includes(peek())) {
      const kind = peek() === 'join' ? 'inner' : tokens[pos++].toLowerCase();
      if (['left','right','full'].includes(kind)) take('outer');
      need('join');
      nodes.push(kind, 'JOIN', relation());
      if (kind === 'cross') continue;
      if (take('using')) nodes.push('USING', parens(() => list(identifier)));
      else {
        need('on');
        nodes.push('ON', expr());
      }
    }
    return nodes;
  }
  function select(): Node[] {
    const outer = scope;
    scope = new Set(outer);
    const nodes: Node[] = [];
    if (take('with')) {
      const names = new Set<string>();
      nodes.push('WITH', list(() => {
        const id = identifier();
        const key = relationKey(id.identifier);
        if (names.has(key)) deny();
        need('as');
        const body = parens(select);
        // Nonrecursive CTEs become visible only after their own body.
        scope.add(key);
        names.add(key);
        return [id, 'AS', body];
      }));
    }
    need('select');
    nodes.push('SELECT');
    if (take('distinct')) nodes.push('DISTINCT');
    else if (take('all')) nodes.push('ALL');
    const names: string[] = [];
    const inferred: Node[] = [];
    nodes.push(list(() => {
      if (take('*')) return '*';
      if (tokens[pos+1] === '.' && tokens[pos+2] === '*') {
        const table = identifier();
        pos += 2;
        return [table, '.', '*'];
      }
      const value = expr();
      const as = alias();
      if (as) {
        names.push(as.identifier);
        return [value, 'AS', as];
      }
      const column = value[0];
      const id = Array.isArray(column) && column[1] === '.' ? column[2] : column;
      if (value.length === 1 && typeof id === 'object' && 'identifier' in id) names.push(id.identifier);
      else inferred.push(value);
      return value;
    }));
    if (inferred.length > 1) assertOutputNames(inferred.map(render));
    assertOutputNames(names);
    if (take('from')) nodes.push('FROM', list(joins));
    if (take('where')) nodes.push('WHERE', expr());
    if (take('group')) {
      need('by');
      nodes.push('GROUP BY', list(expr));
    }
    if (take('having')) nodes.push('HAVING', expr());
    if (take('qualify')) nodes.push('QUALIFY', expr());
    nodes.push(order());
    for (const clause of ['limit','offset']) {
      if (!take(clause)) continue;
      if (!/^\d+$/.test(raw())) deny();
      nodes.push(clause, tokens[pos++]);
    }
    scope = outer;
    return nodes;
  }

  const tree = select();
  take(';');
  if (pos !== tokens.length) deny();
  return { sql: render(tree), presentedAliases: [...presented] };
}
