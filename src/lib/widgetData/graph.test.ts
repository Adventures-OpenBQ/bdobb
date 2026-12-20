// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, it } from 'vitest';
import { DependencyGraph, validateGraph } from './graph';
it('rejects cycles and foreign sources before execution', () => {
  expect(() => validateGraph([{ id: 'a', source: 'b' }, { id: 'b', source: 'a' }])).toThrow('cycle');
  expect(() => validateGraph([{ id: 'a', source: 'foreign' }])).toThrow('foreign');
  expect(validateGraph([{ id: 'child', source: 'root' }, { id: 'root' }])).toEqual(['root', 'child']);
});
it('rejects a chart as a table producer', () => {
  expect(() => validateGraph([{ id: 'chart', producer: false }, { id: 'table', source: 'chart' }])).toThrow('table source');
});

it('tracks convergence, rebinding, deletion and restoration without crossing dashboards', () => {
  const graph = new DependencyGraph();
  graph.bind('a', ['root']);
  graph.bind('b', ['root']);
  graph.bind('join', ['a', 'b']);
  graph.bind('pivot', ['join']);
  expect(graph.affected(['root', 'a'])).toEqual(new Set(['root', 'a', 'b', 'join', 'pivot']));
  graph.bind('join', ['other']);
  expect([...graph.affected(['root'])]).toEqual(['root', 'a', 'b']);
  graph.bind('join', []);
  expect([...graph.childrenOf('other')]).toEqual([]);
  graph.bind('join', ['b']);
  expect([...graph.affected(['b'])]).toEqual(['b', 'join', 'pivot']);
  expect([...new DependencyGraph().affected(['b'])]).toEqual(['b']);
});

it('walks deep paths iteratively and terminates on cycles during teardown', () => {
  const graph = new DependencyGraph();
  for (let i = 1; i <= 10000; i++) graph.bind(String(i), [String(i - 1)]);
  graph.bind('0', ['10000']);
  expect(graph.affected(['0']).size).toBe(10001);
});
