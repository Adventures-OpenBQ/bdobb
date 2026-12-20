// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant B "Field list": an Excel-style sidebar beside the table. Tick a field to add it
// where it obviously belongs; drag between the four areas only when you disagree.
import { useState } from "react";
import { STARTERS } from "../model";
import { CardTable, PresentationControls, useProto } from "../shared";
import { FieldPicker, Zones } from "../zones";
import { TemplateOutline } from "../template";

export function FieldList() {
  const p = useProto(); const { model: m, card } = p; const stmt = card === "statement";
  const [open, setOpen] = useState(true); const [style, setStyleOpen] = useState(stmt);
  const empty = !m.rows.length && !m.columns.length && !m.values.length;
  return <div className="proto-card-body">
    <div className="proto-toolbar"><button type="button" className="card-action" aria-expanded={open} onClick={() => { setOpen(!open); p.act("Toggle field list"); }}>{open ? "Hide field list" : "Show field list"}</button></div>
    <div className="proto-b" data-open={open ? "" : undefined}>
      <div className="proto-b-table">{empty && !stmt ? <div className="proto-starters"><span className="proto-muted">Start from</span>{STARTERS.map(s => <button key={s.label} type="button" onClick={() => { p.set(s.model(), `Starter: ${s.label}`); if (s.style) p.setStyle(s.style, "Starter style"); }}>{s.label}</button>)}</div> : null}<CardTable /></div>
      {open ? <aside className="proto-b-side" aria-label="Pivot fields">
        <header><strong>{stmt ? "Statement" : "Pivot fields"}</strong><button type="button" aria-label="Close" onClick={() => { setOpen(false); p.act("Close field list"); }}>×</button></header>
        {stmt ? <TemplateOutline /> : <><FieldPicker checkboxes /><p className="proto-muted proto-b-help">Drag between areas below.</p><Zones layout="grid" order={["filters", "columns", "rows", "values"]} /></>}
        <details open={style} onToggle={e => setStyleOpen((e.target as HTMLDetailsElement).open)} className="proto-b-style"><summary>Style</summary>
          <PresentationControls compact />{!stmt ? <label className="proto-row"><input type="checkbox" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Grand total")} />Show grand total</label> : null}</details>
        <p className="proto-muted proto-b-more">More: {stmt ? "Statement template · Model" : "Formulas · Categories · Result filters · Model"} (unchanged, not wired up)</p>
      </aside> : null}
    </div>
  </div>;
}
