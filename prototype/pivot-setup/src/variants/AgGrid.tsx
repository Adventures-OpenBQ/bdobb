// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant "AG Grid": a rebuild of AG Grid Enterprise's Side Bar (Columns and Filters tool panels), from
// https://www.ag-grid.com/javascript-data-grid/tool-panel-columns/ and .../pivoting/. No AG Grid dependency.
// Kept from AG: Pivot Mode switch; ticking a column in pivot mode groups a text/date column or aggregates a
// number; Column Labels only by drag or the right-click "Add to labels"; aggregation from the value pill's
// menu ("Value Aggregation"); values default to sum; dates group by their raw value (no grain control);
// filters live in a separate Filters tool panel. Not rebuilt: the optional Pivot Panel above the grid.
import { useState, type DragEvent } from "react";
import { AGG_LABEL, FIELDS, aggsFor, field, uid, type Agg, type Model } from "../model";
import { CardTable, Icon, MemberChecklist, useMenu, useProto, type MenuItem } from "../shared";

type Sec = "rows" | "values" | "columns";
const SEC_LABEL: Record<Sec, string> = { rows: "Row Groups", values: "Values", columns: "Column Labels" };
const MIME = "application/x-proto-ag";
const isDim = (id: string) => field(id).kind !== "number";
const inSec = (m: Model, id: string, s: Sec) => s === "values" ? m.values.some(v => v.field === id) : m[s].some(g => g.field === id);
const drop = (m: Model, id: string, s: Sec): Model => s === "values" ? { ...m, values: m.values.filter(v => v.field !== id) } : { ...m, [s]: m[s].filter(g => g.field !== id) };
/** AG keeps a column in one of Row Groups / Column Labels, and separately in Values. */
function addTo(m: Model, id: string, s: Sec, at?: number): Model {
  if (s === "values") { if (inSec(m, id, "values")) return m; return { ...m, values: [...m.values, { id: uid(), field: id, agg: (field(id).kind === "number" ? "sum" : "count") as Agg }] }; }
  const other: Sec = s === "rows" ? "columns" : "rows"; const base = drop(drop(m, id, other), id, s);
  const list = [...base[s]]; list.splice(at ?? list.length, 0, { id: uid(), field: id, grain: field(id).kind === "date" ? "D" : undefined }); return { ...base, [s]: list };
}
const fmtAgg = (agg: Agg | null, f: string) => `${(agg ? AGG_LABEL[agg] : "?").toLowerCase()}(${f})`;

