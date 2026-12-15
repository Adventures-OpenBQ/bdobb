// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { DashboardCard } from "../types";
import { parseStyle, statementStyle, type Context, type Style } from "./policy";

export type Presentation = Partial<Record<Context, Style>>;
type Patch = { resetPivot?: true } & Partial<Pick<DashboardCard, "view" | "statement" | "pivotPresentation">>;

export const legacyStatementStyle: Style = Object.freeze({ ...statementStyle, lines: "all", keepTotals: false });

// Recover independent contexts on local load. Explicit edits and portable imports stay strict.
export function localPresentation(raw: unknown): Presentation | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const pivot = parseStyle("pivot" in raw && raw.pivot);
  const statement = parseStyle("statement" in raw && raw.statement);
  if (pivot || statement) return { ...(pivot && { pivot }), ...(statement && { statement }) };
}

function hasStatement(card: DashboardCard): boolean {
  return card.view === "statement" || card.statement !== undefined;
}

export function editCard(card: DashboardCard, patch: Patch): DashboardCard {
  const next = { ...card };
  if ("view" in patch) {
    if (patch.view === undefined) delete next.view;
    else if (["table", "chart", "raw", "transposed", "calendar", "statement"].includes(patch.view)) next.view = patch.view;
    else throw new TypeError("Invalid card view");
  }
  if ("statement" in patch) {
    if (patch.statement === undefined) delete next.statement;
    else {
      const state = patch.statement;
      if (!state || typeof state !== "object" || Array.isArray(state) ||
          Object.keys(state).some(key => key !== "collapsed") ||
          (state.collapsed !== undefined && (!Array.isArray(state.collapsed) || !state.collapsed.every(key => typeof key === "string"))))
        throw new TypeError("Invalid Statement sections");
      next.statement = state.collapsed ? { collapsed: [...state.collapsed] } : {};
    }
  }

  const styles = { ...card.pivotPresentation };
  if (patch.resetPivot) delete styles.pivot;
  if ("pivotPresentation" in patch) {
    const overrides = patch.pivotPresentation;
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) throw new TypeError("Invalid presentation");
    for (const [context, value] of Object.entries(overrides)) {
      const style = parseStyle(value);
      if (!style || (context !== "statement" && context !== "pivot")) throw new TypeError("Invalid presentation style");
      styles[context] = style;
    }
  }
  // A saved view or fold list is the only evidence of an older card's defaults.
  if (!styles.statement) {
    if (hasStatement(card) && !hasStatement(next)) styles.statement = legacyStatementStyle;
    else if (!hasStatement(card) && next.view === "statement") styles.statement = statementStyle;
  }
  if (styles.statement || styles.pivot) next.pivotPresentation = styles;
  else delete next.pivotPresentation;
  return next;
}
