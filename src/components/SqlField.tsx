// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { SQLNamespace } from '@codemirror/lang-sql';
import { Component, Suspense, forwardRef, lazy, useEffect, useImperativeHandle, useRef,
  type KeyboardEvent, type ReactNode } from 'react';

export type SqlFieldHandle = { insert(text: string): void; focus(): void };
export type SqlFieldProps = {
  value: string;
  onChange(sql: string): void;
  onRun(kind: 'check' | 'preview'): void;
  namespace: SQLNamespace;
  unknownAlias?: string;
  invalid: boolean;
  /** Focus the field when it mounts: the editor can load after the dialog opened. */
  focusOnMount?: boolean;
};

export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

export function hintText(cm: boolean, mac: boolean): string {
  const mod = mac ? '⌘' : 'Ctrl+';
  return `${mod}Enter Preview · ⇧${mod}Enter Check SQL` + (cm ? ' · Ctrl+Space suggestions' : '');
}

// The only route to CodeMirror, so vite keeps it in its own chunk.
const SqlCodeEditor = lazy(() => import('./SqlCodeEditor'));

type TextProps = SqlFieldProps & { disabled?: boolean };
const TextSql = forwardRef<SqlFieldHandle, TextProps>(function TextSql(props, ref) {
  const area = useRef<HTMLTextAreaElement>(null);
  // The disabled loading field cannot take focus; the fallback that replaces it can.
  const focus = props.focusOnMount && !props.disabled;
  useEffect(() => { if (focus) area.current?.focus(); }, [focus]);
  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    insert(text) {
      const el = area.current;
      if (!el) return;
      const from = el.selectionStart, to = el.selectionEnd, at = from + text.length;
      props.onChange(el.value.slice(0, from) + text + el.value.slice(to));
      requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at, at); });
    },
  }), [props]);
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || !(isMac() ? e.metaKey : e.ctrlKey)) return;
    e.preventDefault();
    props.onRun(e.shiftKey ? 'check' : 'preview');
  };
  return <>
    <textarea ref={area} className="bd-input bd-sql-text" rows={14} spellCheck={false}
      aria-label="SQL" aria-describedby="sql-help" aria-invalid={props.invalid || undefined}
      disabled={props.disabled} value={props.value}
      onChange={(e) => props.onChange(e.target.value)} onKeyDown={keyDown}/>
    <p id="sql-help" className="bd-sql-keys">{hintText(false, isMac())}</p>
  </>;
});

class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export const SqlField = forwardRef<SqlFieldHandle, SqlFieldProps>(function SqlField(props, ref) {
  return <Fallback fallback={<TextSql ref={ref} {...props}/>}>
    <Suspense fallback={<TextSql {...props} disabled/>}>
      <SqlCodeEditor ref={ref} {...props}/>
    </Suspense>
  </Fallback>;
});
