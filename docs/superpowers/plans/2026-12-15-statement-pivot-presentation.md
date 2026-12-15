# Statement as a Pivot preset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let any Pivot use the Statement layout and customize it without changing financial results or existing dashboards.

**Architecture:** Project Statement, legacy Pivot and windowed execution rows into one presentation policy with shared React row components. Preserve each source's data ownership and use a versioned card overlay for portable settings. Keep the virtual index ahead of the viewport cache.

**Tech Stack:** TypeScript, React, Zustand, Vitest, Playwright, pnpm and existing Pivot workers.

**Spec:** [Approved design](../specs/2026-12-15-statement-pivot-presentation-design.md) at commit 83f307d8. Read both before execution.

## Global Constraints

- Keep View → Statement and Pivot → Statement template. Two built-ins and per-card Custom only.
- Missing settings preserve old visuals. No writes on load. No changes to formulas, filters, company or fiscal order, provider contracts, exports, linked results or agent data.
- Preserve zero, missing values and error cells. Never manufacture totals. Styling must not refetch or reaggregate.
- Respect viewer locks, keyboard focus, sticky columns, virtualization and selection. No second full dataset.
- Use the attached codex/statement-pivot-presentation worktree. Before testing read the current HANDOFF.md, IOS-REGRESSION-RUNBOOK.md and TEST-STORAGE-POLICY.md in the walk directory specified in AGENTS.md. Separate scratch from retained evidence. Record free space, owners and retained hashes, verify cleanup and write STORAGE-CLOSEOUT.json even on failure. No credentials in fixtures. No release or deployment.

## Review Focus

1. A legacy card loses its last fold while in Table. Its old styling must survive reload (T2).
2. Identical labels under different parents must never share fold state (T1).
3. A late block from an earlier revision must never resurrect hidden rows (T4).
4. Two instances of the same widget can have different settings after import (T3).
5. A keyboard user collapses a group at the viewport edge. Focus and the scroll anchor stay on the heading (T6).

---

## File map and execution order

Use the existing test fixtures under src/test and the test imports shown by adjacent suites. T1 owns pure policy. T2 owns card mutation. T3 owns transport. T4 owns the virtual index. T5 owns rendering. T6 owns drawer integration. T7 owns end-to-end verification and help. Execute in order, staging T7’s browser failure before T6 wiring. Paths below are repository relative. Each test snippet belongs in the named test file with the project's local imports and fixtures. Run commands from the worktree root. Keep expected failures as evidence and distinguish missing setup from a failing feature assertion.

### Task 1 — Presentation policy and stable folds

**Files**
- Create `src/lib/pivotPresentation/policy.ts`, `src/lib/pivotPresentation/policy.test.ts`
- Test `src/lib/pivotPresentation/policy.test.ts`

**Interfaces**
- Consumes StatementSection from src/lib/statementRows.ts and PivotRowMeta from src/lib/pivotTable.ts
- Produces `Style = { collapsible:boolean, indent:boolean, bold:boolean, keepTotals:boolean, lines:"none"|"sections"|"all" }. Context = "statement"|"pivot". Role = "group"|"detail"|"subtotal"|"total"|"grand". NodeMeta = { key:string, parents:string[], role:Role }. statementStyle:Style, visible(row:NodeMeta, closed:ReadonlySet<string>, style:Style):boolean, changeFolds(old:ReadonlySet<string>, keys:readonly string[], close:boolean):Set<string>, parseStyle(value:unknown):Style | undefined`

- [ ] Add this failing test.

```ts
it("retains direct summaries and independent duplicate labels", () => {
  const s = statementStyle
  expect(s).toEqual({collapsible:true,indent:true,bold:true,keepTotals:true,lines:"sections"})
  const closed = changeFolds(new Set(["other"]), ["a"], true)
  const line = {key:"profit",parents:["a"],role:"subtotal"} as const
  const row = {...line,parents:["a"]}
  expect(visible(row,closed,s)).toBe(true)
  expect(visible({...row,role:"detail"},closed,s)).toBe(false)
  expect(visible({...row,parents:["a","child"]},closed,s)).toBe(false)
  expect(visible({...row,parents:["b"],role:"detail"},closed,s)).toBe(true)
  expect(visible(row,closed,{...s,keepTotals:false})).toBe(false)
  expect(changeFolds(closed,["a"],false)).toEqual(new Set(["other"]))
  expect(parseStyle({...s,lines:"dotted"})).toBeUndefined()
})
```

