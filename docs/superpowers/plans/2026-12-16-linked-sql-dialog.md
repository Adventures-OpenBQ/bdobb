# Linked SQL Dialog Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace PR #208's inline and expanded linked SQL editor with the following:

- a card Parameters summary;
- an **Edit SQL…** button that opens a `DialogShell` editor;
- CodeMirror 6, loaded lazily, as the SQL editor.

**Architecture:**

- `LinkedSqlParameters` renders a summary and owns the dialog's open state and `DialogShell`.
- The existing keyed `Editor` renders the dialog's contents. Its logic is unchanged; only its markup and the SQL field change.
- The SQL field is `SqlField`. It lazy-loads `SqlCodeEditor` (CodeMirror 6) and falls back to a textarea. Both expose one `SqlFieldHandle` for insertion.
- The DuckDB dialect, the completion namespace and the lint ranges are pure functions in `src/lib/linkedSql/editorLanguage.ts`.

**Tech Stack:**

- React 19 and TypeScript, with Vitest and Testing Library for unit tests and Playwright for e2e.
- CodeMirror 6: `@codemirror/state` 6.7.6, `view` 6.44.3, `language` 6.13.1, `commands` 6.11.2, `autocomplete` 6.20.4, `lint` 6.9.8 and `lang-sql` 6.10.0.

**Spec:**

- `docs/superpowers/specs/2026-12-16-linked-sql-dialog-design.md`.
- The visual reference is the redesign package, shared outside the repository. It contains:
  - `DESIGN-NOTES.md` and `CODEMIRROR.md`;
  - `css/LinkedSqlParameters.css`, which becomes the component CSS;
  - `prototype/index.html` and `prototype/codemirror-editor.src.js`;
  - `shots/after-*.png` and `shots/cm-*.png`.

## Global Constraints

- **Dependencies:**
  - Pin the seven `@codemirror/*` packages above exactly, without a caret, in `dependencies`, as `@duckdb/duckdb-wasm` is pinned.
  - Do not add the `codemirror` meta-package, `@codemirror/search` or `@uiw/react-codemirror`.
- **Loading:** CodeMirror is reached only through `import('./SqlCodeEditor')`. `vite build` must emit it as a separate chunk, and the main entry chunk must not contain the strings `@codemirror` or `EditorView`.
- **CSS:** no CSP change, no new palette and no new design tokens. CSS uses only the existing `--bd-*`, `--accent*` and `--text-*` tokens, and the classes in `src/styles/dialogs.css` plus the `.bd-sql-*` classes from the package CSS.
- **Unchanged behaviour:**
  - Every existing string in `LinkedSqlParameters.tsx` stays byte-identical: errors, statuses, captions and the `messages` map.
  - The `problem` logic, `edit()`, `enable()`, `run()`, `cancel()`, `stop()`, `sourceIssue()` and `assertCurrentExport()` keep their behaviour.
- **New copy is exactly:**
  - Eyebrow: "Linked SQL table".
  - Subtitle: "Join complete snapshots from cards on this dashboard with one read-only DuckDB query."
  - Footer note: "Workspace sync and exports include SQL literals. Keep secrets out of queries."
  - Strip body: "Review SQL and all sources, including hidden input fields."
  - Chips: "Review required" and "Enabled locally".
  - Limits: "One read-only SELECT · 32 MiB in · 100,000 rows out · 10 s".
  - Headings: "Sources", "Insert at cursor", "Views", "Input fields", "Presented fields", "DESCRIBE result", "Preview".
  - Empty panel: "Choose a source to see its fields."
  - Summary statuses: "No query yet", "Enabled locally", "Review required".
  - Button: "Edit SQL…" (with an ellipsis character).
  - Empty card body for editors: "Choose sources and apply a query in Parameters → Edit SQL…".
- **Hint line:**
  - CodeMirror on macOS: "⌘Enter Preview · ⇧⌘Enter Check SQL · Ctrl+Space suggestions". Elsewhere, "Ctrl" replaces "⌘".
  - Textarea fallback: the same without " · Ctrl+Space suggestions".
- **Dialog:** `DialogShell` with `plain`, `modifier="bd-dialog--sql"` and `ariaLabel="Linked SQL table"`, so e2e can find it by its accessible name.
- **SQL field:** `aria-label="SQL"` and `aria-describedby="sql-help"`.
- **Commits:** every commit message ends with `Co-authored-by: Perplexity <noreply@perplexity.ai>` exactly once.

