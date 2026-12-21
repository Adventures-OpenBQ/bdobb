// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Pieces every variant shares: state context, the result table, Presentation controls, menus.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { compute, fmt, members, presetOf, plainPivot, statementRows, statementStyle, visible, type Model, type Style, type TreeRow, type Header } from "./model";

export type CardKind = "pivot" | "statement";
export type Proto = {
  card: CardKind; model: Model; style: Style; closed: Set<string>;
  set: (next: Model, label: string) => void; act: (label: string) => void;
  setStyle: (s: Style, label: string) => void; setClosed: (c: Set<string>) => void;
};
export const ProtoContext = createContext<Proto>(null as unknown as Proto);
export const useProto = () => useContext(ProtoContext);

/** The card's table: an ordinary pivot, or the statement template, through one presentation layer. */
export function CardTable() {
  const { card, model, style, closed, setClosed, act } = useProto();
  const result = useMemo(() => (card === "statement" ? null : compute(model)), [card, model]);
  const st = useMemo(() => (card === "statement" ? statementRows() : null), [card]);
  if (result?.kind === "flat") return <div className="proto-table-wrap"><p className="proto-table-note">Showing {result.shown} of {result.total.toLocaleString()} source rows. No pivot yet.</p>
    <table className="proto-table"><thead><tr>{result.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{result.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={typeof c === "number" ? "num" : ""}>{fmt(c)}</td>)}</tr>)}</tbody></table></div>;
  const tree = st ?? (result as Extract<ReturnType<typeof compute>, { kind: "tree" }>);
  const rows: TreeRow[] = tree.rows; const header: Header = tree.header;
  const rowHead = st ? "Line item" : (result as { rowHead: string }).rowHead;
  const toggle = (k: string) => { const n = new Set(closed); if (!n.delete(k)) n.add(k); setClosed(n); act(`${n.has(k) ? "Fold" : "Open"} section`); };
  const shown = rows.filter(r => visible(r, closed, style));
  return <div className="proto-table-wrap">
    {!st ? <PagePickers /> : null}
    {!st && result?.kind === "tree" && result.pending ? <p className="proto-table-note proto-warn">{result.pending} data column{result.pending > 1 ? "s need" : " needs"} an aggregation. Its cells stay blank.</p> : null}
    {st ? <p className="proto-table-note">View → Statement · Superstore P&amp;L template (illustrative template, computed figures).</p> : null}
    <table className="proto-table proto-pivot" data-lines={style.lines}>
      <thead>{header.levels.map((lvl, i) => <tr key={i}>{i === 0 ? <th rowSpan={header.levels.length} className="proto-rowhead">{rowHead}</th> : null}{lvl.map((c, j) => <th key={j} colSpan={c.span}>{c.label}</th>)}</tr>)}</thead>
      <tbody>{shown.map(r => {
        const foldable = style.collapsible && r.role === "group";
        const isClosed = closed.has(r.key);
        const emph = style.bold && r.role !== "detail";
        return <tr key={r.key} data-role={r.role} data-emph={emph ? "" : undefined}>
          <th scope="row" style={{ paddingLeft: 8 + (style.indent ? r.depth * 16 : 0) }}>
            {foldable ? <button type="button" className="proto-fold" aria-expanded={!isClosed} aria-label={`${isClosed ? "Open" : "Fold"} ${r.label}`} onClick={() => toggle(r.key)}>
              <svg viewBox="0 0 10 10" aria-hidden="true"><path d={isClosed ? "M3 1.5 7 5 3 8.5" : "M1.5 3 5 7 8.5 3"} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg></button> : null}
            {r.label}</th>
          {r.cells.map((c, j) => <td key={j} className="num" data-blank={c === "blank" ? "" : undefined}>{fmt(c)}</td>)}
        </tr>;
      })}</tbody>
    </table></div>;
}

