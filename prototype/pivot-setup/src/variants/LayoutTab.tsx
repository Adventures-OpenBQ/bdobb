// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant A "One panel": main's nine drawer tabs become one panel. Fields, Layout and Style sit
// side by side, and every other tab moves into a control you already touch:
//   Measures -> aggregation chip · Categories -> grain chip · Category filters, Pages, Result filters -> Filters zone
//   Formulas -> "+ Calculated value" in Values · Saved, Model, Statement template -> the card's ⋯ menu · Presentation -> Style
import { useState } from "react";
import { EMPTY, STARTERS } from "../model";
import { CardMenu, CardTable, PresentationControls, useProto } from "../shared";
import { FieldPicker, Zones } from "../zones";
import { TemplateOutline } from "../template";

export function LayoutTab() {
  const p = useProto(); const { model: m, card } = p; const stmt = card === "statement";
  const [open, setOpen] = useState(true); const [style, setStyle] = useState(true);
  const empty = !m.rows.length && !m.columns.length && !m.values.length;
  return <div className="proto-card-body">
    <div className="proto-toolbar"><button type="button" className="card-action" aria-expanded={open} onClick={() => { setOpen(!open); p.act("Toggle panel"); }}>{stmt ? "Style" : "Pivot"}</button><CardMenu /></div>
    {open ? <div className="pivot-drawer proto-drawer proto-a">
      <div className="proto-a-head"><strong>{stmt ? "Statement" : "Pivot"}</strong>
        <span className="proto-muted">{stmt ? "Rows come from the statement template; style them here." : "Changes apply as you make them."}</span>
        <span className="pivot-drawer-foot-spacer" />
        {!stmt && !empty ? <button type="button" onClick={() => p.set({ ...EMPTY }, "Clear layout")}>Clear layout</button> : null}
        <button type="button" aria-expanded={style} onClick={() => { setStyle(!style); p.act("Toggle style"); }}>{style ? "Hide style" : "Style"}</button>
        <button type="button" aria-label="Close" onClick={() => { setOpen(false); p.act("Close panel"); }}>×</button>
      </div>
      <div className="proto-a-body proto-a-wrap">
        {!stmt && empty ? <div className="proto-starters"><span className="proto-muted">Start from</span>{STARTERS.map(s => <button key={s.label} type="button" onClick={() => { p.set(s.model(), `Starter: ${s.label}`); if (s.style) p.setStyle(s.style, "Starter style"); }}>{s.label}</button>)}<span className="proto-muted">or add fields below.</span></div> : null}
        <div className="proto-a-layout" data-style={style ? "" : undefined} data-card={card}>
          {stmt ? <TemplateOutline /> : <><FieldPicker /><Zones /></>}
          {style ? <section className="proto-a-style" aria-label="Style"><h4>Style</h4><PresentationControls compact />
            {!stmt ? <label className="proto-switch"><input type="checkbox" role="switch" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Grand total")} />Show grand total</label> : null}</section> : null}
        </div>
      </div>
      <div className="pivot-drawer-foot"><span className="pivot-drawer-foot-spacer" /><button type="button" className="pivot-drawer-done" onClick={() => { setOpen(false); p.act("Done"); }}>Done</button></div>
    </div> : null}
    <CardTable />
  </div>;
}
