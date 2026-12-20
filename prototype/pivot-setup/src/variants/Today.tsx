// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant "Today": a faithful copy of main's drawer flow, so action counts compare fairly.
// Arrange on the left, eight tabs in the right rail, pill menus, Categories' Save trip, Measures, Category filters.
import { useRef, useState } from "react";
import { AGG_LABEL, FIELDS, GRAIN_LABEL, aggsFor, field, uid, type Grain, type Model } from "../model";
import { CardTable, MemberChecklist, PresentationControls, useMenu, useProto, type MenuItem } from "../shared";

type Tab = "arrange" | "presentation" | "categories" | "measures" | "pages" | "formulas" | "checklists" | "resultFilters" | "inspect";
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "arrange", label: "Arrange", hint: "Drag fields between lists · click a pill for actions" },
  { id: "presentation", label: "Presentation", hint: "Style rows and totals" },
  { id: "categories", label: "Categories", hint: "Define report categories and their transformations" },
  { id: "measures", label: "Measures", hint: "Choose aggregation for every data column" },
  { id: "pages", label: "Pages", hint: "Select the current report page" },
  { id: "formulas", label: "Formulas", hint: "Source and aggregate expressions" },
  { id: "checklists", label: "Category filters", hint: "Keep selected category members" },
  { id: "resultFilters", label: "Result filters", hint: "Filter report groups by their results" },
  { id: "inspect", label: "Saved", hint: "Configuration name, saved definitions, warnings and repair" },
];
type List = "available" | "rows" | "columns" | "values";
const LIST_NAME: Record<List, string> = { available: "Available", rows: "Row Groups", columns: "Column Groups", values: "Data Columns" };

