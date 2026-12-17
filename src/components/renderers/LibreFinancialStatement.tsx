// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { Fragment, useMemo, useState } from 'react';
import { financialPresentation, financialCell, type Reading } from '../../lib/libreFinancialStatement';
import type { Statement } from '../../lib/statementTaxonomy';
import type { Row } from '../../lib/tableRowValues';
import type { ParamOption } from '../../lib/types';
import './LibreFinancialStatement.css';

export function LibreFinancialStatement({ kind, rows, period, provider, options, onPeriod, chosen, choose }: {
  chosen: Reading; choose: (reading: Reading) => void;
  kind: Statement; rows: Row[]; period: string; provider: string; options?: ParamOption[]; onPeriod?: (period: string) => void;
}) {
  const [all, setAll] = useState(false);
  const model = useMemo(() => financialPresentation(kind, rows, period, provider, all), [kind, rows, period, provider, all]);
  const common = kind !== 'cash' && model.periods.some(p => p.base !== undefined && p.base > 0);
  const yoy = model.periods.some(p => p.prior);
  const reading = (chosen === 'common' && !common || chosen === 'yoy' && !yoy) ? 'values' : chosen;
  const periods = reading === 'yoy' ? model.periods.filter(p => p.prior) : model.periods;
  const base = kind === 'income' ? '% of revenue' : '% of total assets';
  const money = (model.currency || 'Reporting currency') + ' ' + model.money.label;
  const title = { income: 'Income statement', balance: 'Balance sheet', cash: 'Cash flow' }[kind];
  const unit = reading === 'values' ? money : reading === 'common' ? base : 'YoY %';
  return <div className="table-scroll libre-financial">
    <div className="statement-tools">
      {options?.length ? <span role="group" aria-label="Statement period" className="statement-readings">
        {options.map(option => <button key={option.value} type="button" disabled={!onPeriod} aria-pressed={option.value === period}
          onClick={() => onPeriod?.(option.value)}>{option.value.startsWith('quarter') ? 'Quarterly' : option.label}</button>)}
      </span> : null}
      <span role="group" aria-label="Statement reading" className="statement-readings">
        <button type="button" aria-pressed={reading === 'values'} onClick={() => choose('values')}>Values</button>
        {kind !== 'cash' && <button type="button" aria-pressed={reading === 'common'} disabled={!common} onClick={() => choose('common')}>{base}</button>}
        <button type="button" aria-pressed={reading === 'yoy'} disabled={!yoy} onClick={() => choose('yoy')}>YoY %</button>
      </span>
      {rows.length > model.limit && <button type="button" onClick={() => setAll(!all)}>{all ? 'Latest ' + model.limit : 'All ' + rows.length + ' periods'}</button>}
      <span>{model.standard ? String(model.standard) + ' · ' : ''}{money} · as of {model.latest}</span>
    </div>
    <table className="widget-table plain statement">
      <caption>{title}, {period.startsWith('quarter') ? 'quarterly' : period === 'ttm' ? 'trailing twelve months' : 'annual'}, newest first · {unit}
        {reading === 'values' && (model.groups.some(group => group.lines.some(line => line.unit === 'per_share')) ? ' · per-share figures in ' + (model.currency || 'reporting currency') : '')}
        {reading === 'values' && ' · negatives in (brackets)'}</caption>
      <thead><tr><th scope="col">{unit}</th>{periods.map((p, i) => <th key={i} scope="col" title={p.date}>{p.name}</th>)}</tr></thead>
      <tbody>{model.groups.map(group => <Fragment key={group.name}>
        {(kind !== 'income' || group.name !== 'Income') && <tr className="statement-section"><th scope="rowgroup" colSpan={periods.length + 1}>{group.name}</th></tr>}
        {group.lines.map(line => <tr key={line.field} className={line.emphasis ? 'financial-total' : undefined}>
          <th scope="row">{line.label}{line.unit === 'shares' && model.shares.label === 'mn' ? ' (mn)' : ''}</th>
          {periods.map((column, i) => <td key={i}>{financialCell(model, column, line, reading)}</td>)}
        </tr>)}
      </Fragment>)}</tbody>
    </table>
  </div>;
}
