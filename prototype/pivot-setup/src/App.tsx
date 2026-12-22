// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Prototype shell: question, task, card switch, the mock card, a state panel and the variant switcher.
import { useEffect, useMemo, useState } from "react";
import { EMPTY, TASK, plainPivot, statementStyle, taskChecks, type Model, type Style } from "./model";
import { ProtoContext, type CardKind, type Proto } from "./shared";
import { Today } from "./variants/Today";
import { LayoutTab } from "./variants/LayoutTab";
import { FieldList } from "./variants/FieldList";
import { Sentence } from "./variants/Sentence";
import { AgGrid } from "./variants/AgGrid";

const VARIANTS = [
  { key: "current", name: "Today (main)", blurb: "Nine panels, as it ships on main. Aggregation, grain, filters, pages and formulas each have their own tab.", C: Today },
  { key: "A", name: "A · Four boxes", blurb: "Just Rows, Columns, Values and Filters, each with its own + Add. Aggregation and grain are chips on the field; everything else waits in a menu.", C: LayoutTab },
  { key: "B", name: "B · Field list", blurb: "One sidebar, like Excel. Tick a field and it lands where it obviously belongs; style sits at the bottom.", C: FieldList },
  { key: "AG", name: "AG Grid", blurb: "AG Grid Enterprise's Side Bar, rebuilt for comparison: Pivot Mode switch, column list, then Row Groups, Values and Column Labels. Filters are a second tool panel.", C: AgGrid },
  { key: "C", name: "C · Sentence", blurb: "No panel for the basics: the pivot reads as one editable sentence. Filters and style open below it when needed.", C: Sentence },
] as const;
type Key = (typeof VARIANTS)[number]["key"];
const fromUrl = (): Key => { const v = new URLSearchParams(location.search).get("variant"); return (VARIANTS.find(x => x.key === v)?.key ?? "current") as Key; };
const cardFromUrl = (): CardKind => (new URLSearchParams(location.search).get("card") === "statement" ? "statement" : "pivot");

export function App() {
  const [variant, setVariant] = useState<Key>(fromUrl); const [card, setCard] = useState<CardKind>(cardFromUrl);
  const [model, setModel] = useState<Model>(EMPTY);
  const [styles, setStyles] = useState<Record<CardKind, Style>>({ pivot: plainPivot, statement: statementStyle });
  const [closed, setClosed] = useState<Set<string>>(new Set()); const [log, setLog] = useState<string[]>([]);
  const reset = () => { setModel({ ...EMPTY }); setClosed(new Set()); setLog([]); setStyles({ pivot: plainPivot, statement: statementStyle }); };
  useEffect(() => {
    reset();
    try { const u = new URL(location.href); u.searchParams.set("variant", variant); u.searchParams.set("card", card); history.replaceState(null, "", u); } catch { /* opaque preview origin */ }
  }, [variant, card]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; if (t.closest("input, select, textarea, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const i = VARIANTS.findIndex(v => v.key === variant); setVariant(VARIANTS[(i + (e.key === "ArrowRight" ? 1 : VARIANTS.length - 1)) % VARIANTS.length].key);
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [variant]);
  const style = styles[card];
  const act = (label: string) => setLog(l => [...l, label]);
  const proto: Proto = useMemo(() => ({
    card, model, style, closed, setClosed,
    set: (next, label) => { setModel(next); act(label); }, act,
    setStyle: (s, label) => { setStyles(x => ({ ...x, [card]: s })); act(label); },
  }), [card, model, style, closed]);
  const v = VARIANTS.find(x => x.key === variant)!; const Body = v.C;
  const checks = taskChecks(model, style); const done = checks.filter(c => !c.bonus).every(c => c.ok);
  const i = VARIANTS.indexOf(v);
  return <ProtoContext.Provider value={proto}>
    <div className="proto-page">
      <header className="proto-bar">
        <div><span className="proto-tag">Prototype · throwaway</span><h1>How can setting up a pivot be easier and faster?</h1>
          <p className="proto-muted">{v.blurb}</p>
          <p className="proto-doc-link"><a href="./proposals.html">Read the proposals and comparison</a></p></div>
        <div className="proto-seg" role="group" aria-label="Card">{([["pivot", "Superstore pivot"], ["statement", "Superstore P&L (statement template)"]] as const).map(([k, l]) =>
          <button key={k} type="button" aria-pressed={card === k} onClick={() => setCard(k)}>{l}</button>)}</div>
      </header>
      <div className="proto-main">
        <section className="widget-card proto-card" aria-label="Mock card">
          <div className="proto-card-head"><strong>{card === "statement" ? "Superstore P&L" : "Superstore orders"}</strong><span className="proto-muted">{card === "statement" ? "View → Statement" : "9,994 rows · Perspective Superstore sample"}</span></div>
          <Body key={`${variant}-${card}`} />
        </section>
        <aside className="proto-state" aria-label="Prototype state">
          {card === "pivot" ? <><h2>Task</h2><p>{TASK}.</p>
            <ul className="proto-checks">{checks.map(c => <li key={c.label} data-ok={c.ok ? "" : undefined} data-bonus={c.bonus ? "" : undefined}>{c.ok ? "✓" : "○"} {c.label}{c.bonus ? " (optional)" : ""}</li>)}</ul>
            <p className="proto-count"><strong>{log.length}</strong> action{log.length === 1 ? "" : "s"}{done ? " · task complete" : ""}</p></>
            : <><h2>Task</h2><p>Fold the Sales section with "Keep totals visible" on: Total sales should stay. Then switch Style to Plain Pivot: folds stay as they are.</p><p className="proto-count"><strong>{log.length}</strong> actions</p></>}
          <button type="button" onClick={reset}>Reset</button>
          <details><summary>Action log</summary><ol className="proto-log">{log.map((l, j) => <li key={j}>{l}</li>)}</ol></details>
          <details><summary>Model and style</summary><pre>{JSON.stringify({ model: card === "pivot" ? model : "(statement template)", style, closed: [...closed] }, null, 1)}</pre></details>
        </aside>
      </div>
      <nav className="proto-switcher" aria-label="Variants">
        <button type="button" aria-label="Previous variant" onClick={() => setVariant(VARIANTS[(i + VARIANTS.length - 1) % VARIANTS.length].key)}>←</button>
        {VARIANTS.map(x => <button key={x.key} type="button" aria-pressed={x.key === variant} onClick={() => setVariant(x.key)}>{x.name}</button>)}
        <button type="button" aria-label="Next variant" onClick={() => setVariant(VARIANTS[(i + 1) % VARIANTS.length].key)}>→</button>
      </nav>
    </div>
  </ProtoContext.Provider>;
}
