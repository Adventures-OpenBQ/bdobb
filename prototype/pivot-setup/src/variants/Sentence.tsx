// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant C "Sentence": the pivot reads as one sentence you edit in place.
// "Show Sum of Sales by Region › State across Category › Sub-Category for all orders."
import { useState } from "react";
import { AGG_LABEL, FIELDS, GRAIN_LABEL, GRAINS, STARTERS, addSmart, aggsFor, field, presetOf, plainPivot, statementStyle, uid, type Agg, type Grain, type Model } from "../model";
import { CardTable, Icon, MemberChecklist, PresentationControls, useProto } from "../shared";

export function Sentence() {
  const p = useProto(); const { model: m, card, style } = p; const stmt = card === "statement";
  const [more, setMore] = useState<null | "filters" | "style" | "advanced">(null);
  const toggle = (k: "filters" | "style" | "advanced") => { setMore(more === k ? null : k); p.act(`Open ${k}`); };
  const preset = presetOf(style);
  const styleSwitch = <span className="proto-seg" role="group" aria-label="Style">{([["plain", "Plain Pivot", plainPivot], ["statement", "Statement", statementStyle]] as const).map(([k, l, s]) =>
    <button key={k} type="button" aria-pressed={preset === k} onClick={() => p.setStyle(s, `Style: ${l}`)}>{l}</button>)}{preset === "custom" ? <span className="proto-muted"> Custom</span> : null}</span>;
  return <div className="proto-card-body">
    <div className="proto-c">
      {stmt ? <p className="proto-sentence">Showing <span className="proto-token" data-static>Superstore P&amp;L template</span> by fiscal year · Style {styleSwitch}</p> : <SentenceLine />}
      {!stmt ? <div className="proto-starters"><span className="proto-muted">Try</span>{STARTERS.map(s => <button key={s.label} type="button" onClick={() => { p.set(s.model(), `Starter: ${s.label}`); if (s.style) p.setStyle(s.style, "Starter style"); }}>{s.label}</button>)}
        <span className="pivot-drawer-foot-spacer" />Style {styleSwitch}</div> : null}
      <p className="proto-c-more">More: {!stmt ? <><button type="button" className="proto-link" aria-expanded={more === "filters"} onClick={() => toggle("filters")}>Filters</button> · </> : null}
        <button type="button" className="proto-link" aria-expanded={more === "style"} onClick={() => toggle("style")}>Style options</button> · <button type="button" className="proto-link" aria-expanded={more === "advanced"} onClick={() => toggle("advanced")}>Advanced</button></p>
      {more === "style" ? <div className="proto-c-panel"><PresentationControls />{!stmt ? <label className="proto-row"><input type="checkbox" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Grand total")} />Show grand total</label> : null}</div> : null}
      {more === "filters" ? <div className="proto-c-panel"><FilterEditor /></div> : null}
      {more === "advanced" ? <div className="proto-c-panel"><p className="pivot-panel-note">{stmt ? "Statement template and Model" : "Categories, Formulas, Result filters, Model and Statement template"}: same panels as main, not wired up in this prototype.</p></div> : null}
    </div>
    <CardTable />
  </div>;
}

function SentenceLine() {
  const p = useProto(); const { model: m } = p;
  const textFields = FIELDS.filter(f => f.kind !== "number"); const numbers = FIELDS.filter(f => f.kind === "number");
  const setGroup = (axis: "rows" | "columns", i: number, id: string) => {
    if (!id) return p.set({ ...m, [axis]: m[axis].filter((_, j) => j !== i) }, "Remove from sentence");
    const g = { id: uid(), field: id, grain: field(id).kind === "date" ? "Y" as Grain : undefined, auto: field(id).kind === "date" };
    const next = m[axis].map((x, j) => (j === i ? g : x)).filter(x => x === g || x.field !== id);
    const other = axis === "rows" ? "columns" : "rows";
    p.set({ ...m, enabled: true, [axis]: next, [other]: m[other].filter(x => x.field !== id) }, "Edit sentence");
  };
  const groupTokens = (axis: "rows" | "columns") => <>{m[axis].map((g, i) => <span key={g.id} className="proto-token-wrap">{i ? <span className="proto-sep">›</span> : null}
    <select className="proto-token" aria-label={`${axis} level ${i + 1}`} value={g.field} onChange={e => setGroup(axis, i, e.target.value)}><option value="">(remove)</option>{textFields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
    {field(g.field).kind === "date" ? <select className="proto-token proto-token-sub" aria-label={`${g.field} grain`} value={g.grain} onChange={e => p.set({ ...m, [axis]: m[axis].map(x => x.id === g.id ? { ...x, grain: e.target.value as Grain, auto: false } : x) }, "Change grain")}>{GRAINS.map(gr => <option key={gr} value={gr}>by {GRAIN_LABEL[gr].toLowerCase()}</option>)}</select> : null}</span>)}
    <AddToken label={m[axis].length ? `Add a level under ${m[axis][m[axis].length - 1].field}` : `Add ${axis === "rows" ? "row" : "column"} grouping`} options={textFields.filter(f => ![...m.rows, ...m.columns].some(g => g.field === f.id)).map(f => f.id)} onPick={id => p.set(addSmart(m, id, axis), "Add to sentence")} placeholder={m[axis].length ? undefined : axis === "rows" ? "a row field" : "a column field"} /></>;
  return <p className="proto-sentence">
    Show {m.values.map((v, i) => <span key={v.id} className="proto-token-wrap">{i ? <span className="proto-sep">{i === m.values.length - 1 ? "and" : ","}</span> : null}
      <select className="proto-token proto-token-sub" data-warn={v.agg ? undefined : ""} aria-label={`${v.field} aggregation`} value={v.agg ?? ""} onChange={e => p.set({ ...m, values: m.values.map(x => x.id === v.id ? { ...x, agg: e.target.value as Agg, auto: false } : x) }, "Change aggregation")}>{!v.agg ? <option value="">choose</option> : null}{aggsFor(v.field).map(a => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}</select>
      <span className="proto-sep">of</span>
      <select className="proto-token" aria-label={`Value ${i + 1}`} value={v.field} onChange={e => p.set(e.target.value ? { ...m, values: m.values.map(x => x.id === v.id ? { ...x, field: e.target.value, agg: field(e.target.value).suggested ?? x.agg, auto: true } : x) } : { ...m, values: m.values.filter(x => x.id !== v.id) }, "Edit sentence")}><option value="">(remove)</option>{numbers.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></span>)}
    <AddToken label="Add a value" options={numbers.filter(f => !m.values.some(v => v.field === f.id)).map(f => f.id)} onPick={id => p.set(addSmart(m, id, "values"), "Add to sentence")} placeholder={m.values.length ? undefined : "a number"} />
    <span className="proto-sep">by</span>{groupTokens("rows")}
    <span className="proto-sep">across</span>{groupTokens("columns")}
    <span className="proto-sep">for</span><span className="proto-token" data-static>{m.filters.some(f => f.keep) ? m.filters.filter(f => f.keep).map(f => `${f.keep!.length} ${f.field}`).join(", ") : "all orders"}</span>
  </p>;
}

function AddToken({ label, options, onPick, placeholder }: { label: string; options: string[]; onPick: (id: string) => void; placeholder?: string }) {
  if (!options.length) return null;
  return <span className="proto-add-token"><select aria-label={label} title={label} value="" onChange={e => e.target.value && onPick(e.target.value)} data-empty={placeholder ? "" : undefined}>
    <option value="">{placeholder ?? "+"}</option>{options.map(o => <option key={o} value={o}>{o}</option>)}</select>{!placeholder ? null : <Icon name="chev" />}</span>;
}

function FilterEditor() {
  const p = useProto(); const { model: m } = p; const [sel, setSel] = useState<string>(m.filters[0]?.field ?? "Region");
  const f = m.filters.find(x => x.field === sel);
  return <div className="proto-two"><label>Filter <select value={sel} onChange={e => setSel(e.target.value)}>{FIELDS.filter(x => x.kind !== "number").map(x => <option key={x.id}>{x.id}</option>)}</select></label>
    <MemberChecklist key={sel} fieldId={sel} grain={field(sel).kind === "date" ? "Y" : undefined} keep={f?.keep ?? null} live onApply={keep => {
      const rest = m.filters.filter(x => x.field !== sel); p.set({ ...m, filters: keep ? [...rest, { id: uid(), field: sel, grain: field(sel).kind === "date" ? "Y" : undefined, keep }] : rest } as Model, "Pick members"); }} /></div>;
}
