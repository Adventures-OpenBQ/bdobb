// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { IDENTITY_FIELDS, TAXONOMY, type Statement } from './statementTaxonomy';
import { EMPHASIS, UNITS } from './statementModel/vocabulary';
import type { Row } from './tableRowValues';

export function financialStatementKind(endpoint: string, statement: string): Statement | undefined {
  const kind = endpoint === '/x/financials' ? statement : /^\/(?:api\/v1\/)?equity\/fundamental\/(income|balance|cash)$/.exec(endpoint)?.[1];
  if (kind === 'income' || kind === 'balance' || kind === 'cash') return kind;
}

export function supportedStatementRows(rows?: Row[]): rows is Row[] {
  return Boolean(rows?.length && rows.every(row => typeof row.period_ending === 'string' && Number.isFinite(Date.parse(row.period_ending)) && !Object.hasOwn(row, 'line_item'))
    && new Set(rows.map(row => row.symbol)).size === 1 && new Set(rows.map(row => row.reported_currency ?? row.currency)).size === 1);
}

const extraMetadata = new Set(['calendar_year', 'period_beginning', 'is_ltm']);
const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const leading = (row: Row) => /^(LTM|MRQ)$/i.test(String(row.fiscal_period));
const dateOf = (row: Row) => String(row.period_ending).slice(0, 10);
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const labels: Record<string, string> = {
  net_inventory: 'Inventories', total_cost_of_revenue: 'Cost of revenue', total_gross_profit: 'Gross profit',
  rd_expense: 'Research and development', sga_expense: 'Selling, general and administrative expenses',
};
function label(field: string) {
  const words = field.replaceAll('_', ' ').replace(/\b(eps|ebit|ebitda|ppe)\b/g, word => word.toUpperCase());
  return labels[field] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

function periodLabel(row: Row, period: string, provider: string) {
  const date = dateOf(row);
  const month = monthYear.format(new Date(date));
  if (leading(row)) return String(row.fiscal_period).toUpperCase() + ' (' + month + ')';
  if (period === 'ttm') return 'TTM ' + month;
  if (period.startsWith('quarter')) return provider !== 'sec' && /^Q[1-4]$/.test(String(row.fiscal_period))
    && row.fiscal_year ? row.fiscal_period + ' ' + row.fiscal_year : month;
  return 'FY' + (provider === 'sec' ? date.slice(0, 4) : row.fiscal_year ?? date.slice(0, 4));
}

function baseFor(kind: Statement, row: Row) {
  if (kind === 'cash') return;
  if (kind === 'balance') return numeric(row.total_assets) ? row.total_assets : undefined;
  const revenue = [row.total_revenue, row.revenue, row.revenues, row.total_revenues, row.operating_revenue, row.net_revenue].find(numeric);
  if (revenue !== undefined) return revenue;
  const other = row.total_noninterest_income ?? row.non_interest_income;
  if (numeric(row.net_interest_income) && numeric(other)) return row.net_interest_income + other;
}

function unitFor(maximum: number, shares = false) {
  if (maximum >= 1e6) return { divisor: 1e6, digits: maximum >= 1e9 ? 0 : 1, label: 'mn' };
  if (!shares && maximum >= 1e4) return { divisor: 1e3, digits: 1, label: 'thousands' };
  return { divisor: 1, digits: 0, label: 'units' };
}

function sectionName(kind: Statement, provider: string, name: string, field: string) {
  if (kind === 'income' && provider === 'sec') {
    if (name === 'Per share') return name;
    if (field.includes('comprehensive_income')) return 'Comprehensive income';
    if (field.includes('interest') && !field.includes('noninterest')) return 'Interest income and expense';
    if (/^(other_income|total_other_income|income_tax|income_before|net_income|total_pretax|equity_method)/.test(field)
        || name === 'Profit' && !/(gross_profit|operating_income)/.test(field)) return 'Pre-tax and net income';
    return 'Income';
  }
  if (kind === 'income' && /(?:cost_of_revenue|gross_profit)/.test(field)) return 'Income';
  if (kind === 'cash') {
    if (['Operating', 'Investing', 'Financing'].includes(name)) return name + ' activities';
    if (/^(cash_(interest|income_taxes)|income_taxes_paid|interest_paid)|supplemental/.test(field)) return 'Supplemental';
    if (name === 'Cash position') return 'Change in cash';
  }
  return name;
}

export function financialPresentation(kind: Statement, data: Row[], period: string, requestedProvider: string, all: boolean) {
  const provider = String(data[0]?.source_provider ?? requestedProvider).toLowerCase();
  const vocabulary = kind === 'cash' ? 'cashflow' : kind;
  const sorted = [...data].sort((a, b) => Number(leading(b)) - Number(leading(a)) || dateOf(b).localeCompare(dateOf(a)));
  const limit = period.startsWith('quarter') ? 12 : 10;
  const displayed = all ? sorted : sorted.slice(0, limit);
  const used = new Set<string>();
  const periods = displayed.map(row => {
    const date = dateOf(row);
    const header = periodLabel(row, period, provider);
    const name = used.has(header) ? header + ' (' + date + ')' : header;
    used.add(header);
    const now = Date.parse(date);
    const prior = sorted.find(previous => {
      const days = (now - Date.parse(dateOf(previous))) / 86400000;
      return days >= 335 && days <= 395 && (!leading(previous) || row.fiscal_period === previous.fiscal_period);
    });
    return { row, date, name, prior, base: baseFor(kind, row) };
  });
  const fields = [...new Set(displayed.flatMap(Object.keys))].filter(field => !IDENTITY_FIELDS.has(field) && !extraMetadata.has(field) &&
    !field.startsWith('_') && displayed.some(row => numeric(row[field])));
  const headings = kind === 'income' && provider === 'sec'
    ? ['Income', 'Interest income and expense', 'Pre-tax and net income', 'Per share', 'Comprehensive income']
    : Object.keys(TAXONOMY[kind]).map(name => sectionName(kind, provider, name, ''));
  const sections = new Map(headings.map(name => [name, [] as string[]]));
  const sectionFor = new Map<string, string>();
  for (const [name, entries] of Object.entries(TAXONOMY[kind])) {
    for (const field of entries) sectionFor.set(field, sectionName(kind, provider, name, field));
  }
  for (const field of fields) {
    // A continuing-operations total can be a separate fact when an operation
    // was discontinued. Combine it only when all displayed observations agree.
    if (kind === 'cash' && provider === 'sec' && field.includes('continuing')) {
      const total = field.replace('_continuing_', '_').replace(/_continuing$/, '');
      if (fields.includes(total) && displayed.every(row => row[field] === row[total])) continue;
    }
    const section = sectionFor.get(field) ?? 'Other items';
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section)!.push(field);
  }
  const groups = [...sections].filter(([, members]) => members.length).map(([name, members]) => ({ name, lines: members.map(field => {
    const unit = Object.hasOwn(UNITS[vocabulary], field) ? UNITS[vocabulary][field] : /tax_rate/.test(field) ? 'rate' : 'money';
    return { field, label: label(field), unit, emphasis: EMPHASIS[vocabulary][field] };
  }) }));
  let maxMoney = 0, maxShares = 0;
  for (const group of groups) for (const line of group.lines) for (const row of displayed) {
    const value = row[line.field];
    if (!numeric(value)) continue;
    if (line.unit === 'money') maxMoney = Math.max(maxMoney, Math.abs(value));
    if (line.unit === 'shares') maxShares = Math.max(maxShares, Math.abs(value));
  }
  return { groups, periods, limit, provider, money: unitFor(maxMoney), shares: unitFor(maxShares, true),
    currency: String(data[0]?.reported_currency ?? data[0]?.currency ?? ''), standard: data.find(row => row.accounting_standard)?.accounting_standard,
    latest: sorted.reduce((latest, row) => dateOf(row) > latest ? dateOf(row) : latest, '') };
}