## Review Focus

1. **Escape with the completion list open** closes only the list. A second Escape closes the dialog and discards the draft. (Task 3 pins it in `SqlCodeEditor.test.tsx`; Task 6 checks it in e2e.)
2. **A revoke from another window or card while the dialog is open** sets the strip to "Review required", clears the selected source panel and cancels a running job. The dialog stays open. (Task 5.)
3. **A source card removed or made unavailable while the dialog is open** marks its rail card with the `sourceIssue` text. The notice reads "Repair unavailable sources before running SQL." There is no crash from a stale `selected` index. (Task 5.)
4. **Pasting or typing SQL of more than 1,000 lines** keeps one `edit()` per transaction. The summary shows exactly three lines plus "…". (Task 3 covers edits; Task 4 covers the summary.)
5. **A theme switch while the dialog is open** restyles CodeMirror through the CSS variables, with no rebuilt view and no lost undo history. (Task 6, e2e: toggle `data-theme`, then press ⌘/Ctrl+Z to restore the previous text.)

---

### Task 1: CodeMirror dependencies and source records

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `LINKED-SQL-DEPENDENCIES.json`, `SOURCE_README.md`, `THIRD_PARTY_NOTICES.md`
- Create: `scripts/linked-sql-dependencies.test.mjs`

**Interfaces:**
- Produces: the installed `@codemirror/*` packages used by Tasks 2 and 3.

- [ ] **Step 1: Write the failing test** `scripts/linked-sql-dependencies.test.mjs` (run with `node --test`). It parses `pnpm-lock.yaml` `packages:` keys and, for every key that is not in `git show <baseCommit>:pnpm-lock.yaml`, asserts:
  - a matching `{name, version}` entry exists in `LINKED-SQL-DEPENDENCIES.json`, with `integrity` equal to the lock's `resolution.integrity`;
  - `lockSha256` equals the SHA-256 of the current lockfile;
  - the counts in the "Linked SQL npm distributions" section of `SOURCE_README.md` equal the number of additions and the two lockfile entry totals.
- [ ] **Step 2:** Run `node --test scripts/linked-sql-dependencies.test.mjs`. Expected: PASS on the current tree, which records the baseline (19 additions, 1,043 against 1,024).
- [ ] **Step 3:** `pnpm add --save-exact` the seven packages at the versions in Tech Stack. Run the test again. Expected: FAIL, listing 14 new packages missing from the inventory:
  - the seven `@codemirror/*` packages;
  - `@lezer/common` 1.5.7, `@lezer/lr` 1.4.14 and `@lezer/highlight` 1.2.5;
  - `style-mod` 4.1.5, `crelt` 1.0.7, `w3c-keyname` 2.2.8 and `@marijn/find-cluster-break` 1.0.4.

  If the lock resolves different versions, record what the lock says.
- [ ] **Step 4: Update the inventory and notices.**
  1. Download each new tarball from `https://registry.npmjs.org/<name>/-/<basename>-<version>.tgz`.
  2. Check its SHA-512 against the lock.
  3. Append `{name, version, url, integrity, sha256, sizeBytes}` to `packages` in name order, and update `lockSha256`.
  4. Update the `SOURCE_README.md` counts: 33 additions, and the new lockfile total against 1,024. Mention CodeMirror 6 beside DuckDB-Wasm and Apache Arrow.
  5. Run `pnpm notices`.
- [ ] **Step 5:** Run `node --test scripts/linked-sql-dependencies.test.mjs && pnpm notices:check`. Expected: PASS.
- [ ] **Step 6:** Commit by path: "Add CodeMirror 6 for the linked SQL editor and record its sources".

### Task 2: DuckDB dialect, completion namespace and lint ranges

**Files:**
- Create: `src/lib/linkedSql/editorLanguage.ts`, `src/lib/linkedSql/editorLanguage.test.ts`

**Interfaces:**
- Consumes: `@codemirror/lang-sql` (`SQLDialect`, `PostgreSQL`, `SQLNamespace`, `Completion`).
- Produces:
  - `export const duckdbDialect: SQLDialect`
  - `export type SourceFields = { alias: string; input?: {name: string; dtype: string}[]; presented?: {name: string; dtype: string}[] }`
  - `export function sqlNamespace(sources: SourceFields[]): SQLNamespace`
  - `export function aliasRanges(sql: string, alias: string): {from: number; to: number}[]`