- [ ] Run `pnpm exec vitest run src/lib/pivotPresentation/policy.test.ts`. Expect presentation policy missing.
- [ ] Implement policy.ts. Pin the built-in Statement defaults from the assertion. Only the immediate closed parent can retain a tagged summary. Any closed ancestor above it hides the row. Empty parents always survive. Disabling folds bypasses closed keys. Reject non-boolean flags, missing and extra fields. Use stable section IDs with name fallback and JSON-encoded path arrays for execution. Preserve existing opaque Pivot keys.
- [ ] Run `pnpm exec vitest run src/lib/pivotPresentation/policy.test.ts` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/lib/pivotPresentation/policy.ts src/lib/pivotPresentation/policy.test.ts
git commit -m "define Pivot presentation and fold semantics" -- src/lib/pivotPresentation/policy.ts src/lib/pivotPresentation/policy.test.ts
```

### Task 2 — Atomic card edits and legacy defaults

**Files**
- Create `src/lib/pivotPresentation/card.ts`, `src/stores/dashboardStore.presentation.test.ts`
- Modify `src/lib/types.ts`, `src/stores/dashboardStore.ts`, `src/components/WidgetCard.tsx`
- Test `src/stores/dashboardStore.presentation.test.ts`

**Interfaces**
- Consumes Style, Context, parseStyle and statementStyle from T1, DashboardCard from src/lib/types.ts
- Produces `Presentation = Partial<Record<Context,Style>>, DashboardCard.pivotPresentation?:Presentation, editCard(card:DashboardCard, patch:Partial<Pick<DashboardCard,"view"|"statement"|"pivotPresentation">>):DashboardCard. Store action patchPresentation(cardId:string, patch:Parameters<typeof editCard>[1]):Promise<void>`

- [ ] Add this failing test.

```ts
it("retains old defaults after the last fold is cleared", () => {
  const old = {view:"table",statement:{collapsed:["cash"]}} as DashboardCard
  const opened = editCard(old,{view:"statement"})
  const cleared = editCard(opened,{statement:undefined})
  const saved = JSON.parse(JSON.stringify(editCard(cleared,{view:undefined})))
  expect(editCard(saved,{view:"statement"}).pivotPresentation.statement)
    .toMatchObject({lines:"all",keepTotals:false})
  expect(editCard({} as DashboardCard,{view:"statement"}).pivotPresentation?.statement).toEqual(statementStyle)
  expect(old.statement?.collapsed).toEqual(["cash"])
})
```

- [ ] Run `pnpm exec vitest run src/stores/dashboardStore.presentation.test.ts`. Expect editCard missing.
- [ ] Implement editCard in card.ts. Resolve legacy evidence from the previous card before applying the patch, even for an empty collapsed list. Persist legacy all-lines, bold, indented, collapsible and keepTotals false on a marker-losing edit. Merge context overrides independently. Use the dashboard store’s existing serialized save path and route WidgetCard view and Statement fold writes through it. Reject invalid writes. Add a rejected-save test using the dashboardStore.test.ts persistence mock and assert the prior card remains and the failure is reported.
- [ ] Run `pnpm exec vitest run src/stores/dashboardStore.presentation.test.ts` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/lib/pivotPresentation/card.ts src/lib/types.ts src/stores/dashboardStore.ts src/components/WidgetCard.tsx src/stores/dashboardStore.presentation.test.ts
git commit -m "preserve existing Statement cards across atomic edits" -- src/lib/pivotPresentation/card.ts src/lib/types.ts src/stores/dashboardStore.ts src/components/WidgetCard.tsx src/stores/dashboardStore.presentation.test.ts
```

### Task 3 — Portable per-instance settings

**Files**
- Create `src/lib/pivotPresentation/portable.ts`, `src/lib/appsJson.presentation.test.ts`
- Modify `src/lib/appsJson.ts`, `src/lib/widgetData/persistence.ts`
- Test `src/lib/appsJson.presentation.test.ts`