export type Reading = 'values' | 'common' | 'yoy';
type Presentation = ReturnType<typeof financialPresentation>;
const formats = [0, 1, 2, 3, 4].map(digits => new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
export function financialCell(presentation: Presentation, column: Presentation['periods'][number], line: Presentation['groups'][number]['lines'][number], reading: Reading) {
  const value = column.row[line.field];
  if (!numeric(value)) return '–';
  if (reading === 'common') {
    if (line.unit !== 'money' || column.base === undefined || column.base <= 0) return '–';
    return formats[1].format(100 * value / column.base) + '%';
  }
  if (reading === 'yoy') {
    const earlier = column.prior?.[line.field];
    if (line.unit === 'rate' || !numeric(earlier)) return '–';
    return earlier <= 0 || value < 0 ? 'n/m' : formats[1].format(100 * (value / earlier - 1)) + '%';
  }
  if (line.unit === 'rate') return presentation.provider === 'yfinance' ? formats[1].format(100 * value) + '%' : formats[4].format(value);
  const unit = line.unit === 'per_share' ? { divisor: 1, digits: 2 } : line.unit === 'shares' ? presentation.shares : presentation.money;
  const amount = formats[unit.digits].format(Math.abs(value) / unit.divisor);
  return value < 0 ? '(' + amount + ')' : amount;
}
