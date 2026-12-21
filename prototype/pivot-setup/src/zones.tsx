// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Drop zones shared by the Layout tab (A) and the Field list (B): each pill carries its own
// aggregation or grain chip, so nothing needs a second tab to finish.
import { useRef, useState, type DragEvent } from "react";
import { AGG_LABEL, FIELDS, GRAIN_LABEL, GRAINS, addSmart, aggsFor, field, members, moveGroup, obviousZone, uid, valueLabel, type Agg, type Grain, type Model, type Zone } from "./model";
import { Icon, MemberChecklist, useMenu, useProto, type MenuItem } from "./shared";

export const ZONE_LABEL: Record<Zone, string> = { rows: "Rows", columns: "Columns", values: "Values", filters: "Filters" };
type Drag = { kind: "field" | "group" | "value" | "filter"; id: string };
const MIME = "application/x-proto-pivot";
export const dragField = (e: DragEvent, id: string) => { e.dataTransfer.setData(MIME, JSON.stringify({ kind: "field", id })); e.dataTransfer.effectAllowed = "move"; };
const read = (e: DragEvent): Drag | null => { try { return JSON.parse(e.dataTransfer.getData(MIME)); } catch { return null; } };

/** One move rule for every source and target, which also handles reordering within a zone. */
export function place(m: Model, d: Drag, zone: Zone, at?: number): Model {
  if (d.kind === "field") return addSmart(m, d.id, zone, at);
  if (d.kind === "group") return moveGroup(m, d.id, zone, at);
  if (d.kind === "value") {
    const v = m.values.find(x => x.id === d.id)!; const rest = { ...m, values: m.values.filter(x => x.id !== d.id) };
    if (zone !== "values") return addSmart(rest, v.field, zone, at);
    const l = [...rest.values]; l.splice(at ?? l.length, 0, v); return { ...rest, values: l };
  }
  const f = m.filters.find(x => x.id === d.id)!; const rest = { ...m, filters: m.filters.filter(x => x.id !== d.id) };
  return zone === "filters" ? { ...rest, filters: [...rest.filters, f] } : addSmart(rest, f.field, zone, at);
}
export const inLayout = (m: Model, id: string) => m.rows.some(g => g.field === id) || m.columns.some(g => g.field === id) || m.values.some(v => v.field === id) || m.filters.some(f => f.field === id);
export const removeField = (m: Model, id: string): Model => ({ ...m, rows: m.rows.filter(g => g.field !== id), columns: m.columns.filter(g => g.field !== id), values: m.values.filter(v => v.field !== id), filters: m.filters.filter(f => f.field !== id) });
const removeFrom = (m: Model, id: string, z: Zone): Model => z === "values" ? { ...m, values: m.values.filter(v => v.field !== id) } : z === "filters" ? { ...m, filters: m.filters.filter(f => f.field !== id) } : { ...m, [z]: m[z].filter(g => g.field !== id) };
export const addObvious = (m: Model, id: string) => addSmart(m, id, obviousZone(id));