**Interfaces**
- Consumes T2 Presentation, T1 parseStyle, Dashboard, App, ExtensionResult and ImportResult as in src/lib/temporal/portable.ts
- Produces `exportPresentation(d:Dashboard, base:(d:Dashboard)=>ExtensionResult<App>):ExtensionResult<App> and preparePresentation(input:unknown, prepare:(v:unknown)=>{plain:unknown,restore:(r:ImportResult)=>ImportResult}):{plain:unknown,restore:(r:ImportResult)=>ImportResult}`

- [ ] Add this failing test.

```ts
it("round trips repeated widget instances", () => {
  const d = {id:"d",name:"Two",tabs:[{id:"t",name:"T",cards:["a","b"].map((id,i)=>({
    id,widgetId:"cash",backendId:"demo",params:{},layout:{x:0,y:i*4,w:6,h:4},
    pivotPresentation:{pivot:{...statementStyle,indent:i===0}}
  }))}]} as Dashboard
  const result = exportCompatibleApp(d)
  expect(result.ok).toBe(true)
  if (!result.ok) throw Error("export failed")
  const cards = importApps([result.value],[]).dashboards[0].tabs[0].cards
  expect(cards.map(c=>c.pivotPresentation?.pivot?.indent)).toEqual([true,false])
})
```

- [ ] Run `pnpm exec vitest run src/lib/appsJson.presentation.test.ts`. Expect restored settings absent.
- [ ] Wrap the existing Temporal and v8 chain at exportCompatibleApp and importApps. Use a sibling version 1 overlay with entries {tab,index,settings}. Strip settings before older codecs, restore after validated import and omit the overlay for untouched cards. Reject duplicate, malformed and dangling entries. Verify local persistence using src/lib/widgetData/persistence.cleanV5.test.ts and extend the persistence projection only if needed. Add assertions for invalid flags, strict omission, legacy pivotView and unchanged cleanV5/cleanV8 results using their existing fixtures.
- [ ] Run `pnpm exec vitest run src/lib/appsJson.presentation.test.ts` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/lib/pivotPresentation/portable.ts src/lib/appsJson.ts src/lib/widgetData/persistence.ts src/lib/appsJson.presentation.test.ts
git commit -m "round trip Pivot styles without changing legacy profiles" -- src/lib/pivotPresentation/portable.ts src/lib/appsJson.ts src/lib/widgetData/persistence.ts src/lib/appsJson.presentation.test.ts
```

### Task 4 — Windowed group index and summary metadata

**Files**
- Create `src/lib/pivotPresentation/window.ts`, `src/lib/pivotPresentation/window.test.ts`
- Modify `src/components/renderers/LocalTableRenderer.tsx`, `src/components/renderers/TableRenderer.tsx`, `src/lib/tableExecution/types.ts`, `src/lib/tableExecution/resultStore.ts`, `src/hooks/useTableResult.ts`, `src/components/renderers/LocalTableRenderer.execution.test.tsx`
- Test `src/lib/pivotPresentation/window.test.ts src/components/renderers/LocalTableRenderer.execution.test.tsx`

**Interfaces**
- Consumes T1 Style and Role, RowBlock and existing ExecutionSlot. Extract executionIndex from LocalTableRenderer
- Produces `GroupIndex = {path:string[], offset:number, childCount:number, summaries:number[]}. projectWindow(groups:readonly GroupIndex[], top:number, closed:ReadonlySet<string>, style:Style):{count:number,locate:(i:number)=>{groupPath:string[],offset:number}}. ExecutionSlot.role?:Role`

- [ ] Add this failing test.

```ts
it("locates retained rows outside the loaded block", () => {
  const g = {path:["a"],offset:0,childCount:800,summaries:[300,799]}
  const w = projectWindow([g],2,new Set([JSON.stringify(g.path)]),statementStyle)
  expect(w.count).toBe(4)
  expect(w.locate(2)).toEqual({groupPath:["a"],offset:799})
  expect(w.locate(3)).toEqual({groupPath:[],offset:1})
})
```

- [ ] Run `pnpm exec vitest run src/lib/pivotPresentation/window.test.ts src/components/renderers/LocalTableRenderer.execution.test.tsx`. Expect projectWindow missing.
- [ ] Replace destructive descendant removal with independent fold keys and one bulk operation over the filtered hierarchy. Keep original child offsets. Compute subtree counts before resolving slots and request only missing visible blocks. Derive summary offsets from the surviving ordered line IDs and pinned template emphasis. Use existing group metadata for ordinary aggregate headings. For legacy in-memory Pivot derive the fold key list from the fully expanded filtered Pivot metadata and reuse the existing expansion map. Do not make an additional aggregation pass per style edit. For lazy sources retain one expansion intent per revision and discover children incrementally through requestRows, ignoring stale responses. Never assume a cache miss is an empty group. Test nested close/reopen, group aggregate with no separate total, unrelated filtered keys, stale revision, expanded count and bounded requests in the execution harness. Verify any optional metadata survives the active worker bridge without changing provider wire contracts.
- [ ] Run `pnpm exec vitest run src/lib/pivotPresentation/window.test.ts src/components/renderers/LocalTableRenderer.execution.test.tsx` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/lib/pivotPresentation/window.ts src/components/renderers/LocalTableRenderer.tsx src/components/renderers/TableRenderer.tsx src/lib/tableExecution/types.ts src/lib/tableExecution/resultStore.ts src/hooks/useTableResult.ts src/lib/pivotPresentation/window.test.ts src/components/renderers/LocalTableRenderer.execution.test.tsx
git commit -m "index folded Pivot groups before virtualization" -- src/lib/pivotPresentation/window.ts src/components/renderers/LocalTableRenderer.tsx src/components/renderers/TableRenderer.tsx src/lib/tableExecution/types.ts src/lib/tableExecution/resultStore.ts src/hooks/useTableResult.ts src/lib/pivotPresentation/window.test.ts src/components/renderers/LocalTableRenderer.execution.test.tsx
```

