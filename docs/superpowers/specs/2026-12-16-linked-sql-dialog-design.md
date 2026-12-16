# Linked SQL dialog redesign with CodeMirror 6

PR #208 adds local SQL joins between dashboard cards. Its editor is an inline form in card Parameters, with an **Expand editor** button that opens a bare full-screen `<dialog class="sql-dialog">`. It does not look or behave like the other BDOBB dialogs: there is no header, close button or footer. Trust actions are mixed in with run actions, and errors are unstyled. The owner wants it to match the dialogs built on `DialogShell` (Workspaces, Edit backend, Settings), with CodeMirror 6 as the SQL editor, before #208 merges.

The approved visual reference is the redesign package at `/home/user/workspace/sql-redesign/`:

- `DESIGN-NOTES.md`
- `CODEMIRROR.md`
- `css/LinkedSqlParameters.css`
- `prototype/index.html` (`?editor=cm`)
- `shots/after-*.png` and `shots/cm-*.png`

These files are binding for structure, class names, visible labels and CSS. This document records what they leave out.

## Goals

- **Edit SQL… opens the editor.** The editor always opens in `DialogShell` (`plain`, `modifier="bd-dialog--sql"`):
  - The header has the eyebrow "Linked SQL table", the card title, and the subtitle "Join complete snapshots from cards on this dashboard with one read-only DuckDB query.", plus the shell's close button.
  - A trust strip sits under the header:
    - "Review required" chip with **Enable locally** (primary), or
    - "Enabled locally" chip with **Revoke access** (`bd-button--danger`).
  - A sources rail (`.bd-ws-rail` / `.bd-ws-card`) lists each source's alias, tab / table and status. **+ Add card** sits at the end of the rail.
  - The selected source opens a `.bd-service` panel:
    - Alias, Card and Remove.
    - "Insert at cursor" tokens for the views with their row counts, the input fields (hidden ones dashed), `_row_id`, `_filtered`, `_selected` and the presented fields.
  - The SQL label shows the limits "One read-only SELECT · 32 MiB in · 100,000 rows out · 10 s".
  - A CodeMirror 6 editor sits under the label, with a shortcut hint line `#sql-help`.
  - Errors appear in a `.bd-notice--error` under the editor.
  - Results appear in a `.bd-sql-result` panel, titled "DESCRIBE result" or "Preview".
  - The footer has the note "Workspace sync and exports include SQL literals. Keep secrets out of queries." On the right: status, **Revert** (ghost), **Check SQL**, **Preview**, **Apply** (primary).
- **Card Parameters is a summary.** It shows the "Linked SQL" label and the status ("Enabled locally" / "Review required" / "No query yet"), the source aliases, the first three SQL lines (plus "…" when longer), and an **Edit SQL…** button.
- **CodeMirror 6 behaves as `CODEMIRROR.md` sets out:**
  - The DuckDB dialect.
  - Schema completion from source metadata, never rows.
  - `problem` shown as a lint mark.
  - ⌘/Ctrl+Enter runs Preview and ⇧⌘/Ctrl+Enter runs Check SQL, with the same guards as the buttons.
  - Escape closes an open completion list without closing the dialog.
  - No `indentWithTab`.
  - Every document change goes through `edit()`.
  - Revert replaces the document with one dispatch.
  - `aria-label="SQL"` and `aria-describedby="sql-help"`.
- **Help, guide, user guide and v5 reference manual** text describes **Parameters → Edit SQL…** instead of **Expand editor**, and all four `linked-sql-*` help screenshots are regenerated from the e2e run.
- **Source records** list the 15 MIT CodeMirror/Lezer packages:
  - The files are `LINKED-SQL-DEPENDENCIES.json`, `SOURCE_README.md` (counts) and `THIRD_PARTY_NOTICES.md`.
  - Refresh them with the repo's source-offer scripts, as commit `780d2c6` did, and keep `source-offer.check.mjs` passing.

## Non-goals

- **The SQL engine is untouched:** no change to the SQL policy, executor, worker, trust model, limits or stored `SqlDefinition`.
- **Messages and logic stay as they are:**
  - No change to the error strings, the `problem` logic, the 100-row preview, or the cancel and token-reset behaviour of `edit()`.
- **Other dialogs and the card body are left alone,** apart from one line of empty-state copy (below).

## Anti-goals

- **No new palette or component.** Use only the existing `--bd-*` tokens and `dialogs.css` classes plus the `.bd-sql-*` layer in the package CSS.
- **No `codemirror` meta-package**, no search panel, and no eager loading of CodeMirror in the main bundle.
- **No CSP change.** `style-src 'unsafe-inline'` is already allowed.

## Approaches

1. **Own thin React wrapper over the CodeMirror packages, lazy-loaded (chosen).** A `SqlCodeEditor` component loaded with `import()` when the dialog opens, shaped like `prototype/codemirror-editor.src.js`. Full control of the Escape, Tab and `edit()` behaviour. Costs about 150 lines.
2. **`@uiw/react-codemirror`.** Less code, but it adds a dependency and its basicSetup has to be overridden, including Tab and search. It also brings more packages into the source offer.
3. **Load CodeMirror eagerly with the app.** Simplest wiring, but about 139 KB gzipped reaches every user, including viewers and platforms without local SQL.