- [ ] **Step 1: Write the failing tests:**
  - `duckdbDialect keywords`: the keyword set includes `qualify`, `asof`, `pivot`, `exclude`, `describe` and `hugeint`, and excludes `close`, `symbol`, `sector` and `quantity`.
  - `sqlNamespace orders completions`: for `[{alias:'holdings', input:[{name:'lot_id',dtype:'VARCHAR'}]}]`, the `holdings` children are labelled in this order: `lot_id` (boost 3, detail `VARCHAR`), then `filtered`, `selected`, `presented` (boost 2), then `_row_id`, `_filtered`, `_selected` (boost 1).
  - `sqlNamespace without fields`: a source with no `input` still offers its three views and the `_` columns.
  - `presented view fields`: `holdings.presented` children are the `presented` names when they are given.
  - `aliasRanges`:
    - `aliasRanges('SELECT * FROM profiles p JOIN x ON profiles.id=1','profiles')` equals `[{from:14,to:22},{from:36,to:44}]`;
    - quoted `"profiles"` matches;
    - `profiles_2` and text inside `'string literals'` do not match.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/linkedSql/editorLanguage.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.**
  - Build the dialect with `SQLDialect.define({...PostgreSQL.spec, keywords: …})`.
  - Take the keyword list from `prototype/codemirror-editor.src.js`.
  - For `aliasRanges`, use a single regex scan that skips quoted strings.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Add the DuckDB dialect and completion namespace for linked SQL".

### Task 3: `SqlCodeEditor` and `SqlField`

**Files:**
- Create: `src/components/SqlCodeEditor.tsx`, `src/components/SqlField.tsx`, `src/components/SqlCodeEditor.test.tsx`, `src/components/SqlField.test.tsx`

**Interfaces:**
- Consumes: Task 2's exports.
- Produces:
  - `export type SqlFieldHandle = { insert(text: string): void; focus(): void }`
  - `export type SqlFieldProps = { value: string; onChange(sql: string): void; onRun(kind: 'check' | 'preview'): void; namespace: SQLNamespace; unknownAlias?: string; invalid: boolean }`
  - `export const SqlField: ForwardRefExoticComponent<SqlFieldProps & RefAttributes<SqlFieldHandle>>`, in `SqlField.tsx`.
  - `export default SqlCodeEditor`, with the same props and handle, in `SqlCodeEditor.tsx`.
  - `export function hintText(cm: boolean, mac: boolean): string`, in `SqlField.tsx`.

- [ ] **Step 1: Write the failing tests** in `SqlCodeEditor.test.tsx` (jsdom; use `EditorView.findFromDOM` on `[aria-label="SQL"]`):
  - `external value replaces the doc in one transaction`: rerendering with a new `value` keeps the same `EditorView` instance, and `undo` brings the old text back.
  - `each user transaction calls onChange once`: dispatching an insert of a 1,200-line string calls `onChange` once, with the full text.
  - `an external value does not echo`: a value change from props does not call `onChange`.
  - `insert at the cursor`: with the selection at 7 in `SELECT  FROM t`, `insert('"x"')` gives `SELECT "x" FROM t` with the cursor at 10.
  - `Mod-Enter`: runs `onRun('preview')`. `Shift-Mod-Enter`: runs `onRun('check')`.
  - `Escape with completion open`: after `startCompletion` and with `completionStatus(state) === 'active'`, a keydown Escape on the content is not seen by a `document` keydown listener, and the list closes. With no completion open, the listener does see it.
  - `Tab`: Tab does not change the document.
  - `aria`: the content element has `aria-label="SQL"`, `aria-describedby="sql-help"`, and `aria-invalid="true"` when `invalid`.
  - `lint`: with `unknownAlias="profiles"`, `forEachDiagnostic` reports one diagnostic per `aliasRanges` range.
- [ ] **Step 2:** Write the failing `SqlField.test.tsx`:
  - `falls back to a textarea when the import rejects`: mock `./SqlCodeEditor` to reject. The `textbox` named SQL is a `TEXTAREA`, and `#sql-help` reads `hintText(false, mac)`.
  - `textarea insert keeps the cursor`: same expectation as the CodeMirror insert test.
  - `textarea shortcuts`: Ctrl+Enter runs `onRun('preview')` and Ctrl+Shift+Enter runs `onRun('check')`. With `navigator.platform` set to `MacIntel`, ⌘ (`metaKey`) is used instead.
  - `hintText`: all four combinations match the Global Constraints strings exactly.
  - `while loading`: a disabled textarea shows `value` until the import resolves.
