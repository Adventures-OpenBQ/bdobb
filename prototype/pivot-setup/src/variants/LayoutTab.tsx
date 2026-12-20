// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant A "Layout tab": nine tabs become four. Layout does arrange, aggregation, grain and
// filters in one place; Style is the Presentation panel; Advanced keeps the rare tools.
import { useState } from "react";
import { EMPTY, STARTERS } from "../model";
import { CardTable, PresentationControls, useProto } from "../shared";
import { FieldPicker, Zones } from "../zones";
import { TemplateOutline } from "../template";

type Tab = "layout" | "filters" | "style" | "advanced";
export function LayoutTab() {
  const p = useProto(); const { model: m, card } = p; const stmt = card === "statement";
  const [open, setOpen] = useState(true); const [tab, setTab] = useState<Tab>(stmt ? "style" : "layout");
  const empty = !m.rows.length && !m.columns.length && !m.values.length;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "layout", label: stmt ? "Template" : "Layout" }, { id: "filters", label: "Filters", count: m.filters.filter(f => f.keep).length || undefined },
    { id: "style", label: "Style" }, { id: "advanced", label: "Advanced" }];
  const go = (t: Tab) => { if (t !== tab) { setTab(t); p.act(`Open ${t} tab`); } };
  return <div className="proto-card-body">
    <div className="proto-toolbar"><button type="button" className="card-action" aria-expanded={open} onClick={() => { setOpen(!open); p.act("Toggle drawer"); }}>{stmt ? "Layout & style" : "Pivot"}</button></div>
    {open ? <div className="pivot-drawer proto-drawer proto-a">
      <div className="proto-a-head">
        <div role="tablist" aria-label="Pivot sections" className="proto-tabs">{tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}>{t.label}{t.count ? <span className="pivot-drawer-badge" data-tone="count">{t.count}</span> : null}</button>)}</div>
        <span className="pivot-drawer-foot-spacer" />
        {tab === "layout" && !stmt && !empty ? <button type="button" onClick={() => p.set({ ...EMPTY }, "Clear layout")}>Clear layout</button> : null}
        <button type="button" aria-label="Close" onClick={() => { setOpen(false); p.act("Close drawer"); }}>×</button>
      </div>
      <div className="proto-a-body">
        {tab === "layout" ? (stmt ? <TemplateOutline onEdit={() => go("advanced")} /> : <>
          {empty ? <div className="proto-starters"><span className="proto-muted">Start from</span>{STARTERS.map(s => <button key={s.label} type="button" onClick={() => { p.set(s.model(), `Starter: ${s.label}`); if (s.style) p.setStyle(s.style, "Starter style"); }}>{s.label}</button>)}<span className="proto-muted">or add fields below.</span></div> : null}
          <div className="proto-a-layout"><FieldPicker /><Zones /></div>
        </>) : null}
        {tab === "filters" ? <FiltersTab /> : null}
        {tab === "style" ? <><PresentationControls />{!stmt ? <label className="proto-row"><input type="checkbox" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Grand total")} />Show grand total</label> : null}</> : null}
        {tab === "advanced" ? <Advanced stmt={stmt} /> : null}
      </div>
      <div className="pivot-drawer-foot"><span className="proto-muted">{stmt ? "Rows come from the statement template." : "Changes apply as you make them."}</span><span className="pivot-drawer-foot-spacer" /><button type="button" className="pivot-drawer-done" onClick={() => { setOpen(false); p.act("Done"); }}>Done</button></div>
    </div> : null}
    <CardTable />
  </div>;
}

function FiltersTab() {
  const { card } = useProto();
  if (card === "statement") return <p className="pivot-panel-note">Statement cards filter through their template's source. Unchanged in this prototype.</p>;
  return <div className="proto-a-filters">
    <p className="proto-muted">Filters also sit in the Layout tab. Here you also get result filters ("keep groups where Sum of Sales &gt; 10,000") and page selectors.</p>
    <Zones layout="stack" order={["filters"]} />
    <fieldset disabled className="proto-placeholder"><legend>Result filters</legend><p className="proto-muted">Same as main's Result filters tab. Not wired up in this prototype.</p></fieldset>
  </div>;
}

function Advanced({ stmt }: { stmt: boolean }) {
  const items = stmt ? [["Statement template", "Edit section lines, tagged totals and the source mapping."], ["Model", "Saved definition, warnings and repair."]]
    : [["Categories", "Custom buckets, fiscal grains and sort order."], ["Formulas", "Source and aggregate expressions."], ["Model", "Saved definition, warnings and repair."], ["Statement template", "Turn this pivot into a statement layout."]];
  return <ul className="proto-advanced">{items.map(([t, d]) => <li key={t}><button type="button" disabled>{t}</button><span className="proto-muted">{d} Same panel as main; not wired up in this prototype.</span></li>)}</ul>;
}