The owner approved approach 1 on 2026-12-16.

## Decisions

- **State:**
  - `Editor` (draft, token, busy, preview) now mounts only inside the dialog.
  - Closing the dialog by the close button or Escape discards an unapplied draft, as the Settings dialog does.
  - A grant made with **Enable locally** stays with the runtime, as it does today.
  - A successful **Apply** closes the dialog, as the PR's expanded editor does today: Apply changes `card.linkedSql`, which re-keys `Editor`. The open/closed state lives in `LinkedSqlParameters`, above the keyed `Editor`, and closes on success.
  - A failed Apply keeps the dialog open with its error.
- **Fallback:** if `import('./SqlCodeEditor')` rejects, render `<textarea class="bd-input bd-sql-text" aria-label="SQL" aria-describedby="sql-help">`, and token insertion uses its selection. There is no other fallback condition.
- **Keyboard:**
  - Focus opens on the editor.
  - The shortcut hint reads "⌘/Ctrl+Enter Preview · ⇧⌘/Ctrl+Enter Check SQL" (⌘ on macOS, Ctrl elsewhere).
- **Narrow layout:** below 760 px the rail becomes a row, as in `after-7-narrow.png`.
- **Empty card body:** for an editor, the empty-card text becomes "Choose sources and apply a query in Parameters → Edit SQL…". The viewer copy is unchanged.
- **Tests:**
  - Unit tests mock the lazy import, so they run against the textarea fallback and against a CodeMirror instance in jsdom.
  - The e2e tests get a `fillSql(page, text)` helper that types into the CodeMirror content.
  - Existing assertions on error strings stay unchanged.

## Left to the builder

- **How `SourceSchema` metadata becomes the lang-sql `SQLNamespace`,** keeping the completion boosts in `CODEMIRROR.md`.
- **Component splits:** how to split the trust strip, rail, binding panel and result panel into components or files.
- **The jsdom limits of CodeMirror:** use `EditorView` APIs in unit tests where needed.

## Settled after the builder check

These are the designer's decisions, made after the builder check. The owner should check them.

- **Component structure.**
  - `LinkedSqlParameters` owns the open state and the `DialogShell`. `useModalDialog` lives in that wrapper too.
  - The keyed `Editor` renders the dialog's contents.
  - A successful Apply sets `open=false`. A re-key while the dialog is closed costs nothing.
- **Summary status.**
  - The summary component computes its status from the saved definition. It subscribes to `runtime.subscribe` and `onRevoke`:
    - "No query yet" when `!card.linkedSql`.
    - "Enabled locally" when `requireAccess(runtime.sqlAuthority(d, id, card.linkedSql))` succeeds.
    - Otherwise "Review required".
  - Aliases come from `card.linkedSql.sources`. With no query yet, the prebound source shows as `source`.
  - The excerpt is the first three lines of the saved SQL, plus "…" when longer. With no query it is omitted.
- **Copy.** Every existing string stays as it is: errors, the "SQL check passed. Output columns: N. Preview to test the data." status, the "Preview · N rows[ · truncated to 100 rows]" caption, "Checking…", "Previewing…", "Applying…" and "Enabled locally".
  - The prototype's status sentences were simulated and are not used.
  - New copy appears only where the old UI had none:
    - the eyebrow, subtitle and footer note;
    - the chips: "Review required", "Enabled locally";
    - the panel headings: "Sources", "Insert at cursor", "Views", "Input fields", "Presented fields", "DESCRIBE result", "Preview";
    - the limits line;
    - the hint line;
    - "Choose a source to see its fields."
  - The trust strip body reads "Review SQL and all sources, including hidden input fields." This is the old help sentence, now moved.
  - With no result yet, there is no Result panel.
- **Marked rail cards.** A card is marked only for the existing per-source issues: a missing binding, or a `sourceIssue` text, which is shown as its status line. There is no new unused-alias analysis.
- **Trust strip.** It has two states, as written. **Revoke access** shows when `card.linkedSql || token`, as today, so a saved query that has not been reviewed can still be revoked. In the "Review required" state it sits beside **Enable locally**.
- **Source selection.**
  - The binding panel opens only when a rail card is clicked, which keeps the "inspect only at the editor's request" rule. Nothing is selected on open.
  - Clicking the selected card again closes its panel.
  - A revoke clears the selection, as it clears `schema` today.
  - Completion uses the fields of sources inspected so far in this dialog, plus every alias and its four views.
- **Lint marks.** Only `UnknownRelation` gets a lint mark, underlining each occurrence of the alias. Other problems appear only in the notice box.
- **Hint line.**
  - On macOS: "⌘Enter Preview · ⇧⌘Enter Check SQL · Ctrl+Space suggestions". Elsewhere, Ctrl replaces ⌘.
  - The textarea fallback handles the same two shortcuts and omits the suggestions part.
- **Summary excerpt.** It shows the first three lines, as written.