- [ ] **Step 3:** Run both test files with `pnpm vitest run`. Expected: FAIL (modules missing).
- [ ] **Step 4: Implement** from `prototype/codemirror-editor.src.js`.
  - Extensions: `lineNumbers`, `history`, `drawSelection`, `indentOnInput`, `bracketMatching`, `closeBrackets`, `autocompletion`, `highlightActiveLine`, `sql({dialect, schema: namespace, upperCaseKeywords: true})`, a `linter` and a `keymap` built from `defaultKeymap`, `historyKeymap`, `closeBracketsKeymap` and `completionKeymap`, without `indentWithTab`.
  - Put the reconfigurable parts in `Compartment`s: namespace, lint and invalid.
  - Theme with `EditorView.theme` using the tokens listed in `CODEMIRROR.md`. Font size is `var(--bd-sm)`.
  - `SqlField` holds `lazy(() => import('./SqlCodeEditor'))` in a `Suspense` with an error boundary. Both the fallback and the loading state render the textarea, the loading one disabled.
  - Render `<p id="sql-help" className="bd-sql-keys">` beneath the field.
- [ ] **Step 5:** Run the tests again. Expected: PASS.
- [ ] **Step 6:** Commit: "Add the lazy CodeMirror 6 SQL field with a textarea fallback".

### Task 4: Card Parameters summary and dialog frame

**Files:**
- Modify: `src/components/LinkedSqlParameters.tsx`, `src/components/LinkedSqlParameters.test.tsx`, `src/components/WidgetCard.tsx` (the empty-state copy at the `sqlTable && !card.linkedSql` line)
- Replace: `src/components/LinkedSqlParameters.css`, with the package's `css/LinkedSqlParameters.css` (all `.sql-*` rules removed)

**Interfaces:**
- Consumes: `DialogShell` and `useModalDialog`. The existing `Editor` gains `onApplied(): void` and `fieldRef: Ref<SqlFieldHandle>` props.
- Produces:
  - `function SqlSummary({dashboard, card, open}: {dashboard: Dashboard; card: DashboardCard; open(): void})`
  - `function SqlDialog({card, close, children})`, a `DialogShell` wrapper that calls `useModalDialog(close)`.

- [ ] **Step 1: Write the failing tests.** Change the test helpers:
  - `editor()` becomes `await openEditor()`, which clicks **Edit SQL…** and returns `within(getByRole('dialog',{name:'Linked SQL table'}))`.
  - The SQL field is the textarea fallback: mock `./SqlCodeEditor` to reject in this file.

  New tests:
  - `summary statuses`:
    - with `linkedSql: undefined`, the summary shows "No query yet", the alias `source` and no excerpt;
    - with `applied` and no grant, "Review required";
    - after `grant(...)`, "Enabled locally";
    - after `revokeAll()`, "Review required", without remounting.
  - `summary excerpt`: a five-line query shows its first three lines followed by "…". A three-line query shows no "…".
  - `Edit SQL opens the shell`: the dialog has the eyebrow, title, subtitle, footer note and footer buttons in this order: Revert, Check SQL, Preview, Apply.
  - `Escape discards the draft`:
    1. Edit the SQL.
    2. Press Escape.
    3. Reopen. The SQL equals the saved query, and the store is unchanged.
  - `Apply closes the dialog`: with `applySql` resolved and the store updated, the dialog is gone and the summary shows the new excerpt.
  - `failed Apply stays open`: with `applySql` rejecting `SQL_QUERY`, the dialog stays open, with "Check field names, duplicate output names and types. Try an explicit cast." in `.bd-notice--error`.
  - `empty body copy`: in `WidgetCard.test.tsx` (or the existing card test), an editor sees "Choose sources and apply a query in Parameters → Edit SQL…".

  Keep the existing tests (`draftIsolation` and the rest) with only the helper changes. Their string assertions stay unchanged.
