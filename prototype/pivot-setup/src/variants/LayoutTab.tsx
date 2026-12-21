// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Variant A "Four boxes": main's nine drawer tabs become Rows, Columns, Values and Filters, each with
// its own "+ Add". Nothing else shows until you ask for it:
//   Measures -> aggregation chip · Categories -> grain chip on dates · Category filters, Pages -> the filter chip
//   Result filters, Formulas -> the end of the Filters / Values "+ Add" menus
//   Presentation -> one Style preset, details under "More" · Saved, Model, Statement template, Clear -> the card's ⋯ menu
import { useState } from "react";
import { EMPTY, STARTERS } from "../model";
import { CardMenu, CardTable, PresentationControls, useProto } from "../shared";
import { Zones } from "../zones";
import { TemplateOutline } from "../template";
import { plainPivot, presetOf, statementStyle } from "../model";

function StyleControl() {
  const p = useProto(); const { model: m, style, card } = p; const [more, setMore] = useState(false); const preset = presetOf(style);
  return <div className="proto-a-stylebar">
    <label>Style <select value={preset} onChange={e => p.setStyle(e.target.value === "plain" ? plainPivot : statementStyle, `Preset: ${e.target.value}`)}>
      <option value="plain">Plain</option><option value="statement">Statement</option>{preset === "custom" && <option disabled value="custom">Custom</option>}</select></label>
    <span className="proto-pop-anchor"><button type="button" aria-expanded={more} onClick={() => { setMore(!more); p.act("Toggle style details"); }}>More</button>
      {more ? <div className="proto-popover proto-a-stylepop" role="dialog" aria-label="Style details"><PresentationControls compact noPreset />
        {card !== "statement" ? <label className="proto-switch"><input type="checkbox" role="switch" checked={m.grandTotal} onChange={e => p.set({ ...m, grandTotal: e.target.checked }, "Grand total")} />Show grand total</label> : null}
        <button type="button" className="pivot-drawer-done" onClick={() => setMore(false)}>Close</button></div> : null}</span>
  </div>;
}

export function LayoutTab() {
  const p = useProto(); const { model: m, card } = p; const stmt = card === "statement";
  const [open, setOpen] = useState(true);
  const empty = !m.rows.length && !m.columns.length && !m.values.length;
  return <div className="proto-card-body">
    <div className="proto-toolbar"><button type="button" className="card-action" aria-expanded={open} onClick={() => { setOpen(!open); p.act("Toggle panel"); }}>{stmt ? "Style" : "Pivot"}</button>
      <CardMenu extra={stmt ? [] : [{ label: "Clear layout", disabled: empty, onSelect: () => p.set({ ...EMPTY }, "Clear layout") }]} /></div>
    {open ? <div className="pivot-drawer proto-drawer proto-a">
      {!stmt && empty ? <div className="proto-starters"><span className="proto-muted">Start from</span>{STARTERS.map(s => <button key={s.label} type="button" onClick={() => { p.set(s.model(), `Starter: ${s.label}`); if (s.style) p.setStyle(s.style, "Starter style"); }}>{s.label}</button>)}</div> : null}
      <div className="proto-a-main">{stmt ? <TemplateOutline /> : <Zones layout="row" add />}<StyleControl /></div>
    </div> : null}
    <CardTable />
  </div>;
}