### Task 5 — Shared row and cell rendering

**Files**
- Create `src/components/renderers/PivotRows.tsx`
- Modify `src/components/renderers/StatementRenderer.tsx`, `src/components/renderers/StatementWorkerView.tsx`, `src/components/renderers/TableRenderer.tsx`, `src/styles.css`, `src/components/renderers/StatementRenderer.test.tsx`, `src/components/renderers/TableRenderer.execution.test.tsx`
- Test `src/components/renderers/StatementRenderer.test.tsx src/components/renderers/TableRenderer.execution.test.tsx`

**Interfaces**
- Consumes T1 NodeMeta, Style and visible, T4 ExecutionSlot, existing StatementRows, PivotRowMeta, formatCell
- Produces `PivotRow({meta,styleConfig,children,...props}:React.ComponentPropsWithoutRef<"tr"> & {meta:NodeMeta,styleConfig:Style}) and PivotCell(props:React.ComponentPropsWithoutRef<"td"> & {roleKind:Role}), GroupToggle(props:{open:boolean,label:string,onToggle:()=>void}). All return React.ReactElement. Add optional presentation?:Style to StatementWorkerView, StatementRenderer and TableViewProps`

- [ ] Add this failing test.

```tsx
it("retains only explicitly tagged visible summaries", () => {
  const items = statement.sections[1].items
  const input:StatementRows = {...statement,sections:[{id:"e",name:"Renamed",items:[
    ...items,{field:"p",label:"Profit",emphasis:"total",values:[0,undefined]}]}]}
  render(<StatementRenderer statement={input} presentation={statementStyle}
    collapsed={new Set(["e"])} onToggle={vi.fn()}/>)
  expect(screen.getByText("Profit")).toBeVisible()
  expect(screen.getByText("0")).toBeVisible()
  expect(screen.queryByText("Interest Expense")).toBeNull()
})
```

