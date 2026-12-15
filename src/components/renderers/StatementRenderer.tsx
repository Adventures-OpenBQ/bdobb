// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { GroupToggle, PivotCell, PivotRow } from "./PivotRows";
import { legacyStatementStyle } from "../../lib/pivotPresentation/card";
import { sectionKey, visible, type NodeMeta, type Style } from "../../lib/pivotPresentation/policy";
import { Fragment, useMemo, useState } from "react";
import { repeatedLines } from "../../lib/statementModel/duplicates";
import { formatCell } from "../../lib/format";
import { ITEM_COLUMN, type StatementRows } from "../../lib/statementRows";
import { measureStatement, shareBase, statementMeasures, type StatementMeasure } from "../../lib/statementAnalysis";
import { useSettingsStore } from "../../stores/settingsStore";

/**
 * The pivot grid: a statement's line items down the side under collapsible
 * section rows, one column per fiscal period. Presentational over a Pivot;
 * the folds live on the card (StatementCardState) and arrive as `collapsed`.
 *
 * Drawn on the plain table's markup so it inherits that CSS: no sort,
 * filter, pins or resize -- the columns are the data's own periods, not
 * columns the toolkit knows. A collapsed section's rows are not rendered at
 * all rather than hidden: a statement is a few dozen lines, no virtualiser.
 *
 * Above the grid: the reading (reported figures, each line's share of the
 * statement's base, or its change on the year before -- statementAnalysis.ts)
 * and a filter on line names. Both are this view's own and are not saved: the
 * card's export and its Statement template stay the reported figures.
 */
export function StatementRenderer({
  statement,
  collapsed,
  onToggle,
  presentation,
  renderDrawer,
  drawerOpen,
}: {
  renderDrawer?: (keys: string[]) => React.ReactNode;
  drawerOpen?: boolean;
  presentation?: Style;
  statement: StatementRows;
  collapsed: ReadonlySet<string>;
  onToggle: (section: string) => void;
}) {
  const maxDecimalPlaces = useSettingsStore((s) => s.settings.maxDecimalPlaces);
  const defaultCurrency = useSettingsStore((s) => s.settings.defaultCurrency);
  const config = presentation ?? legacyStatementStyle;
  const span = statement.headers.length + 1;
  // Lines whose figures repeat an earlier line's (statementModel/duplicates.ts). Shown until the user hides them:
  // agreeing figures are evidence that two names mean one thing, not proof.
  const repeats = useMemo(() => repeatedLines(statement.sections), [statement.sections]);
  const [hideRepeats, setHideRepeats] = useState(false);
  const measures = useMemo(() => statementMeasures(statement), [statement]);
  const [chosen, setMeasure] = useState<StatementMeasure>("values");
  // A statement that cannot give the chosen reading (another card's rows arrived) shows its reported figures.
  const measure = measures.includes(chosen) ? chosen : "values";
  const shown = useMemo(() => measureStatement(statement, measure), [statement, measure]);
  const base = useMemo(() => shareBase(statement), [statement]);
  const reading: Record<StatementMeasure, string> = { values: "Reported", share: `% of ${base?.label ?? "base"}`, change: "Change on year" };
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const total = statement.sections.reduce((n, section) => n + section.items.length, 0);
  const matching = wanted === "" ? total : statement.sections.reduce((n, section) => n + section.items.filter((item) => item.label.toLowerCase().includes(wanted)).length, 0);
  const filtered = shown.sections.flatMap(section => {
    const items = section.items.filter(item => !(hideRepeats && repeats.has(item.field)) && (!wanted || item.label.toLowerCase().includes(wanted)));
    return wanted && !items.length ? [] : [{section, items}];
  });
  return <>
    {renderDrawer?.(filtered.map(({section}) => sectionKey(section)))}
    <div className="table-scroll" hidden={drawerOpen}>
      <div className="statement-tools">
        {measures.length > 1 ? (
          <span role="group" aria-label="Reading" className="statement-readings">
            {measures.map((m) => (
              <button key={m} type="button" aria-pressed={measure === m} onClick={() => setMeasure(m)}>
                {reading[m]}
              </button>
            ))}
          </span>
        ) : null}
        <input type="search" aria-label="Filter lines" placeholder="Filter lines" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {wanted !== "" ? <span role="status">{matching} of {total} lines</span> : null}
      </div>
      <table className="widget-table plain statement">
        <thead>
          <tr>
            <th scope="col">{ITEM_COLUMN}</th>
            {/* Verbatim: these are the data's own periods, composed by statementRows. */}
            {statement.headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.map(({section, items}) => {
            const key = sectionKey(section);
            const open = !config.collapsible || !collapsed.has(key);
            return (
              <Fragment key={key}>
                <PivotRow meta={{ key, parents: [], role: "group" }} styleConfig={presentation} className="statement-section">
                  <PivotCell roleKind="group" colSpan={span}>
                    <GroupToggle section="statement" open={open} disabled={!config.collapsible}
                      label={open ? section.name : `${section.name} (${items.length})`} onToggle={() => onToggle(key)} />
                  </PivotCell>
                </PivotRow>
                {items.map(item => {
                  const meta: NodeMeta = { key: item.field, parents: [key], role: item.emphasis ?? "detail" };
                  if (!visible(meta, collapsed, config)) return null;
                  return (
                    <PivotRow key={item.field} meta={meta} styleConfig={presentation}>
                      <PivotCell roleKind={meta.role} className="statement-label">
                        {item.emphasis && config.bold ? <strong>{item.label}</strong> : item.label}
                      </PivotCell>
                      {item.values.map((value, i) => (
                        <PivotCell roleKind={meta.role} key={statement.headers[i]} title={item.errors?.[i]?.message}>
                          {item.errors?.[i] ? '#ERROR' : formatCell(value, item.field, maxDecimalPlaces, undefined, item.formats?.[i] ?? item.format, defaultCurrency)}
                        </PivotCell>
                      ))}
                    </PivotRow>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
        {repeats.size > 0 ? (
          <tfoot>
            <tr>
              <td colSpan={span}>
                <button type="button" aria-pressed={hideRepeats} onClick={() => setHideRepeats((hidden) => !hidden)}>
                  {hideRepeats ? `Show ${repeats.size} repeated ${repeats.size === 1 ? "line" : "lines"}` : `Hide ${repeats.size} repeated ${repeats.size === 1 ? "line" : "lines"}`}
                </button>
              </td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  </>;
}