/** Pages, folded into Filters: a filter shown as a page picker selects one member at a time above the table. */
function PagePickers() {
  const { model: m, set } = useProto(); const pages = m.filters.filter(f => f.page); if (!pages.length) return null;
  return <div className="proto-pages">{pages.map(f => { const all = members(f.field, f.grain);
    return <label key={f.id}>{f.field} <select value={f.keep?.[0] ?? ""} onChange={e => set({ ...m, filters: m.filters.map(x => x.id === f.id ? { ...x, keep: [e.target.value] } : x) }, "Change page")}>
      {all.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>; })}</div>;
}

/** Saved, Model and Statement template leave the pivot drawer: they act on the whole card, so they live in its menu. */
export function CardMenu({ extra = [] }: { extra?: MenuItem[] }) {
  const { card } = useProto(); const menu = useMenu();
  const base: MenuItem[] = card === "statement"
    ? [{ label: "Edit statement template… (main's editor, not wired up)", disabled: true }, { label: "Model details and repair… (not wired up)", disabled: true }]
    : [{ label: "Save layout as… (not wired up)", disabled: true }, { label: "Model details and repair… (not wired up)", disabled: true }, { label: "Turn into a statement… (not wired up)", disabled: true }];
  const items = extra.length ? [...extra, { ...base[0], separatorBefore: true }, ...base.slice(1)] : base;
  return <><button type="button" className="card-action" aria-label="Card menu" title="Card menu: save, model, statement template" onClick={e => menu.open(e, items, "Open card menu")}>⋯</button>{menu.node}</>;
}

export function groupedNow(p: Proto) { return p.card === "statement" || p.model.rows.length > 0; }
export function foldAll(p: Proto, close: boolean) {
  const rows = p.card === "statement" ? statementRows().rows : (() => { const r = compute(p.model); return r.kind === "tree" ? r.rows : []; })();
  p.setClosed(close ? new Set(rows.filter(r => r.role === "group").map(r => r.key)) : new Set()); p.act(close ? "Collapse all" : "Expand all");
}

/** Same controls, wording and preset rule as src/components/renderers/pivot-drawer/PresentationPanel.tsx. */
export function PresentationControls({ compact, noPreset }: { compact?: boolean; noPreset?: boolean }) {
  const p = useProto(); const { style } = p; const grouped = groupedNow(p);
  const preset = presetOf(style);
  const toggle = (key: Exclude<keyof Style, "lines">, label: string) => <label className="proto-switch"><input type="checkbox" role="switch" checked={style[key]}
    disabled={!grouped && key !== "bold"} onChange={e => p.setStyle({ ...style, [key]: e.target.checked }, label)} />{label}</label>;
  return <div className="pivot-presentation proto-presentation" data-compact={compact ? "" : undefined}>
    {!noPreset && <label>Preset <select value={preset} onChange={e => p.setStyle(e.target.value === "plain" ? plainPivot : statementStyle, `Preset: ${e.target.value}`)}>
      <option value="plain">Plain Pivot</option><option value="statement">Statement</option>{preset === "custom" && <option disabled value="custom">Custom</option>}</select></label>}
    {!grouped && <p className="proto-muted">Add a row group to enable indentation and section controls.</p>}
    <div className="proto-row">{toggle("collapsible", "Collapsible sections")}
      <button type="button" disabled={!grouped || !style.collapsible} onClick={() => foldAll(p, false)}>Expand all</button>
      <button type="button" disabled={!grouped || !style.collapsible} onClick={() => foldAll(p, true)}>Collapse all</button></div>
    <div className="proto-row">{toggle("indent", "Indent details")}{toggle("bold", "Bold totals")}</div>
    {toggle("keepTotals", "Keep totals visible when collapsed")}
    <label>Horizontal lines <select value={style.lines} onChange={e => p.setStyle({ ...style, lines: e.target.value as Style["lines"] }, "Horizontal lines")}>
      <option value="none">None</option><option value="sections">Sections and totals</option><option value="all">Every row</option></select></label>
  </div>;
}

// ---- menus -------------------------------------------------------------------
export type MenuItem = { label: string; onSelect?: () => void; checked?: boolean; disabled?: boolean; submenu?: MenuItem[]; separatorBefore?: boolean; stay?: boolean };
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null); const [sub, setSub] = useState<number | null>(null); const { act } = useProto();
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setPos({ x: Math.min(x, innerWidth - r.width - 8), y: Math.min(y, innerHeight - r.height - 8) }); }, [x, y]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    setTimeout(() => document.addEventListener("mousedown", down)); document.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [onClose]);
  return <div ref={ref} className="row-context-menu proto-menu" role="menu" style={{ left: pos.x, top: pos.y }}>
    {items.map((it, i) => <div key={i} className="proto-menu-item">
      {it.separatorBefore ? <div role="separator" /> : null}
      <button type="button" role={it.checked !== undefined ? "menuitemradio" : "menuitem"} aria-checked={it.checked} disabled={it.disabled} aria-haspopup={it.submenu ? "menu" : undefined} aria-expanded={it.submenu ? sub === i : undefined}
        onClick={() => { if (it.submenu) { setSub(sub === i ? null : i); act(`Open ${it.label} submenu`); return; } it.onSelect?.(); if (!it.stay) onClose(); }}>
        <span className="proto-check">{it.checked ? "✓" : ""}</span>{it.label}{it.submenu ? <span className="proto-sub-arrow">›</span> : null}</button>
      {it.submenu && sub === i ? <div className="proto-submenu">{it.submenu.map((s, j) => <button key={j} type="button" role="menuitemradio" aria-checked={!!s.checked} disabled={s.disabled} onClick={() => { s.onSelect?.(); if (!s.stay) onClose(); }}><span className="proto-check">{s.checked ? "✓" : ""}</span>{s.label}</button>)}</div> : null}
    </div>)}
  </div>;
}
export function useMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] | (() => MenuItem[]) } | null>(null);
  const { act } = useProto(); const close = useCallback(() => setMenu(null), []);
  /** Pass a function to keep a menu live while it stays open (items marked `stay`). */
  const open = (e: { currentTarget: HTMLElement }, items: MenuItem[] | (() => MenuItem[]), label = "Open menu") => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 2, items }); act(label); };
  // A getter, so a live menu reads items at the point the caller renders it (after its state is current).
  return { open, get node(): ReactNode { return menu ? <Menu x={menu.x} y={menu.y} items={typeof menu.items === "function" ? menu.items() : menu.items} onClose={close} /> : null; } };
}