- [ ] Run `pnpm exec vitest run src/components/renderers/StatementRenderer.test.tsx src/components/renderers/TableRenderer.execution.test.tsx`. Expect tagged Profit is hidden.
- [ ] Create PivotRows.tsx and replace the independent Statement body and Pivot row branches with shared semantic row, cell and toggle components. Pass through refs, selection, sticky positioning and actions. Keep original markup semantics for plain Pivot and templates without overrides. Apply visibility after existing repeat, reading and line transforms. Keep snapshot and export ownership unchanged. Bind data attributes for role, depth, indent, bold and lines. Scope CSS to opted-in bodies, use a single stronger rule at group and total boundaries and a thin rule between details in all mode. Verify disabled folds, filters, multiple subtotals, numeric alignment, format and error parity with execution rows and unchanged existing readings/repeats tests.
- [ ] Run `pnpm exec vitest run src/components/renderers/StatementRenderer.test.tsx src/components/renderers/TableRenderer.execution.test.tsx` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/components/renderers/PivotRows.tsx src/components/renderers/StatementRenderer.tsx src/components/renderers/StatementWorkerView.tsx src/components/renderers/TableRenderer.tsx src/styles.css src/components/renderers/StatementRenderer.test.tsx src/components/renderers/TableRenderer.execution.test.tsx
git commit -m "render statements and Pivot rows with shared components" -- src/components/renderers/PivotRows.tsx src/components/renderers/StatementRenderer.tsx src/components/renderers/StatementWorkerView.tsx src/components/renderers/TableRenderer.tsx src/styles.css src/components/renderers/StatementRenderer.test.tsx src/components/renderers/TableRenderer.execution.test.tsx
```

### Task 6 — Drawer controls and view integration

**Files**
- Create `src/components/renderers/pivot-drawer/PresentationPanel.tsx`, `src/components/renderers/pivot-drawer/PresentationPanel.test.tsx`
- Modify `src/components/renderers/pivot-drawer/drawerState.ts`, `src/components/renderers/pivot-drawer/SectionIcon.tsx`, `src/components/renderers/pivot-drawer/PivotDrawer.tsx`, `src/components/renderers/LocalTableRenderer.tsx`, `src/components/WidgetCard.tsx`, `src/components/renderers/StatementWorkerView.tsx`, `src/styles/pivot-drawer.css`, `src/components/renderers/pivot-drawer/PivotDrawer.test.tsx`
- Test `src/components/renderers/pivot-drawer/PresentationPanel.test.tsx src/components/renderers/pivot-drawer/PivotDrawer.test.tsx`

**Interfaces**
- Consumes T1 Style and changeFolds, T2 patchPresentation, T4 index and T5 presentation prop
- Produces `PresentationPanel(props:{value:Style,plain:Style,grouped:boolean,locked:boolean,onChange:(s:Style)=>void,onFoldAll:(closed:boolean)=>void}):React.ReactElement`

- [ ] Add this failing test.

```tsx
it("changes lines independently and folds once", async () => {
  const user = userEvent.setup(), change = vi.fn(), fold = vi.fn()
  render(<PresentationPanel value={statementStyle} plain={{...statementStyle,indent:false}}
    grouped locked={false} onChange={change} onFoldAll={fold}/>)
  await user.selectOptions(screen.getByLabelText("Horizontal lines"),"all")
  expect(change).toHaveBeenCalledWith({...statementStyle,lines:"all"})
  await user.click(screen.getByRole("button",{name:"Collapse all"}))
  expect(fold).toHaveBeenCalledTimes(1)
  expect(fold).toHaveBeenCalledWith(true)
})
```

- [ ] Run `pnpm exec vitest run src/components/renderers/pivot-drawer/PresentationPanel.test.tsx src/components/renderers/pivot-drawer/PivotDrawer.test.tsx`. Expect PresentationPanel missing.
- [ ] Register presentation alongside Arrange. Supply the same panel in Statement with a Presentation trigger and a single applicable drawer section. Replace hardcoded Arrange fallback only for a drawer lacking Arrange. Keep template editing separate. Expose Plain Pivot, Statement, derived Custom, four switches, Expand all, Collapse all and None, Sections and totals, Every row. Resolve Plain Pivot from the original renderer defaults. Disable group-only actions for flat results with an explanation. Connect current context only. Keep old folds when hiding controls. Keep both drawer contexts bound to the correct card. Verify locked, pending and failed writes, Escape, focus return, arrow navigation, offscreen folds and preservation of heading focus and scroll position after keyboard activation at the viewport edge.
- [ ] Run `pnpm exec vitest run src/components/renderers/pivot-drawer/PresentationPanel.test.tsx src/components/renderers/pivot-drawer/PivotDrawer.test.tsx` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/components/renderers/pivot-drawer/PresentationPanel.tsx src/components/renderers/pivot-drawer/drawerState.ts src/components/renderers/pivot-drawer/SectionIcon.tsx src/components/renderers/pivot-drawer/PivotDrawer.tsx src/components/renderers/LocalTableRenderer.tsx src/components/WidgetCard.tsx src/components/renderers/StatementWorkerView.tsx src/styles/pivot-drawer.css src/components/renderers/pivot-drawer/PresentationPanel.test.tsx src/components/renderers/pivot-drawer/PivotDrawer.test.tsx
git commit -m "expose presentation controls in Pivot and Statement" -- src/components/renderers/pivot-drawer/PresentationPanel.tsx src/components/renderers/pivot-drawer/drawerState.ts src/components/renderers/pivot-drawer/SectionIcon.tsx src/components/renderers/pivot-drawer/PivotDrawer.tsx src/components/renderers/LocalTableRenderer.tsx src/components/WidgetCard.tsx src/components/renderers/StatementWorkerView.tsx src/styles/pivot-drawer.css src/components/renderers/pivot-drawer/PresentationPanel.test.tsx src/components/renderers/pivot-drawer/PivotDrawer.test.tsx
```