- [ ] **Step 2:** Run `pnpm vitest run src/components/LinkedSqlParameters.test.tsx`. Expected: the new tests FAIL, and the existing ones fail only for the missing **Edit SQL…**.
- [ ] **Step 3: Implement.**
  - Remove `Expanded`, `expanded` and the **Expand editor** button.
  - `LinkedSqlParameters` keeps its viewer and availability guards, renders `SqlSummary`, and renders `{open && <SqlDialog><Editor key=… onApplied={()=>setOpen(false)} …/></SqlDialog>}`.
  - `Editor` calls `onApplied()` after `await runtime.applySql` succeeds.
  - `SqlSummary` subscribes with `useSyncExternalStore(runtime.subscribe, …)` and with `onRevoke(d, …)`, using a state bump.
  - Swap the textarea for `<SqlField ref={fieldRef} …/>`. `insert()` calls `fieldRef.current.insert`, and the old `selectionStart` code is deleted.
  - Copy the CSS, adjusting selectors only where the React markup differs from the prototype.
- [ ] **Step 4:** Run the file again, plus `pnpm vitest run src/components`. Expected: PASS.
- [ ] **Step 5:** Commit: "Open the linked SQL editor in a DialogShell from a Parameters summary".

### Task 5: Trust strip, sources rail, binding panel and result panels

**Files:**
- Modify: `src/components/LinkedSqlParameters.tsx`, `src/components/LinkedSqlParameters.test.tsx`

**Interfaces:**
- Consumes: Task 4's `Editor` and Task 2's `sqlNamespace` and `SourceFields`.
- Produces: `SourceSchema` gains `onFields(fields: SourceFields): void`, which reports the names and dtypes it read. `Editor` keeps `Map<alias, SourceFields>` for `sqlNamespace`.

- [ ] **Step 1: Write the failing tests:**
  - `strip states`:
    - Before enabling, `.bd-ws-strip` shows "Review required", **Enable locally** (`bd-button--primary`) and **Revoke access** (`bd-button--danger`), because `card.linkedSql` is set.
    - After enabling, it shows "Enabled locally" and **Revoke access** only.
    - For a card with no `linkedSql` and no token, Revoke is absent.
  - `rail`: one `.bd-ws-card` per source shows its alias, the `tab / table` label and the status line from today's markup. **+ Add card** adds `source2`.
  - `selection`:
    - Nothing is selected on open, and "Choose a source to see its fields." shows.
    - Clicking a rail card opens its `.bd-service` panel and calls `readSnapshot` once. Clicking it again closes the panel.
  - `tokens insert`: clicking the `lot_id` token calls the field's `insert('"lot_id"')`. Hidden fields have the class `bd-sql-token--hidden`.
  - `revoke while open`: `revokeAll()` with a panel open closes the panel, shows "Review required" and leaves the dialog open (Review Focus 2).
  - `source becomes unavailable`: mock `readView` for `lots` to `stale: true` and fire `runtime.subscribe` listeners. The rail card shows "Open the source tab and refresh the table." and the notice shows "Repair unavailable sources before running SQL." (Review Focus 3).
  - `remove selected source`: removing the selected source with its panel open does not throw, and the panel clears.
  - `results`: Check SQL renders a `.bd-sql-result` with the heading "DESCRIBE result" and today's status sentence. Preview renders the heading "Preview" with today's caption. Neither appears before a run.
  - `unknown alias lint`: SQL naming `profiles` passes `unknownAlias="profiles"` to the field.
- [ ] **Step 2:** Run the file. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the markup from `prototype/index.html`.
  - Trust strip: `.bd-ws-strip` with `.bd-sql-binding`.
  - Rail: `.bd-ws-rail`, `.bd-ws-card` and `.bd-ws-card-new`.
  - Binding panel: `.bd-service`, with the alias input `Alias N`, the select `Change source N` and **Remove** `Remove <alias>`. These keep today's accessible names.
  - Tokens: `.bd-sql-token`.
  - Limits on the SQL label.
  - Notice: `.bd-notice--error`, holding `problem || error`.
  - Results: `.bd-sql-result` with `.bd-sql-table`. Types appear as `<code>`, and number cells are right-aligned by `dtype`.
  - Footer: status, Revert (`bd-button--ghost`), Check SQL, Preview, Apply (`bd-button--primary`), passed as `footerActions`.
  - The `schema` state becomes the selected rail index. `onRevoke` already clears it.
