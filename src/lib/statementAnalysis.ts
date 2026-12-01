// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { CellFormat } from "./format";
import { exportRows, type StatementItem, type StatementRows } from "./statementRows";
import { NOT_MONEY, UNITS, type VocabularyStatement } from "./statementModel/vocabulary";

/**
 * Two readings of a statement beside its reported figures, each derived from
 * the rows the Statement view already holds and from nothing else:
 *
 *   share  -- every money line as a fraction of the statement's own base in
 *             the same period: revenue for an income statement, total assets
 *             for a balance sheet. A cash flow statement has no base of its
 *             own and offers none.
 *   change -- every line against the same line one fiscal year earlier, for
 *             the same reporter (statementRows' `priorYear`). A quarter is
 *             set against the same quarter a year before, not the one before.
 *
 * Nothing is guessed. A share needs a positive base; a change needs an earlier
 * figure that is not zero and has the same sign, because a move from a loss to
 * a profit has no percentage. Where a figure cannot be had the cell is empty.
 */
export type StatementMeasure = "values" | "share" | "change";

/** A fraction, shown as a percentage to one place. */
const FRACTION: CellFormat = { formatterFn: "normalizedPercent", decimalPlaces: 1 };

/** The base of each statement, most specific first; the first one the rows carry is used. */
const BASES: Record<VocabularyStatement, readonly string[]> = {
  income: ["total_revenue", "revenue", "operating_revenue"],
  balance: ["total_assets"],
  cashflow: [],
};

/** A template line is `statement/<id>/<version>/line/<name>`; a quick-view line is the name itself. */
const lineName = (field: string) => (field.includes("/line/") ? field.slice(field.lastIndexOf("/line/") + "/line/".length) : field);

function kindOf(statement: StatementRows): VocabularyStatement | undefined {
  if (statement.statement === "cash") return "cashflow";
  if (statement.statement !== "template") return statement.statement;
  const id = /^statement\/(income|balance|cashflow)\//.exec(statement.sections[0]?.items[0]?.field ?? "")?.[1];
  return id as VocabularyStatement | undefined;
}

const itemsOf = (statement: StatementRows) => statement.sections.flatMap((section) => section.items);

/** The line every other is divided by in the share reading, when this statement has one. */
export function shareBase(statement: StatementRows): StatementItem | undefined {
  const kind = kindOf(statement);
  if (kind === undefined) return undefined;
  const items = itemsOf(statement);
  for (const name of BASES[kind]) {
    const found = items.find((item) => lineName(item.field) === name);
    if (found) return found;
  }
  return undefined;
}

/** The readings this statement can give, reported figures first. */
export function statementMeasures(statement: StatementRows): StatementMeasure[] {
  return [
    "values",
    ...(shareBase(statement) ? (["share"] as const) : []),
    ...(statement.priorYear?.some((index) => index !== undefined) ? (["change"] as const) : []),
  ];
}

const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/** The statement in another reading: same lines and periods, each cell recomputed. `values` is the statement itself. */
export function measureStatement(statement: StatementRows, measure: StatementMeasure): StatementRows {
  if (measure === "values") return statement;
  const kind = kindOf(statement);
  const base = measure === "share" ? shareBase(statement) : undefined;
  const prior = statement.priorYear ?? [];
  const money = (item: StatementItem) => !NOT_MONEY.has(lineName(item.field)) && (kind === undefined || UNITS[kind][lineName(item.field)] === undefined);

  const cell = (item: StatementItem, column: number): number | undefined => {
    const value = number(item.values[column]);
    if (value === undefined) return undefined;
    if (measure === "share") {
      const whole = number(base?.values[column]);
      return base === undefined || whole === undefined || whole <= 0 || !money(item) ? undefined : value / whole;
    }
    const earlier = prior[column] === undefined ? undefined : number(item.values[prior[column]!]);
    if (earlier === undefined || earlier === 0 || Math.sign(earlier) !== Math.sign(value === 0 ? earlier : value)) return undefined;
    return (value - earlier) / Math.abs(earlier);
  };

  const sections = statement.sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      const { formats: _formats, ...rest } = item;
      return { ...rest, format: FRACTION, values: item.values.map((_, column) => cell(item, column)) };
    }),
  }));
  return { ...statement, sections, rows: exportRows(sections, statement.headers) };
}
