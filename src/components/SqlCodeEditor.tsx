// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// Loaded only through import('./SqlCodeEditor') from SqlField, so CodeMirror
// stays out of the main chunk.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completionStatus } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { sql } from '@codemirror/lang-sql';
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { duckdbDialect } from '../lib/linkedSql/editorDialect';
import { aliasRanges } from '../lib/linkedSql/editorLanguage';
import { hintText, isMac, type SqlFieldHandle, type SqlFieldProps } from './SqlField';

// Colours come only from existing tokens, so dark and light follow data-theme.
const highlight = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--accent)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: 'var(--bd-warning)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--bd-focus)' },
  { tag: t.comment, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: [t.typeName, t.function(t.variableName)], color: 'var(--text)', fontWeight: '550' },
  { tag: [t.operator, t.punctuation], color: 'var(--text-muted)' },
  { tag: t.special(t.name), color: 'var(--text)' },
]);
const theme = EditorView.theme({
  '&': { fontSize: 'var(--bd-sm)', background: 'var(--bd-field)', color: 'var(--text)', border: '1px solid var(--bd-control-border)', borderRadius: 'var(--bd-control-radius)', minHeight: '200px' },
  '&.cm-focused': { outline: '2px solid var(--bd-focus)', outlineOffset: '3px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, monospace', lineHeight: '1.6' },
  '.cm-content': { padding: 'var(--bd-s2) 0', caretColor: 'var(--accent)' },
  '.cm-gutters': { background: 'var(--bd-nav)', color: 'var(--text-muted)', borderRight: '1px solid var(--border)', borderRadius: 'var(--bd-control-radius) 0 0 var(--bd-control-radius)' },
  '.cm-activeLine, .cm-activeLineGutter': { background: 'color-mix(in srgb, var(--bd-hover) 70%, transparent)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { background: 'color-mix(in srgb, var(--accent) 22%, transparent) !important' },
  '.cm-matchingBracket': { background: 'var(--accent-soft)', outline: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)' },
  '.cm-tooltip': { background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 'var(--bd-control-radius)', boxShadow: 'var(--bd-shadow)', color: 'var(--text)' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'ui-monospace, monospace', fontSize: 'var(--bd-xs)', maxHeight: '14em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '3px var(--bd-s3) !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent-soft)', color: 'var(--accent)' },
  '.cm-completionDetail': { color: 'var(--text-muted)', fontStyle: 'normal', marginLeft: 'var(--bd-s3)' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--error)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--error)', textUnderlineOffset: '3px' },
  '.cm-tooltip-lint': { fontFamily: 'inherit', fontSize: 'var(--bd-xs)' },
});

// Marks a doc replacement that came from props, so it is not echoed back.
const external = Annotation.define<boolean>();

const lintFor = (alias?: string) => linter(alias ? (view): Diagnostic[] =>
  aliasRanges(view.state.doc.toString(), alias).map(({ from, to }) => ({
    from, to, severity: 'error', message: `Unknown source “${alias}”. Update the SQL or add this alias.`,
  })) : () => [], { delay: 0 });
const invalidAttrs = (invalid: boolean) =>
  EditorView.contentAttributes.of(invalid ? { 'aria-invalid': 'true' } : {});

const SqlCodeEditor = forwardRef<SqlFieldHandle, SqlFieldProps>(function SqlCodeEditor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const parts = useRef({ schema: new Compartment(), lint: new Compartment(), invalid: new Compartment() });

  useLayoutEffect(() => {
    const { schema, lint, invalid } = parts.current;
    const p = latest.current;
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: p.value,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(),
          bracketMatching(), closeBrackets(), highlightActiveLine(),
          autocompletion({ activateOnTyping: true, icons: false }),
          schema.of(sql({ dialect: duckdbDialect, schema: p.namespace, upperCaseKeywords: true })),
          syntaxHighlighting(highlight), theme, lint.of(lintFor(p.unknownAlias)), lintGutter(),
          EditorView.contentAttributes.of({ 'aria-label': 'SQL', 'aria-describedby': 'sql-help', spellcheck: 'false' }),
          invalid.of(invalidAttrs(p.invalid)),
          // Escape closes the completion list first; only a bare Escape reaches
          // useModalDialog. Highest precedence, so it sees the list before
          // completionKeymap closes it.
          Prec.highest(EditorView.domEventHandlers({ keydown: (e, ed) => {
            if (e.key === 'Escape' && completionStatus(ed.state)) e.stopPropagation();
            return false;
          } })),
          keymap.of([
            { key: 'Mod-Enter', run: () => { latest.current.onRun('preview'); return true; } },
            { key: 'Shift-Mod-Enter', run: () => { latest.current.onRun('check'); return true; } },
            ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap,
          ]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(external)))
              latest.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    // The editor mounts after the dialog opened, so it takes focus itself.
    if (p.focusOnMount) v.focus();
    return () => { v.destroy(); view.current = null; };
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v || v.state.doc.toString() === props.value) return;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: props.value }, annotations: external.of(true) });
  }, [props.value]);
  useEffect(() => {
    view.current?.dispatch({ effects: parts.current.schema.reconfigure(
      sql({ dialect: duckdbDialect, schema: props.namespace, upperCaseKeywords: true })) });
  }, [props.namespace]);
  useEffect(() => {
    view.current?.dispatch({ effects: parts.current.lint.reconfigure(lintFor(props.unknownAlias)) });
  }, [props.unknownAlias]);
  useEffect(() => {
    view.current?.dispatch({ effects: parts.current.invalid.reconfigure(invalidAttrs(props.invalid)) });
  }, [props.invalid]);

  useImperativeHandle(ref, () => ({
    focus: () => view.current?.focus(),
    insert(text) {
      const v = view.current;
      if (!v) return;
      const { from, to } = v.state.selection.main;
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input' });
      v.focus();
    },
  }), []);

  return <>
    <div ref={host} className="bd-sql-code" data-invalid={props.invalid || undefined}/>
    <p id="sql-help" className="bd-sql-keys">{hintText(true, isMac())}</p>
  </>;
});

export default SqlCodeEditor;