export function Today() {
  const p = useProto(); const { model: m, card } = p;
  const [open, setOpen] = useState(true); const [tab, setTab] = useState<Tab>(card === "statement" ? "presentation" : "arrange");
  const select = (t: Tab) => { if (t !== tab) { setTab(t); p.act(`Open ${TABS.find(x => x.id === t)!.label} tab`); } };
  const tabs = card === "statement" ? TABS.filter(t => t.id === "presentation") : TABS;
  const current = TABS.find(t => t.id === tab)!;
  const waiting = m.enabled ? m.values.filter(v => v.agg === null).length : 0;
  return <div className="proto-card-body">
    <div className="proto-toolbar"><button type="button" className="card-action pivot-toggle" aria-expanded={open} data-pivot={m.enabled && m.rows.length + m.columns.length ? "on" : "off"} onClick={() => { setOpen(!open); p.act("Toggle drawer"); }}>{card === "statement" ? "Presentation" : "Pivot"}</button></div>
    {open ? <div className="pivot-drawer proto-drawer" data-mode="split" data-orientation="vertical">
      <div className="pivot-drawer-wide" role="tablist" aria-label="Pivot sections" aria-orientation="vertical">
        {tabs.map(t => <button key={t.id} type="button" role="tab" data-section={t.id} aria-selected={tab === t.id} className="pivot-drawer-tab" onClick={() => select(t.id)}>
          <span className="pivot-drawer-tab-label">{t.label}</span>
          {t.id === "arrange" ? <span className="pivot-drawer-badge" data-tone="count">{m.rows.length + m.columns.length}</span> : null}
          {t.id === "measures" ? <span className="pivot-drawer-badge" data-tone="count">{m.values.length}</span> : null}
          {t.id === "checklists" ? <span className="pivot-drawer-badge" data-tone="count">{m.filters.filter(f => f.keep).length}</span> : null}
        </button>)}
        <div className="pivot-drawer-panel" role="tabpanel">
          <div className="pivot-drawer-head"><strong className="pivot-drawer-title">{current.label}</strong><span className="pivot-drawer-hint">{current.hint}</span>
            {tab !== "arrange" && card !== "statement" ? <button type="button" onClick={() => select("arrange")}>Back to Arrange</button> : null}
            <button type="button" aria-label="Close pivot drawer" onClick={() => { setOpen(false); p.act("Close drawer"); }}>×</button></div>
          <div className="pivot-drawer-body">
            {tab === "arrange" ? <Arrange /> : tab === "presentation" ? <PresentationControls /> : tab === "categories" ? <Categories /> : tab === "measures" ? <Measures /> : tab === "checklists" ? <Checklists /> : <Elsewhere tab={tab} />}
          </div>
          <div className="pivot-drawer-foot">
            {tab === "arrange" ? <><label><input type="checkbox" role="switch" checked={m.enabled} onChange={e => p.set({ ...m, enabled: e.target.checked }, `Pivot on: ${e.target.checked}`)} />Pivot on</label>
              <label><input type="checkbox" defaultChecked onChange={() => p.act("Dismiss on table click")} />Dismiss on table click</label>
              {waiting ? <span className="pivot-drawer-foot-warn">{waiting} data column{waiting === 1 ? " needs" : "s need"} an aggregation</span> : null}</> : null}
            {tab === "measures" ? <label><input type="checkbox" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Show grand total")} />Show grand total</label> : null}
            <span className="pivot-drawer-foot-spacer" /><button type="button" className="pivot-drawer-done" onClick={() => { setOpen(false); p.act("Done"); }}>Done</button>
          </div>
        </div>
      </div>
    </div> : null}
    <CardTable />
  </div>;
}

function Arrange() {
  const p = useProto(); const { model: m } = p; const menu = useMenu(); const drag = useRef<{ id: string; from: List } | null>(null);
  const used = new Set([...m.rows, ...m.columns].map(g => g.field));
  const pills: Record<List, { id: string; name: string; tag: string }[]> = {
    available: FIELDS.filter(f => !used.has(f.id)).map(f => ({ id: f.id, name: f.label, tag: f.kind === "date" ? "date" : f.kind === "number" ? "float" : "string" })),
    rows: m.rows.map(g => ({ id: g.id, name: field(g.field).label, tag: field(g.field).kind === "date" ? (g.grain === "D" ? "date" : GRAIN_LABEL[g.grain!]) : "string" })),
    columns: m.columns.map(g => ({ id: g.id, name: field(g.field).label, tag: field(g.field).kind === "date" ? (g.grain === "D" ? "date" : GRAIN_LABEL[g.grain!]) : "string" })),
    values: m.values.map(v => ({ id: v.id, name: v.agg ? `${AGG_LABEL[v.agg]} of ${v.field}` : v.field, tag: v.agg ? AGG_LABEL[v.agg] : "Choose aggregation" })),
  };
  const fieldOf = (id: string, from: List) => from === "available" ? id : from === "values" ? m.values.find(v => v.id === id)!.field : [...m.rows, ...m.columns].find(g => g.id === id)!.field;
  /** main's ArrangePanel.move: a field becomes a native category (raw date) or an unaggregated measure. */
  const move = (id: string, from: List, to: List): void => {
    if (from === to) return; const f = fieldOf(id, from); let n: Model = m;
    if (from === "values") n = { ...n, values: n.values.filter(v => v.id !== id) };
    if (to === "values") {
      if (from === "values") return;
      n = { ...n, values: [...n.values, { id: uid(), field: f, agg: null }] };
    } else if (from === "values") { if (to === "available") return p.set(n, "Remove from Data Columns"); }
    if (to === "rows" || to === "columns") {
      const g = from === "rows" || from === "columns" ? [...m.rows, ...m.columns].find(x => x.id === id)! : { id: uid(), field: f, grain: field(f).kind === "date" ? "D" as Grain : undefined };
      n = { ...n, rows: n.rows.filter(x => x.id !== g.id), columns: n.columns.filter(x => x.id !== g.id) };
      n = { ...n, [to]: [...n[to], g] };
    }
    if (to === "available" && (from === "rows" || from === "columns")) n = { ...n, rows: n.rows.filter(x => x.id !== id), columns: n.columns.filter(x => x.id !== id) };
    p.set(n, `Move ${f} to ${LIST_NAME[to]}`);
  };
  const reorder = (list: "rows" | "columns" | "values", id: string, d: number) => {
    const arr = [...(m[list] as { id: string }[])]; const i = arr.findIndex(x => x.id === id); const j = i + d; if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]]; p.set({ ...m, [list]: arr }, d < 0 ? "Move earlier" : "Move later");
  };
  const items = (id: string, list: List): MenuItem[] => {
    const out: MenuItem[] = [];
    if (list !== "values") (["rows", "columns", "available", "values"] as List[]).filter(t => t !== list).forEach(t => out.push({ label: `Move to ${LIST_NAME[t]}`, onSelect: () => move(id, list, t) }));
    else {
      const v = m.values.find(x => x.id === id)!;
      out.push({ label: "Remove from Data Columns", onSelect: () => move(id, list, "available") });
      out.push({ label: "Aggregation", submenu: aggsFor(v.field).map(a => ({ label: AGG_LABEL[a], checked: v.agg === a, onSelect: () => p.set({ ...m, values: m.values.map(x => x.id === id ? { ...x, agg: a } : x) }, `Aggregation: ${AGG_LABEL[a]}`) })) });
      out.push({ label: `Duplicate ${v.field}`, onSelect: () => p.set({ ...m, values: [...m.values, { ...v, id: uid() }] }, "Duplicate") });
    }
    if (list !== "available") { const arr = m[list] as { id: string }[]; const i = arr.findIndex(x => x.id === id);
      out.push({ label: "Move earlier", disabled: i <= 0, onSelect: () => reorder(list, id, -1) }, { label: "Move later", disabled: i >= arr.length - 1, onSelect: () => reorder(list, id, 1) }); }
    return out;
  };
  return <>
    <div className="pivot-drawer-arrange-actions"><button type="button" disabled={!m.rows.length && !m.columns.length} title="Turn the pivot off and empty Row Groups and Column Groups; data columns stay" onClick={() => p.set({ ...m, enabled: false, rows: [], columns: [] }, "Clear groups")}>Clear groups</button></div>
    <div className="pivot-columns">{(["available", "rows", "columns", "values"] as List[]).map(list => <div className="pivot-column" key={list}>
      <h3>{LIST_NAME[list]}<span className="pivot-column-count">{pills[list].length}</span></h3>
      <div className="pivot-list" data-list={list} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const d = drag.current; drag.current = null; if (d) move(d.id, d.from, list); }}>
        {pills[list].map(pl => <button type="button" key={pl.id} className="pivot-pill" draggable title={pl.name} data-warn={pl.tag === "Choose aggregation" ? "" : undefined}
          onDragStart={() => { drag.current = { id: pl.id, from: list }; }} onClick={e => menu.open(e, items(pl.id, list), "Open pill menu")}>
          <span className="pivot-pill-name">{pl.name}</span><span className="pivot-pill-tag">{pl.tag}</span></button>)}
        {!pills[list].length ? <p className="pivot-empty">Drop here</p> : null}
      </div></div>)}</div>
    {menu.node}
  </>;
}

