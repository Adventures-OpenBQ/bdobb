// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sqlNamespace } from '../lib/linkedSql/editorLanguage';
import { SqlField, hintText, type SqlFieldHandle } from './SqlField';

// vitest cannot make the import itself reject, so the stand-in throws when it
// renders: the same error boundary catches both.
vi.mock('./SqlCodeEditor', () => ({ default: () => { throw Error('chunk failed'); } }));

const props = () => ({ value: 'SELECT  FROM t', onChange: vi.fn(), onRun: vi.fn(),
  namespace: sqlNamespace([]), invalid: false });
const textarea = () => screen.getByRole('textbox', { name: 'SQL' }) as HTMLTextAreaElement;
const loaded = () => waitFor(() => expect(textarea()).not.toBeDisabled());

let platform: PropertyDescriptor | undefined;
beforeEach(() => { platform = Object.getOwnPropertyDescriptor(navigator, 'platform'); });
afterEach(() => { vi.restoreAllMocks(); if (platform) Object.defineProperty(navigator, 'platform', platform);
  else delete (navigator as { platform?: string }).platform; });
const setPlatform = (value: string) => Object.defineProperty(navigator, 'platform', { value, configurable: true });

it('hintText', () => {
  expect(hintText(true, true)).toBe('⌘Enter Preview · ⇧⌘Enter Check SQL · Ctrl+Space suggestions');
  expect(hintText(true, false)).toBe('Ctrl+Enter Preview · ⇧Ctrl+Enter Check SQL · Ctrl+Space suggestions');
  expect(hintText(false, true)).toBe('⌘Enter Preview · ⇧⌘Enter Check SQL');
  expect(hintText(false, false)).toBe('Ctrl+Enter Preview · ⇧Ctrl+Enter Check SQL');
});

it('falls back to a textarea when the editor cannot load', async () => {
  setPlatform('Linux x86_64');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<SqlField {...props()}/>);
  await loaded();
  expect(textarea().tagName).toBe('TEXTAREA');
  expect(textarea()).toHaveAttribute('aria-describedby', 'sql-help');
  expect(document.getElementById('sql-help')).toHaveTextContent('Ctrl+Enter Preview · ⇧Ctrl+Enter Check SQL');
  expect(document.getElementById('sql-help')!.textContent).not.toContain('suggestions');
});

it('the fallback textarea takes focusOnMount', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<SqlField {...props()} focusOnMount/>);
  await loaded();
  expect(textarea()).toHaveFocus();
});

it('shows a disabled textarea with the value while loading', async () => {
  // A fresh SqlField whose editor import never settles.
  vi.resetModules();
  vi.doMock('./SqlCodeEditor', () => new Promise(() => {}));
  const { SqlField: Loading } = await import('./SqlField');
  render(<Loading {...props()}/>);
  expect(textarea()).toBeDisabled();
  expect(textarea().value).toBe('SELECT  FROM t');
});

it('textarea insert keeps the cursor and reports the change', async () => {
  const ref = createRef<SqlFieldHandle>();
  const p = props();
  render(<SqlField ref={ref} {...p}/>);
  await loaded();
  textarea().setSelectionRange(7, 7);
  act(() => ref.current!.insert('"x"'));
  expect(p.onChange).toHaveBeenCalledWith('SELECT "x" FROM t');
  await waitFor(() => expect(textarea().selectionStart).toBe(10));
});

it('textarea shortcuts follow the platform', async () => {
  setPlatform('Linux x86_64');
  const p = props();
  const { unmount } = render(<SqlField {...p}/>);
  await loaded();
  fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true });
  expect(p.onRun).toHaveBeenLastCalledWith('preview');
  fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true, shiftKey: true });
  expect(p.onRun).toHaveBeenLastCalledWith('check');
  unmount();
  setPlatform('MacIntel');
  const q = props();
  render(<SqlField {...q}/>);
  await loaded();
  fireEvent.keyDown(textarea(), { key: 'Enter', ctrlKey: true });
  expect(q.onRun).not.toHaveBeenCalled();
  fireEvent.keyDown(textarea(), { key: 'Enter', metaKey: true });
  expect(q.onRun).toHaveBeenLastCalledWith('preview');
});
