// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { GroupToggle, PivotCell, PivotRow } from "./PivotRows";
import { legacyStatementStyle } from "../../lib/pivotPresentation/card";
import { sectionKey, visible, type NodeMeta, type Style } from "../../lib/pivotPresentation/policy";
import { Fragment } from "react";
import { formatCell } from "../../lib/format";
import { ITEM_COLUMN, type StatementRows } from "../../lib/statementRows";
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
  const filtered = statement.sections.map(section => ({ section, items: section.items }));
  return <>
    {renderDrawer?.(filtered.map(({section}) => sectionKey(section)))}
    <div className="table-scroll" hidden={drawerOpen}>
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
      </table>
    </div>
  </>;
}