/** CategoryEditor: pick a category, edit a draft, and nothing changes until Save category. */
function Categories() {
  const p = useProto(); const { model: m } = p; const cats = [...m.rows.map(g => ({ g, axis: "rows" as const })), ...m.columns.map(g => ({ g, axis: "columns" as const }))];
  const [sel, setSel] = useState<string | null>(null); const cur = cats.find(c => c.g.id === sel);
  const [grain, setGrain] = useState<Grain | undefined>(); const [axis, setAxis] = useState<"rows" | "columns">("rows");
  const load = (id: string) => { const c = cats.find(x => x.g.id === id)!; setSel(id); setGrain(c.g.grain); setAxis(c.axis); p.act("Load category"); };
  return <div className="table-model-authoring proto-categories">
    <fieldset><legend>Categories</legend>{cats.length ? cats.map(c => <button key={c.g.id} type="button" aria-pressed={c.g.id === sel} onClick={() => load(c.g.id)}>{c.g.field}</button>) : <p className="proto-muted">No categories yet. Drag a field into Row Groups or Column Groups.</p>}
      <button type="button" className="pivot-category-new" onClick={() => p.act("New category")}>New category</button></fieldset>
    {cur ? <fieldset><legend>Category definition</legend>
      <label>Category name <input defaultValue={cur.g.field} onBlur={() => p.act("Edit name")} /></label>
      <label>Source field <select defaultValue={cur.g.field} disabled><option>{cur.g.field}</option></select></label>
      {field(cur.g.field).kind === "date" ? <label>Transformation <select value={grain} onChange={e => { setGrain(e.target.value as Grain); p.act("Change transformation"); }}>
        <option value="D">Native</option><option value="Y">Y</option><option value="Q">Q</option><option value="M">M</option><option disabled>FY</option><option disabled>FQ</option></select></label> : <label>Transformation <select disabled><option>Native</option></select></label>}
      <label>Position <select value={axis} onChange={e => { setAxis(e.target.value as "rows" | "columns"); p.act("Change position"); }}><option value="rows">Rows</option><option value="columns">Columns</option></select></label>
      <label>Sort by <select disabled><option>Member value</option></select></label>
      <div className="proto-row"><button type="button" className="pivot-category-save" onClick={() => {
        const g = { ...cur.g, grain }; const n = { ...m, rows: m.rows.filter(x => x.id !== g.id), columns: m.columns.filter(x => x.id !== g.id) };
        p.set({ ...n, [axis]: [...n[axis], g] }, "Save category");
      }}>Save category</button><button type="button" onClick={() => { p.set({ ...m, rows: m.rows.filter(x => x.id !== cur.g.id), columns: m.columns.filter(x => x.id !== cur.g.id) }, "Delete category"); setSel(null); }}>Delete category</button></div>
    </fieldset> : null}
  </div>;
}