export function Zones({ layout = "grid", order = ["rows", "columns", "values", "filters"], add }: { layout?: "grid" | "stack" | "row"; order?: Zone[]; add?: boolean }) {
  const p = useProto(); const { model: m } = p; const menu = useMenu(); const [over, setOver] = useState<Zone | null>(null);
  const [pop, setPop] = useState<string | null>(null);
  const drop = (e: DragEvent, zone: Zone, at?: number) => { e.preventDefault(); e.stopPropagation(); setOver(null); const d = read(e); if (d) p.set(place(m, d, zone, at), `Drop in ${ZONE_LABEL[zone]}`); };
  const moveItems = (d: Drag, here: Zone, idx: number, len: number): MenuItem[] => [
    ...(["rows", "columns", "values", "filters"] as Zone[]).filter(z => z !== here).map(z => ({ label: `Move to ${ZONE_LABEL[z]}`, onSelect: () => p.set(place(m, d, z), `Move to ${ZONE_LABEL[z]}`) })),
    { label: "Move earlier", disabled: idx === 0, separatorBefore: true, onSelect: () => p.set(place(m, d, here, idx - 1), "Move earlier") },
    { label: "Move later", disabled: idx >= len - 1, onSelect: () => p.set(place(m, d, here, idx + 1), "Move later") },
  ];
  const extra = (d: Drag): MenuItem[] => {
    if (d.kind !== "value" || !m.rows.length) return [];
    const v = m.values.find(x => x.id === d.id)!;
    return [{ label: `Keep groups where ${v.agg ? valueLabel(v) : v.field}…`, separatorBefore: true, disabled: !v.agg, onSelect: () => p.set({ ...m, groupFilters: [...m.groupFilters, { id: uid(), level: 0, value: v.id, op: ">", n: 0 }] }, "Add group filter") }];
  };
  /** "+ Add" lists the fields that suit this box first; extras (results filter, calculated value) sit at the end. */
  const addItems = (z: Zone): MenuItem[] => {
    const used = (id: string) => z === "values" ? m.values.some(v => v.field === id) : z === "filters" ? m.filters.some(f => f.field === id) : m[z].some(g => g.field === id);
    const suits = (id: string) => z === "filters" || obviousZone(id) === z || (z === "columns" && field(id).kind === "text");
    const item = (f: typeof FIELDS[number]): MenuItem => ({ label: f.label, checked: used(f.id), stay: true, onSelect: () => p.set(used(f.id) ? removeFrom(m, f.id, z) : addSmart(m, f.id, z), `${used(f.id) ? "Remove" : "Add"} ${f.id} ${used(f.id) ? "from" : "to"} ${ZONE_LABEL[z]}`) });
    const first = FIELDS.filter(f => suits(f.id)), rest = FIELDS.filter(f => !suits(f.id));
    const items = [...first.map(f => item(f)), ...(rest.length ? [{ label: "Other fields", separatorBefore: true, submenu: rest.map(f => item(f)) }] : [])];
    if (z === "values") items.push({ label: "Calculated value… (not wired up)", disabled: true, separatorBefore: true });
    if (z === "filters") { const vs = m.values.filter(v => v.agg);
      items.push({ label: "Filter groups by a result", separatorBefore: true, disabled: !vs.length || !m.rows.length, submenu: vs.map(v => ({ label: `${valueLabel(v)} …`, onSelect: () => p.set({ ...m, groupFilters: [...m.groupFilters, { id: uid(), level: 0, value: v.id, op: ">", n: 0 }] }, "Add group filter") })) }); }
    return items;
  };
  const latest = useRef(addItems); latest.current = addItems;
  const pill = (d: Drag, here: Zone, idx: number, len: number, name: string, chip: React.ReactNode, remove: () => void) =>
    <li key={d.id} className="proto-pill" draggable onDragStart={e => { e.dataTransfer.setData(MIME, JSON.stringify(d)); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={e => e.preventDefault()} onDrop={e => drop(e, here, idx)}>
      <span className="proto-grip"><Icon name="grip" /></span>
      <button type="button" className="proto-pill-name" title="Move" onClick={e => menu.open(e, [...moveItems(d, here, idx, len), ...extra(d)], "Open move menu")}>{name}</button>
      {chip}
      <button type="button" className="proto-pill-x" aria-label={`Remove ${name}`} onClick={remove}><Icon name="x" /></button>
    </li>;
  const zone = (z: Zone) => {
    let body: React.ReactNode[] = [];
    if (z === "rows" || z === "columns") body = m[z].map((g, i) => pill({ kind: "group", id: g.id }, z, i, m[z].length, g.field,
      field(g.field).kind === "date" ? <select className="proto-chip" aria-label={`${g.field} grain`} value={g.grain} onChange={e => p.set({ ...m, [z]: m[z].map(x => x.id === g.id ? { ...x, grain: e.target.value as Grain, auto: false } : x) }, "Change grain")}>
        {GRAINS.map(gr => <option key={gr} value={gr}>{GRAIN_LABEL[gr]}</option>)}<option disabled>Fiscal year… (not wired up)</option><option disabled>Custom buckets… (not wired up)</option></select> : null,
      () => p.set({ ...m, [z]: m[z].filter(x => x.id !== g.id) }, "Remove")));
    if (z === "values") body = m.values.map((v, i) => pill({ kind: "value", id: v.id }, z, i, m.values.length, v.field,
      <span className="proto-chip-wrap"><select className="proto-chip" data-warn={v.agg ? undefined : ""} aria-label={`${v.field} aggregation`} value={v.agg ?? ""} onChange={e => p.set({ ...m, values: m.values.map(x => x.id === v.id ? { ...x, agg: e.target.value as Agg, auto: false } : x) }, "Change aggregation")}>
        {!v.agg ? <option value="">Choose</option> : null}{aggsFor(v.field).map(a => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}</select>
        {!add && v.auto && v.agg ? <span className="proto-suggested" title="Picked from the field's suggestion. Change it any time.">suggested</span> : null}</span>,
      () => p.set({ ...m, values: m.values.filter(x => x.id !== v.id) }, "Remove")));
    if (z === "filters") body = m.filters.map((f, i) => pill({ kind: "filter", id: f.id }, z, i, m.filters.length, f.field,
      <span className="proto-pop-anchor"><button type="button" className="proto-chip" aria-expanded={pop === f.id} onClick={() => { setPop(pop === f.id ? null : f.id); p.act("Open filter members"); }}>{f.page ? "Page" : f.keep ? `${f.keep.length} selected` : "All"}<Icon name="chev" /></button>
        {pop === f.id ? <div className="proto-popover" role="dialog" aria-label={`${f.field} members`}><MemberChecklist fieldId={f.field} grain={f.grain} keep={f.keep} live onApply={keep => p.set({ ...m, filters: m.filters.map(x => x.id === f.id ? { ...x, keep } : x) }, "Pick members")} />
          <label className="proto-switch"><input type="checkbox" role="switch" aria-label="Show as a page picker" checked={!!f.page} onChange={e => p.set({ ...m, filters: m.filters.map(x => x.id === f.id ? { ...x, page: e.target.checked, keep: e.target.checked ? [members(f.field, f.grain)[0].key] : null } : x) }, e.target.checked ? "Show as page picker" : "Stop page picker")} />Pick one at a time, above the table</label>
          <button type="button" className="pivot-drawer-done" onClick={() => setPop(null)}>Close</button></div> : null}</span>,
      () => p.set({ ...m, filters: m.filters.filter(x => x.id !== f.id) }, "Remove")));
    const after: React.ReactNode[] = [];
    if (z === "filters") m.groupFilters.forEach(g => { const v = m.values.find(x => x.id === g.value); if (!v) return;
      const upd = (patch: Partial<typeof g>, label: string) => p.set({ ...m, groupFilters: m.groupFilters.map(x => x.id === g.id ? { ...x, ...patch } : x) }, label);
      after.push(<li key={g.id} className="proto-pill proto-groupfilter" title="Keep only groups whose result passes this test">
        <select className="proto-chip" aria-label="Group level" value={g.level} onChange={e => upd({ level: Number(e.target.value) }, "Group filter level")}>{m.rows.map((r, i) => <option key={r.id} value={i}>{r.field}</option>)}</select>
        <span className="proto-gf-v" title={valueLabel(v)}>{v.field}</span>
        <select className="proto-chip" aria-label="Comparison" value={g.op} onChange={e => upd({ op: e.target.value as ">" | "<" }, "Group filter test")}><option value=">">&gt;</option><option value="<">&lt;</option></select>
        <input className="proto-chip proto-gf-n" type="number" aria-label="Threshold" value={g.n} onChange={e => upd({ n: Number(e.target.value) }, "Group filter value")} />
        <button type="button" className="proto-pill-x" aria-label="Remove group filter" onClick={() => p.set({ ...m, groupFilters: m.groupFilters.filter(x => x.id !== g.id) }, "Remove")}><Icon name="x" /></button></li>); });
    const hint = { rows: "Drop text fields here", columns: "Drop dates or text here", values: "Drop numbers here", filters: "Drop any field to filter it" }[z];
    return <section key={z} className="proto-zone" data-zone={z} data-over={over === z ? "" : undefined}
      onDragOver={e => { e.preventDefault(); setOver(z); }} onDragLeave={() => setOver(null)} onDrop={e => drop(e, z)}>
      <h4>{ZONE_LABEL[z]}{!add && (z === "rows" || z === "columns") ? <span className="proto-muted">{m[z].length > 1 ? " · outer first" : ""}</span> : null}</h4>
      <ul>{body}{after}</ul>{!add && !body.length && !after.length ? <p className="proto-zone-empty">{hint}</p> : null}
      {add ? <button type="button" className="proto-zone-add" aria-label={`Add to ${ZONE_LABEL[z]}`} onClick={e => menu.open(e, () => latest.current(z), `Open add menu: ${ZONE_LABEL[z]}`)}><Icon name="plus" />Add</button> : null}
      {!add && z === "values" ? <CalcValue /> : null}
      {!add && z === "filters" && m.values.some(v => v.agg) && m.rows.length && !m.groupFilters.length ? <p className="proto-zone-tip proto-muted">To filter by results, open a value's menu and choose "Keep groups where…".</p> : null}
    </section>;
  };
  return <div className="proto-zones" data-layout={layout}>{order.map(zone)}{menu.node}</div>;
}

/** Formulas, folded into Values: a calculated value is just another value. */
function CalcValue() {
  const { act } = useProto(); const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="proto-link proto-calc" onClick={() => { setOpen(true); act("Open calculated value"); }}>+ Calculated value</button>;
  return <div className="proto-calc-edit"><input aria-label="Formula" placeholder="e.g. Sum of Profit / Sum of Sales" disabled />
    <p className="proto-muted">Uses main's formula editor in place. Not wired up in this prototype.</p><button type="button" onClick={() => setOpen(false)}>Cancel</button></div>;
}

/** Fields grouped by type with search; double-click or + sends a field to its obvious zone. */
export function FieldPicker({ checkboxes }: { checkboxes?: boolean }) {
  const p = useProto(); const { model: m } = p; const [q, setQ] = useState(""); const menu = useMenu();
  const groups: { label: string; kind: string }[] = [{ label: "Dates", kind: "date" }, { label: "Text", kind: "text" }, { label: "Numbers", kind: "number" }];
  return <div className="proto-fields">
    <label className="proto-search"><Icon name="search" /><input type="search" placeholder="Search fields" aria-label="Search fields" value={q} onChange={e => setQ(e.target.value)} /></label>
    {groups.map(gr => { const fs = FIELDS.filter(f => f.kind === gr.kind && f.label.toLowerCase().includes(q.toLowerCase())); if (!fs.length) return null;
      return <div key={gr.kind} className="proto-field-group"><h5>{gr.label}</h5><ul>{fs.map(f => { const on = inLayout(m, f.id);
        return <li key={f.id} className="proto-field" data-on={on ? "" : undefined} draggable onDragStart={e => dragField(e, f.id)} onDoubleClick={() => !checkboxes && p.set(addObvious(m, f.id), `Add ${f.id}`)}>
          {checkboxes ? <label><input type="checkbox" checked={on} onChange={e => p.set(e.target.checked ? addObvious(m, f.id) : removeField(m, f.id), `${e.target.checked ? "Check" : "Uncheck"} ${f.id}`)} />{f.label}</label> : <span className="proto-field-name">{f.label}</span>}
          {!checkboxes ? <button type="button" className="proto-icon-btn" aria-label={`Add ${f.label} to ${ZONE_LABEL[obviousZone(f.id)]}`} title={`Add to ${ZONE_LABEL[obviousZone(f.id)]}`} onClick={() => p.set(addObvious(m, f.id), `Add ${f.id}`)}><Icon name="plus" /></button> : null}
          <button type="button" className="proto-icon-btn" aria-label={`More for ${f.label}`} title="Add to a specific area" onClick={e => menu.open(e, (["rows", "columns", "values", "filters"] as Zone[]).map(z => ({ label: `Add to ${ZONE_LABEL[z]}`, onSelect: () => p.set(addSmart(m, f.id, z), `Add ${f.id} to ${ZONE_LABEL[z]}`) })), "Open field menu")}>⋯</button>
        </li>; })}</ul></div>; })}
    {menu.node}
  </div>;
}
