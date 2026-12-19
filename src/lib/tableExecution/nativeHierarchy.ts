// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { BLANK_LABEL, compareValues, LABEL_FIELD } from '../pivotTable';
import { KEY_SEP, pivotValueKey } from '../pivotKeys';
import { groupIdentity } from '../widgetData/identity';
import type { DatasetRow } from '../widgetData/types';
import type { LogicalGroup, RowBlock, RowRequest, SelectionSpec } from './types';

export type Directory = { token: string; labels: string[][] };
export type ChildPage = { values: [number, string[]][] };

// Native cells are in stable source order. Keep a small sibling index and
// resolve locale order only for branches that are read.
export function nativeHierarchy(directory: Directory, fields: string[], measures: string[], split = false) {
  const { labels, token } = directory;
  const signature = JSON.stringify(fields.map((field) => [field, 'native']));
  const children = new Map<string, number[]>();
  const parents = new Map<string, number[]>();
  const parts = new Map<number, number[]>();
  const grouped = new Map<string, number>();
  const key = (path: string[]) => groupIdentity(path.map(pivotValueKey).join(KEY_SEP), signature);
  const pathOf = (i: number) => (split ? labels[i].slice(0, -1) : labels[i]);
  let count = 0;
  let lastParent: string[] = [],
    lastId = '';
  labels.forEach((_, i) => {
    const path = pathOf(i);
    if (path.length < 2 || path.length > fields.length) throw Error('Invalid hierarchy depth');
    if (split) {
      const id = key(path);
      const existing = grouped.get(id);
      if (existing !== undefined) {
        parts.get(existing)!.push(i);
        return;
      }
      grouped.set(id, i);
      parts.set(i, [i]);
    }
    if (path.length === fields.length) count++;
    let indices = path.length === 2 ? parents.get(path[0]) : undefined;
    if (!indices) {
      if (lastParent.length !== path.length - 1 || !lastParent.every((v, j) => path[j] === v)) {
        lastParent = path.slice(0, -1);
        lastId = key(lastParent);
      }
      indices = children.get(lastId);
      if (!indices) {
        indices = [];
        children.set(lastId, indices);
        if (path.length === 2) parents.set(path[0], indices);
      }
    }
    indices.push(i);
  });
  const sorted = new Set<string>();
  function siblings(id: string) {
    const indices = children.get(id);
    if (!indices) throw Error('Unknown hierarchy parent');
    if (!sorted.has(id)) {
      const j = labels[indices[0]].length - (split ? 2 : 1);
      indices.sort((a, b) => compareValues(labels[a][j], labels[b][j]));
      sorted.add(id);
    }
    return indices;
  }
  function page(request: RowRequest) {
    const indices = siblings(request.groupPath.at(-1)!);
    return indices.slice(request.offset, request.offset + request.limit);
  }
  function cellsFor(indices: number[]) {
    return split ? indices.flatMap((i) => parts.get(i)!) : indices;
  }
  function project(block: RowBlock, request: RowRequest, indices: number[], cells: ChildPage, headings: boolean) {
    if (cells.values.length !== cellsFor(indices).length) throw Error('Incomplete child page');
    block.groupPath = [...request.groupPath];
    block.siblingCount = siblings(request.groupPath.at(-1)!).length;
    block.groups = [];
    let cursor = 0;
    block.rows = indices.map((index): DatasetRow => {
      const texts = pathOf(index);
      const path = texts.map((text, j) => ({
        field: fields[j],
        value: text || null,
        memberKey: pivotValueKey(text),
        bucket: undefined,
      }));
      const id = key(texts);
      if (
        request.groupPath.length !== texts.length - 1 ||
        request.groupPath.some((part, j) => part !== key(texts.slice(0, j + 1)))
      )
        throw Error('Invalid group path');
      const entries: [string, string | number][] = [[LABEL_FIELD, texts.at(-1) || BLANK_LABEL]];
      let details = 0;
      for (const cell of parts.get(index) ?? [index]) {
        const [n, values] = cells.values[cursor++];
        if (!Number.isSafeInteger(n) || n < 1 || values.length !== measures.length) throw Error('Invalid child cell');
        details += n;
        const prefix = split ? pivotValueKey(labels[cell].at(-1)) + KEY_SEP : '';
        measures.forEach((field, j) => {
          const value = Number(values[j]);
          if (!Number.isFinite(value)) throw Error('Invalid child value');
          entries.push([prefix + field, value]);
        });
      }
      block.groups.push({
        rowId: id,
        path: [...request.groupPath, id],
        childCount: children.get(id)?.length ?? (split ? 0 : details),
      });
      return { id, groupPath: path, values: headings ? {} : Object.fromEntries(entries) };
    });
    if (block.selection)
      block.selection.rows = block.rows.map(({ id }) => ({
        rowId: id,
        selectable: true,
        checked: false,
        indeterminate: false,
      }));
  }
  function detail(path: string[]) {
    if (split || path.length !== fields.length) return;
    const [tag, ns, raw] = JSON.parse(path.at(-1)!);
    if (tag !== 'group' || ns !== signature) throw Error('Invalid detail identity');
    const values: string[] = raw.split(KEY_SEP).map((k: string) => JSON.parse(k)[1] ?? '');
    if (
      values.length !== fields.length ||
      path.some((id, j) => id !== key(values.slice(0, j + 1))) ||
      !siblings(path.at(-2)!).some((i) => labels[i].at(-1) === values.at(-1))
    )
      throw Error('Unknown detail path');
    return values;
  }
  // Allocate a selection index only when a selection action requires it.
  function selectionView(selection: SelectionSpec) {
    const selectionHierarchy = new Map<string, string[]>();
    const selectionEligibleRows: DatasetRow[] = [];
    function visit(values: string[], ancestors: string[]): LogicalGroup {
      const id = key(values),
        path = [...ancestors, id];
      const row = { id, values: {} };
      const nested = children.has(id) ? siblings(id).map((i) => visit(pathOf(i), path)) : [];
      if (!nested.length) selectionEligibleRows.push(row);
      else
        selectionHierarchy.set(
          id,
          nested.flatMap((g) => [g.id, ...(selectionHierarchy.get(g.id) ?? [])]),
        );
      return { id, path, rows: [row], children: nested };
    }
    const groups = Array.from(parents.keys())
      .sort(compareValues)
      .map((v) => visit([v], []));
    return { groups, selection, selectionHierarchy, selectionEligibleRows };
  }
  return { token, page, project, cellsFor, count, parents, detail, selectionView, key, fields };
}