- [ ] **Step 4:** Run `pnpm vitest run src/components/LinkedSqlParameters.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit: "Restyle the linked SQL editor to match the shared dialogs".

### Task 6: End-to-end tests, help screenshots and docs

**Files:**
- Modify:
  - `e2e/fixtures/linked-sql.ts`, `e2e/linked-sql.spec.ts`
  - `src/help/topics/linked-sql.md`, `src/help/guide/linked-sql.md`
  - `docs/user-guide.md`, `docs/reference-manual/v5/README.md`
  - `src/help/shots/linked-sql-{editor,describe}-{dark,light}.png`
  - `docs/reference-manual/v5/images/linked-sql-{editor,describe}.png`

**Interfaces:**
- Produces:
  - `export async function openSqlEditor(widget: Locator): Promise<Locator>`, which opens Parameters, clicks **Edit SQL…** and returns the dialog.
  - `export async function fillSql(dialog: Locator, text: string)`: click the `[aria-label="SQL"]` content, select all with ControlOrMeta+A, then `insertText(text)`.

- [ ] **Step 1: Update the e2e tests** to the new flow:
  - Replace each **Expand editor** click with `openSqlEditor`, and each `getByLabel('SQL').fill` with `fillSql`.
  - The final assertion of `an editor can reopen…` becomes: the summary excerpt shows the first three lines of `query`, then reopening shows the full `query`. Read it with `EditorView.findFromDOM(...).state.doc.toString()` through `page.evaluate`.

  Add:
  - `Escape closes completion before the dialog`: type `holdings.`, wait for `.cm-tooltip-autocomplete`, press Escape. The tooltip is gone and the dialog stays visible. Press Escape again and the dialog is hidden (Review Focus 1).
  - `theme switch keeps the editor`: with the dialog open after an edit, set `data-theme="light"` on `<html>`, check the computed background of `.cm-editor`, then press ControlOrMeta+Z and expect the previous text (Review Focus 5).
  - `CodeMirror loads lazily`: the CodeMirror chunk request happens only after **Edit SQL…** is clicked (`page.on('request')`).
- [ ] **Step 2:** Run `pnpm e2e e2e/linked-sql.spec.ts e2e/linked-sql-worker.spec.ts`. Expected: PASS. Before the helper changes, they FAIL on **Expand editor**: capture that run for the RED record.
- [ ] **Step 3: Regenerate the screenshots.**
  - In the `an editor can reopen…` test, screenshot the dialog's `.bd-dialog` in both themes. Set `data-theme` to `dark`, then `light`, and use the output names `linked-sql-describe-{theme}.png` and `linked-sql-editor-{theme}.png`.
  - Copy the outputs to `src/help/shots/`, and the dark ones to `docs/reference-manual/v5/images/linked-sql-{describe,editor}.png`.
  - View every PNG before committing. Check for clipping, overlap and contrast.
- [ ] **Step 4: Rewrite the help, guide, user guide and manual text.**
  - Every **Expand editor** and **Collapse** sentence becomes the **Parameters → Edit SQL…** flow, plus one sentence on the summary.
  - Add one sentence on the shortcuts and suggestions.
  - Alt texts describe the dialog.
  - Show the before/after of each changed sentence in the review summary.
  - Run `rg -n "Expand editor|Collapse" src docs e2e`. Expected: no linked-SQL matches.
- [ ] **Step 5:** Run `pnpm vitest run src/help`. Expected: PASS.
- [ ] **Step 6:** Commit: "Update linked SQL tests, help and screenshots for the new dialog".

### Task 7: Source records and full verification

**Files:**
- Modify: `SOURCE-MANIFEST.json`, `source-offer.json` (rewritten by the script)

- [ ] **Step 1:** Run `pnpm lint && pnpm typecheck && pnpm test:run && pnpm build`. Expected: all pass.
  - Check the bundle: `rg -l "EditorView" dist/assets` matches only the lazy chunk, not the entry chunk.
- [ ] **Step 2:** Run `pnpm e2e`. Expected: PASS. Compare with the baseline recorded at setup; failures that were already in the baseline are listed, not fixed.
- [ ] **Step 3:** Run `python3 -B refresh-source.py`, then the CI source-records check: `git archive HEAD | tar -x -C "$tmp" && python3 -B "$tmp/verify-source.py"`, after committing (run it again after Step 4). Expected: PASS.
- [ ] **Step 4:** Commit `SOURCE-MANIFEST.json source-offer.json` by path: "Refresh V5 source records for the linked SQL dialog".