export function AgGrid() {
  const p = useProto(); const { model: m, card } = p;
  const [panel, setPanel] = useState<"columns" | "filters" | null>("columns");
  const [pivot, setPivot] = useState(false); const [stash, setStash] = useState<Model["columns"]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); const [q, setQ] = useState(""); const [over, setOver] = useState<Sec | null>(null);
  const menu = useMenu();
  if (card === "statement") return <div className="proto-card-body"><p className="proto-table-note">AG Grid has no statement template or statement presentation. This card is shown as main renders it, for reference.</p><CardTable /></div>;
  const tab = (k: "columns" | "filters", label: string) => <button type="button" className="proto-ag-tab" aria-pressed={panel === k} onClick={() => { setPanel(panel === k ? null : k); p.act(`Side bar: ${label}`); }}>{label}</button>;
  const togglePivot = (on: boolean) => { setPivot(on); if (on) { p.set({ ...m, columns: stash }, "Pivot Mode on"); } else { setStash(m.columns); p.set({ ...m, columns: [] }, "Pivot Mode off"); } };
  const used = (id: string) => inSec(m, id, "rows") || inSec(m, id, "values") || inSec(m, id, "columns");
  const tick = (id: string, on: boolean) => {
    if (!pivot) { const h = new Set(hidden); if (on) h.delete(id); else h.add(id); setHidden(h); p.act(`${on ? "Show" : "Hide"} column ${id}`); return; }
    p.set(on ? addTo(m, id, isDim(id) ? "rows" : "values") : drop(drop(drop(m, id, "rows"), id, "columns"), id, "values"), `${on ? "Tick" : "Untick"} ${id}`);
  };
  const ctx = (e: React.MouseEvent, id: string) => { e.preventDefault(); const r = { currentTarget: e.currentTarget as HTMLElement };
    const items: MenuItem[] = [
      inSec(m, id, "rows") ? { label: `Un-Group by ${id}`, onSelect: () => p.set(drop(m, id, "rows"), `Un-Group by ${id}`) } : { label: `Group by ${id}`, onSelect: () => p.set(addTo(m, id, "rows"), `Group by ${id}`) },
      inSec(m, id, "values") ? { label: `Remove ${id} from values`, onSelect: () => p.set(drop(m, id, "values"), `Remove ${id} from values`) } : { label: `Add ${id} to values`, onSelect: () => p.set(addTo(m, id, "values"), `Add ${id} to values`) },
      ...(pivot ? [inSec(m, id, "columns") ? { label: `Remove ${id} from labels`, onSelect: () => p.set(drop(m, id, "columns"), `Remove ${id} from labels`) } : { label: `Add ${id} to labels`, onSelect: () => p.set(addTo(m, id, "columns"), `Add ${id} to labels`) }] : []),
    ];
    menu.open(r, items, `Right-click ${id}`);
  };
  const onDrop = (e: DragEvent, s: Sec, at?: number) => { e.preventDefault(); e.stopPropagation(); setOver(null); const id = e.dataTransfer.getData(MIME); if (!id) return;
    if (s !== "values" && field(id).kind === "number") return; // enableRowGroup / enablePivot are off for measures
    p.set(addTo(s === "values" ? m : m, id, s, at), `Drag ${id} to ${SEC_LABEL[s]}`); };
  const pillMenu = (e: React.MouseEvent, s: Sec, id: string, i: number, len: number) => {
    const move = (d: number): MenuItem => ({ label: d < 0 ? "Move Up" : "Move Down", disabled: d < 0 ? i === 0 : i >= len - 1, onSelect: () => {
      if (s === "values") { const l = [...m.values]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); p.set({ ...m, values: l }, "Move value"); }
      else { const l = [...m[s]]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); p.set({ ...m, [s]: l }, `Move ${SEC_LABEL[s]} pill`); } } });
    const items: MenuItem[] = s === "values"
      ? [{ label: "Value Aggregation", submenu: aggsFor(id).map(a => ({ label: AGG_LABEL[a], checked: m.values[i].agg === a, onSelect: () => p.set({ ...m, values: m.values.map((v, j) => j === i ? { ...v, agg: a } : v) }, `Aggregation: ${a}`) })) }, { ...move(-1), separatorBefore: true }, move(1), { label: "Remove", separatorBefore: true, onSelect: () => p.set(drop(m, id, s), "Remove pill") }]
      : [move(-1), move(1), { label: "Remove", separatorBefore: true, onSelect: () => p.set(drop(m, id, s), "Remove pill") }];
    menu.open({ currentTarget: e.currentTarget as HTMLElement }, items, "Open pill menu");
  };
  const section = (s: Sec) => { const pills = s === "values" ? m.values.map(v => ({ key: v.id, id: v.field, label: fmtAgg(v.agg, v.field) })) : m[s].map(g => ({ key: g.id, id: g.field, label: g.field }));
    return <section key={s} className="proto-ag-drop" data-over={over === s ? "" : undefined} aria-label={SEC_LABEL[s]} onDragOver={e => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)} onDrop={e => onDrop(e, s)}>
      <h5>{SEC_LABEL[s]}</h5>
      {pills.length ? <ul>{pills.map((x, i) => <li key={x.key} className="proto-ag-pill" draggable onDragStart={e => e.dataTransfer.setData(MIME, x.id)} onDrop={e => onDrop(e, s, i)} onContextMenu={e => pillMenu(e, s, x.id, i, pills.length)}>
        <span>{x.label}</span><button type="button" className="proto-icon-btn" aria-label={`Menu for ${x.label}`} onClick={e => pillMenu(e, s, x.id, i, pills.length)}>⋮</button>
        <button type="button" className="proto-icon-btn" aria-label={`Remove ${x.label}`} onClick={() => p.set(drop(m, x.id, s), "Remove pill")}><Icon name="x" /></button></li>)}</ul>
        : <p className="proto-ag-empty">Drag here to {s === "rows" ? "set row groups" : s === "values" ? "aggregate" : "set column labels"}</p>}
    </section>; };
  const cols = FIELDS.filter(f => f.label.toLowerCase().includes(q.toLowerCase()));
  return <div className="proto-card-body">
    <div className="proto-b proto-ag" data-open={panel ? "" : undefined}>
      <div className="proto-b-table"><CardTable /></div>
      {panel ? <aside className="proto-ag-panel" aria-label={panel === "columns" ? "Columns tool panel" : "Filters tool panel"}>
        {panel === "columns" ? <>
          <label className="proto-switch proto-ag-mode"><input type="checkbox" role="switch" checked={pivot} onChange={e => togglePivot(e.target.checked)} />Pivot Mode</label>
          <label className="proto-search"><Icon name="search" /><input type="search" placeholder="Search..." aria-label="Search columns" value={q} onChange={e => setQ(e.target.value)} /></label>
          <ul className="proto-ag-cols">{cols.map(f => { const on = pivot ? used(f.id) : !hidden.has(f.id);
            return <li key={f.id} draggable onDragStart={e => e.dataTransfer.setData(MIME, f.id)} onContextMenu={e => ctx(e, f.id)}>
              <span className="proto-grip"><Icon name="grip" /></span><label><input type="checkbox" checked={on} onChange={e => tick(f.id, e.target.checked)} />{f.label}</label></li>; })}</ul>
          {section("rows")}{section("values")}{pivot ? section("columns") : null}
        </> : <div className="proto-ag-filters">{FIELDS.filter(f => f.kind !== "number").map(f => { const cur = m.filters.find(x => x.field === f.id);
          return <details key={f.id} onToggle={e => (e.target as HTMLDetailsElement).open && p.act(`Open filter ${f.id}`)}><summary>{f.label}{cur?.keep ? <span className="proto-muted"> · filtered</span> : null}</summary>
            <MemberChecklist fieldId={f.id} grain={f.kind === "date" ? "Y" : undefined} keep={cur?.keep ?? null} live onApply={keep => p.set({ ...m, filters: keep === null ? m.filters.filter(x => x.field !== f.id) : cur ? m.filters.map(x => x.field === f.id ? { ...x, keep } : x) : [...m.filters, { id: uid(), field: f.id, grain: f.kind === "date" ? "Y" : undefined, keep }] }, `Filter ${f.id}`)} /></details>; })}</div>}
      </aside> : null}
      <nav className="proto-ag-tabs" aria-label="Side bar">{tab("columns", "Columns")}{tab("filters", "Filters")}</nav>
    </div>{menu.node}
  </div>;
}