function Measures() {
  const p = useProto(); const { model: m } = p; const [src, setSrc] = useState(FIELDS[7].id);
  return <div className="table-model-authoring pivot-measure-panel">
    <fieldset><legend>Add a measure</legend><div className="pivot-panel-row"><label>Measure source <select value={src} onChange={e => setSrc(e.target.value)}>{FIELDS.map(f => <option key={f.id}>{f.id}</option>)}</select></label>
      <button type="button" className="pivot-panel-primary" onClick={() => p.set({ ...m, values: [...m.values, { id: uid(), field: src, agg: null }] }, "Add measure")}>Add measure</button></div></fieldset>
    <div className="pivot-measure-list">{m.values.map(v => { const sug = field(v.field).suggested; return <div key={v.id} className="pivot-measure-card">
      <div className="pivot-measure-title"><strong>{v.agg ? `${AGG_LABEL[v.agg]} of ${v.field}` : v.field}</strong><span>from {v.field}</span>
        {!v.agg ? <span className="pivot-panel-warning">Choose an aggregation for this measure.</span> : null}
        {!v.agg && sug ? <button type="button" className="pivot-panel-primary" onClick={() => p.set({ ...m, values: m.values.map(x => x.id === v.id ? { ...x, agg: sug } : x) }, "Use suggested")}>Use suggested {AGG_LABEL[sug]}</button> : null}</div>
      <label>Aggregation <select value={v.agg ?? ""} onChange={e => p.set({ ...m, values: m.values.map(x => x.id === v.id ? { ...x, agg: (e.target.value || null) as typeof v.agg } : x) }, "Aggregation select")}><option value="">Choose aggregation</option>{aggsFor(v.field).map(a => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}</select></label>
      <div className="pivot-panel-row"><button type="button" onClick={() => p.set({ ...m, values: [...m.values, { ...v, id: uid() }] }, "Duplicate")}>Duplicate</button><button type="button" onClick={() => p.set({ ...m, values: m.values.filter(x => x.id !== v.id) }, "Remove")}>Remove</button></div>
    </div>; })}</div>
    {!m.values.length ? <p className="pivot-panel-note">No measures yet.</p> : null}<p className="pivot-panel-note">Arrange controls column order.</p>
  </div>;
}

function Checklists() {
  const p = useProto(); const { model: m } = p; const cats = [...m.rows, ...m.columns]; const [sel, setSel] = useState("");
  const g = cats.find(c => c.id === sel); const f = g ? m.filters.find(x => x.field === g.field) : undefined;
  return <div className="pivot-category-panel pivot-filter-layout proto-two">
    <fieldset className="pivot-category-list"><legend>Checklist category</legend>
      <ul>{cats.map(c => { const ff = m.filters.find(x => x.field === c.field); return <li key={c.id} data-selected={sel === c.id ? "" : undefined}><button type="button" onClick={() => { setSel(c.id); p.act("Choose checklist category"); }}>{c.field}</button><span>{ff?.keep ? `${ff.keep.length} selected` : "All"}</span></li>; })}</ul>
      {!cats.length ? <p className="proto-muted">Only categories can be filtered. Add one in Arrange first.</p> : null}</fieldset>
    <div>{g ? <MemberChecklist key={g.id} fieldId={g.field} grain={g.grain} keep={f?.keep ?? null} onApply={keep => p.set({ ...m, filters: [...m.filters.filter(x => x.field !== g.field), { id: uid(), field: g.field, grain: g.grain, keep }] }, "Apply checklist")} /> : <p className="pivot-panel-note">Choose a category to filter its members.</p>}</div>
  </div>;
}

function Elsewhere({ tab }: { tab: Tab }) {
  const text: Partial<Record<Tab, string>> = { pages: "Pages category, page member, Save page.", formulas: "Source and aggregate formula editor.", resultFilters: "Filter level, calculation, operator, comparison value.", inspect: "Configuration name, Model inspector and the Statement template editor (Model | Statement template)." };
  return <p className="pivot-panel-note">Unchanged in this prototype and not wired up. On main this tab holds: {text[tab]}</p>;
}