### Task 7 — Browser parity, portability and help

**Files**
- Create `e2e/statement-pivot-presentation.spec.ts`
- Modify `src/help/topics/statement-view.md`, `src/help/guide/statement-view.md`, `src/help/topics/tables.md`
- Test `e2e/statement-pivot-presentation.spec.ts`

**Interfaces**
- Consumes Existing e2e/statement-clean-v5.spec.ts seedApp, defaultSeed, read and memfs, T6 controls
- Produces `Playwright regression and help for the two entry points`

- [ ] Add this failing test and define seedCash(page:Page):Promise<void> using the named CSV seed before T6 integration.

```ts
// Extend the local cash-flow seed from statement-clean-v5.spec.ts.
test("custom rules survive reload without losing reported values", async ({page}) => {
  await seedCash(page)
  const card = page.getByRole("article")
  await card.getByRole("button",{name:"Presentation",exact:true}).click()
  await card.getByLabel("Horizontal lines").selectOption("none")
  await expect.poll(async () => JSON.parse(await read(page,"dashboards/d1.json") ?? "{}")
    .tabs?.[0].cards[0].pivotPresentation?.statement?.lines).toBe("none")
  await page.reload()
  await expect(card.getByRole("cell",{name:"-18",exact:true})).toBeVisible()
  await expect(card.getByRole("cell",{name:"-18",exact:true})).toHaveCSS("border-bottom-width","0px")
})
```

- [ ] Run `pnpm e2e e2e/statement-pivot-presentation.spec.ts`. Expect baseline lacks Presentation.
- [ ] Cover equivalent template and Statement results for multiple companies, errors and fiscal headers. Compare parsed CSV, JSON and XLSX values, linked rows, selection and provider request counts before and after a style change. Verify separate contexts, preset reset, disabled folds and legacy appearance. Check focus after keyboard collapse at the final visible group, verify no jump to the first row and compare scroll offsets. Capture dark/light and narrow/touch results with AX and target metadata. Document both entry points and which settings affect exports. Qualify physical iPad per AGENTS.md where applicable, recording device and simulator results separately.
- [ ] Run `pnpm e2e e2e/statement-pivot-presentation.spec.ts` and `pnpm typecheck`. Expect zero failures and no type errors.
- [ ] Run `pnpm test:run` and `pnpm e2e e2e/statement-clean-v5.spec.ts e2e/statement-template-v5.spec.ts e2e/statement-pivot-presentation.spec.ts`. Require passing assertions and inspect retained evidence. Record any blocked lane separately. Complete storage closeout.
- [ ] Review the diff and commit only the listed files that changed.

```sh
git add -- src/help/topics/statement-view.md src/help/guide/statement-view.md src/help/topics/tables.md e2e/statement-pivot-presentation.spec.ts
git commit -m "document Pivot presets and verify statement parity" -- src/help/topics/statement-view.md src/help/guide/statement-view.md src/help/topics/tables.md e2e/statement-pivot-presentation.spec.ts
```