/** Member checklist, applied on its own button like FacetFilterPopover's "Apply checklist". */
export function MemberChecklist({ fieldId, grain, keep, onApply, applyLabel = "Apply checklist", live }: { fieldId: string; grain?: import("./model").Grain; keep: string[] | null; onApply: (keep: string[] | null) => void; applyLabel?: string; live?: boolean }) {
  const all = members(fieldId, grain); const [sel, setSel] = useState<Set<string>>(new Set(keep ?? all.map(m => m.key))); const [q, setQ] = useState("");
  const commit = (s: Set<string>) => { if (live) onApply(s.size === all.length ? null : [...s]); };
  const shown = all.filter(m => m.label.toLowerCase().includes(q.toLowerCase()));
  return <div className="proto-checklist">
    {all.length > 8 ? <input type="search" placeholder="Search members" aria-label="Search members" value={q} onChange={e => setQ(e.target.value)} /> : null}
    <div className="proto-row"><button type="button" onClick={() => { const s = new Set(all.map(m => m.key)); setSel(s); commit(s); }}>Select all</button><button type="button" onClick={() => { const s = new Set<string>(); setSel(s); commit(s); }}>Clear</button><span className="proto-muted">{sel.size} of {all.length}</span></div>
    <ul>{shown.map(m => <li key={m.key}><label><input type="checkbox" checked={sel.has(m.key)} onChange={e => { const s = new Set(sel); if (e.target.checked) s.add(m.key); else s.delete(m.key); setSel(s); commit(s); }} />{m.label}</label></li>)}</ul>
    {!live ? <button type="button" className="pivot-panel-primary" onClick={() => onApply(sel.size === all.length ? null : [...sel])}>{applyLabel}</button> : null}
  </div>;
}

export function Icon({ name }: { name: "x" | "plus" | "grip" | "search" | "chev" }) {
  const d = { x: "M4 4l8 8M12 4l-8 8", plus: "M8 3v10M3 8h10", grip: "M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01", search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM11 11l3 3", chev: "M4 6l4 4 4-4" }[name];
  return <svg className="proto-icon" viewBox="0 0 16 16" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth={name === "grip" ? 2.4 : 1.5} strokeLinecap="round" /></svg>;
}
