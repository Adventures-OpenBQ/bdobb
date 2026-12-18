// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { completionStatus, startCompletion } from '@codemirror/autocomplete';
import { undo } from '@codemirror/commands';
import { forEachDiagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import { act, render, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { sqlNamespace } from '../lib/linkedSql/editorLanguage';
import SqlCodeEditor from './SqlCodeEditor';
import type { SqlFieldHandle, SqlFieldProps } from './SqlField';

const namespace = sqlNamespace([{ alias: 'holdings', input: [{ name: 'lot_id', dtype: 'VARCHAR' }] }]);
const base = (over: Partial<SqlFieldProps> = {}): SqlFieldProps =>
  ({ value: 'SELECT 1', onChange: vi.fn(), onRun: vi.fn(), namespace, invalid: false, ...over });
const content = () => document.querySelector('[aria-label="SQL"]') as HTMLElement;
const view = () => EditorView.findFromDOM(content())!;
const key = (init: KeyboardEventInit) => act(() => {
  content().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
});

// jsdom has no layout; CodeMirror's tooltip measuring asks Range for rects.
const noRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getClientRects ??= noRects;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

afterEach(() => vi.restoreAllMocks());

it('focusOnMount focuses the content when the view mounts', () => {
  render(<SqlCodeEditor {...base({ focusOnMount: true })}/>);
  expect(view().hasFocus).toBe(true);
  expect(document.activeElement).toBe(content());
});

it('without focusOnMount the view leaves focus alone', () => {
  render(<SqlCodeEditor {...base()}/>);
  expect(view().hasFocus).toBe(false);
});

it('external value replaces the doc in one transaction and keeps the view', () => {
  const props = base();
  const { rerender } = render(<SqlCodeEditor {...props}/>);
  const first = view();
  rerender(<SqlCodeEditor {...props} value="SELECT 2"/>);
  expect(view()).toBe(first);
  expect(first.state.doc.toString()).toBe('SELECT 2');
  act(() => { undo(first); });
  expect(first.state.doc.toString()).toBe('SELECT 1');
});

it('each user transaction calls onChange once', () => {
  const props = base({ value: '' });
  render(<SqlCodeEditor {...props}/>);
  const text = Array.from({ length: 1200 }, (_, i) => 'SELECT ' + i).join('\n');
  act(() => view().dispatch({ changes: { from: 0, insert: text }, userEvent: 'input.paste' }));
  expect(props.onChange).toHaveBeenCalledTimes(1);
  expect(props.onChange).toHaveBeenCalledWith(text);
});

it('an external value does not echo', () => {
  const props = base();
  const { rerender } = render(<SqlCodeEditor {...props}/>);
  rerender(<SqlCodeEditor {...props} value="SELECT 3"/>);
  expect(props.onChange).not.toHaveBeenCalled();
});

it('insert at the cursor', () => {
  const ref = createRef<SqlFieldHandle>();
  const props = base({ value: 'SELECT  FROM t' });
  render(<SqlCodeEditor ref={ref} {...props}/>);
  act(() => view().dispatch({ selection: { anchor: 7 } }));
  act(() => ref.current!.insert('"x"'));
  expect(view().state.doc.toString()).toBe('SELECT "x" FROM t');
  expect(view().state.selection.main.head).toBe(10);
  expect(props.onChange).toHaveBeenLastCalledWith('SELECT "x" FROM t');
});

it('Mod-Enter previews and Shift-Mod-Enter checks', () => {
  const props = base();
  render(<SqlCodeEditor {...props}/>);
  key({ key: 'Enter', ctrlKey: true });
  expect(props.onRun).toHaveBeenLastCalledWith('preview');
  key({ key: 'Enter', ctrlKey: true, shiftKey: true });
  expect(props.onRun).toHaveBeenLastCalledWith('check');
});

it('Escape with the completion list open stays in the editor', async () => {
  const props = base({ value: 'SELECT holdings.' });
  render(<SqlCodeEditor {...props}/>);
  const seen = vi.fn();
  document.addEventListener('keydown', seen);
  try {
    act(() => { view().dispatch({ selection: { anchor: 16 } }); startCompletion(view()); });
    await waitFor(() => expect(completionStatus(view().state)).toBe('active'));
    key({ key: 'Escape' });
    expect(seen).not.toHaveBeenCalled();
    expect(completionStatus(view().state)).toBeNull();
    key({ key: 'Escape' });
    expect(seen).toHaveBeenCalledTimes(1);
  } finally { document.removeEventListener('keydown', seen); }
});

it('Tab does not indent', () => {
  const props = base();
  render(<SqlCodeEditor {...props}/>);
  key({ key: 'Tab' });
  expect(view().state.doc.toString()).toBe('SELECT 1');
});

it('labels the content and marks it invalid', () => {
  const props = base();
  const { rerender } = render(<SqlCodeEditor {...props}/>);
  expect(content()).toHaveAttribute('aria-describedby', 'sql-help');
  expect(content()).not.toHaveAttribute('aria-invalid', 'true');
  rerender(<SqlCodeEditor {...props} invalid/>);
  expect(content()).toHaveAttribute('aria-invalid', 'true');
});

it('marks each occurrence of an unknown alias', async () => {
  const props = base({ value: 'SELECT * FROM profiles JOIN profiles.x', unknownAlias: 'profiles' });
  render(<SqlCodeEditor {...props}/>);
  const found = () => { const out: [number, number, string][] = [];
    forEachDiagnostic(view().state, (d, from, to) => out.push([from, to, d.message])); return out; };
  await waitFor(() => expect(found()).toEqual([
    [14, 22, 'Unknown source “profiles”. Update the SQL or add this alias.'],
    [28, 36, 'Unknown source “profiles”. Update the SQL or add this alias.'],
  ]));
});
