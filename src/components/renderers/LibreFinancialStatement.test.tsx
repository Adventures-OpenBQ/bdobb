// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { LibreFinancialStatement as FinancialStatementView } from './LibreFinancialStatement';
import { financialStatementKind, type Reading } from '../../lib/libreFinancialStatement';
import apple from '../../lib/statementModel/fixtures/libre/aapl-sec-income-annual.json';

function LibreFinancialStatement(props: Omit<ComponentProps<typeof FinancialStatementView>, 'chosen' | 'choose'>) {
  const [chosen, choose] = useState<Reading>('values');
  return <FinancialStatementView {...props} chosen={chosen} choose={choose} />;
}

const options = [{ value: 'annual', label: 'Annual' }, { value: 'quarter', label: 'Quarterly' }];
it('presents reported Apple figures by period with common units, per-share figures and readings', () => {
  const period = vi.fn();
  render(<LibreFinancialStatement kind="income" rows={apple.rows} period="annual" provider="sec" options={options} onPeriod={period}/>);
  expect(screen.getAllByRole('columnheader').slice(0, 3).map(el => el.textContent)).toEqual(['USD mn', 'FY2026', 'FY2025']);
  const line = (name: RegExp) => within(screen.getByRole('row', { name }));
  expect(line(/^Operating revenue /).getAllByRole('cell')[0]).toHaveTextContent('478,834');
  expect(line(/^Basic EPS /).getAllByRole('cell')[0]).toHaveTextContent('9.01');
  fireEvent.click(screen.getByRole('button', { name: '% of revenue' }));
  expect(line(/^Operating revenue /).getAllByRole('cell')[0]).toHaveTextContent('100.0%');
  expect(line(/^Basic EPS /).getAllByRole('cell')[0]).toHaveTextContent('–');
  fireEvent.click(screen.getByRole('button', { name: 'YoY %' }));
  expect(line(/^Operating revenue /).getAllByRole('cell')[0]).toHaveTextContent('15.1%');
  fireEvent.click(screen.getByRole('button', { name: 'Quarterly' }));
  expect(period).toHaveBeenCalledWith('quarter');
});
it('resolves statement endpoints and leaves neighboring routes alone', () => {
  expect(financialStatementKind('/x/financials', 'balance')).toBe('balance');
  expect(financialStatementKind('/api/v1/equity/fundamental/cash', '')).toBe('cash');
  expect(financialStatementKind('/api/v1/equity/fundamental/income_growth', '')).toBeUndefined();
});

it('labels SEC quarters from filing ends and compares the matching quarter from the full history', () => {
  const rows = [
    { period_ending: '2026-06-30', fiscal_year: 2026, net_income: 1e9 },
    { period_ending: '2026-03-31', fiscal_year: 2026, net_income: 2e9 },
    { period_ending: '2025-06-30', fiscal_year: 2026, net_income: 0.8e9 },
  ];
  render(<LibreFinancialStatement kind="cash" rows={rows} period="quarter" provider="sec" />);
  expect(screen.getByRole('columnheader', { name: 'Jun 2025' })).toBeInTheDocument();
  expect(screen.getByRole('rowheader', { name: 'Operating activities' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '% of revenue' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'YoY %' }));
  expect(within(screen.getByRole('row', { name: /^Net income / })).getAllByRole('cell').map(el => el.textContent)).toEqual(['25.0%']);
  expect(screen.getAllByRole('columnheader').map(el => el.textContent)).toEqual(['YoY %', 'Jun 2026']);
});

it('groups SEC income and cash lines and keeps distinct continuing-operations figures', () => {
  const { rerender } = render(<LibreFinancialStatement kind="income" rows={apple.rows} period="annual" provider="sec"/>);
  expect(screen.getAllByRole('rowheader', { name: 'Comprehensive income' }).some(node => node.getAttribute('scope') === 'rowgroup')).toBe(true);
  expect(screen.getByRole('rowheader', { name: 'Pre-tax and net income' })).toBeInTheDocument();
  const row = { period_ending: '2025-03-31', net_income: 100, net_income_continuing: 100, cash_interest_paid: 21 };
  rerender(<LibreFinancialStatement kind="cash" rows={[row]} period="annual" provider="sec"/>);
  expect(screen.queryByRole('row', { name: /^Net income continuing / })).toBeNull();
  expect(screen.getByRole('rowheader', { name: 'Supplemental' })).toBeInTheDocument();
  rerender(<LibreFinancialStatement kind="cash" rows={[{ ...row, net_income_continuing: 95 }]} period="annual" provider="sec"/>);
  expect(screen.getByRole('row', { name: /^Net income continuing / })).toBeInTheDocument();
});
