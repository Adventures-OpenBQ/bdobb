// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// PROTOTYPE - throwaway. See prototype/pivot-setup/README.md.
// Read-only outline of the statement template. Statement layout is owned by the template
// (Saved → Statement template on main), so the simplified UIs show it but never rearrange it.
import { useMemo } from "react";
import { statementRows } from "./model";
import { useProto } from "./shared";

export function TemplateOutline({ onEdit }: { onEdit?: () => void }) {
  const { closed, setClosed, act } = useProto();
  const rows = useMemo(() => statementRows().rows, []);
  const tops = rows.filter(r => r.depth === 0);
  return <div className="proto-template">
    <p className="proto-muted">This card's rows come from its statement template. Fold a section here or in the table.</p>
    <ol>{tops.map(t => { const kids = rows.filter(r => r.parents[r.parents.length - 1] === t.key); const isOpen = !closed.has(t.key);
      return <li key={t.key}>
        {kids.length ? <button type="button" className="proto-fold" aria-expanded={isOpen} onClick={() => { const c = new Set(closed); if (isOpen) c.add(t.key); else c.delete(t.key); setClosed(c); act(isOpen ? "Fold section" : "Unfold section"); }}>{isOpen ? "▾" : "▸"}</button> : <span className="proto-fold-gap" />}
        <strong>{t.label}</strong>{kids.length ? <span className="proto-muted"> · {kids.filter(k => k.role === "detail").length} lines{kids.some(k => k.role === "total") ? ", tagged total" : ""}</span> : <span className="proto-muted"> · {t.role === "grand" ? "grand line" : "line"}</span>}
      </li>; })}</ol>
    {onEdit ? <button type="button" onClick={onEdit}>Edit template</button> : null}
  </div>;
}
