// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { BUILTIN_BACKEND_ID, LINKED_TABLE_ID } from '../builtins';
import type { DashboardCard } from '../types';
import type { DatasetColumn, WidgetDataset } from '../widgetData/types';
import type { SqlDefinition } from './model';

export const valuationSql = `WITH latest AS (
    SELECT symbol, trade_date, close
    FROM prices.filtered
    WHERE trade_date IS NOT NULL
    QUALIFY row_number() OVER (
        PARTITION BY symbol ORDER BY trade_date DESC
    ) = 1
)
SELECT h.lot_id, h.symbol, c.sector, h.quantity,
       p.trade_date, p.close, h.quantity * p.close AS market_value
FROM holdings.selected AS h
LEFT JOIN latest AS p ON p.symbol = h.symbol
LEFT JOIN companies AS c ON c.symbol = h.symbol
ORDER BY h.lot_id`;

export const valuationDefinition: SqlDefinition = {
  version: 1,
  sources: [
    { alias: 'holdings', sourceWidgetId: 'lots' },
    { alias: 'prices', sourceWidgetId: 'quotes' },
    { alias: 'companies', sourceWidgetId: 'profiles' },
  ],
  sql: valuationSql,
};
export const sqlCard: DashboardCard = {
  id: 'valuation', widgetId: LINKED_TABLE_ID, backendId: BUILTIN_BACKEND_ID,
  layout: { x: 0, y: 0, w: 24, h: 14 }, params: {}, linkedSql: valuationDefinition,
};

function complete(sourceWidgetId: string, schema: Record<string, DatasetColumn['dtype']>, rows: WidgetDataset['rows']): WidgetDataset {
  return {
    columns: Object.entries(schema).map(([id, dtype]) => ({ id, label: id, dtype })),
    rows, resultRevision: 1, outputRevision: 1,
    provenance: { sourceWidgetId, sourceKind: 'local', lineage: [{ widgetId: sourceWidgetId, resultRevision: 1, outputRevision: 1 }] },
    completeness: { kind: 'complete', acquiredRowCount: rows.length, totalRowCount: rows.length, totalRowCountKind: 'exact', warnings: [] },
    freshness: { availability: 'available', stale: false },
  };
}

export const allMatching = { kind: 'allMatching' as const, excludedIds: [] as string[] };
export const holdings = complete('lots', { lot_id: 'text', symbol: 'text', quantity: 'number', sector: 'text' }, [
  { id: 'A1', values: { lot_id: 'A1', symbol: 'A', quantity: 2, sector: 'Tech' } },
  { id: 'A2', values: { lot_id: 'A2', symbol: 'A', quantity: 3, sector: 'Tech' } },
  { id: 'B1', values: { lot_id: 'B1', symbol: 'B', quantity: 4, sector: 'Energy' } },
]);
export const prices = complete('quotes', { symbol: 'text', trade_date: 'dateString', close: 'number' }, [
  { id: 'PA1', values: { symbol: 'A', trade_date: '2026-12-14', close: 8 } },
  { id: 'PA2', values: { symbol: 'A', trade_date: '2026-12-15', close: 10 } },
  { id: 'PB1', values: { symbol: 'B', trade_date: '2026-12-15', close: 7 } },
]);
export const companies = complete('profiles', { symbol: 'text', sector: 'text' }, [
  { id: 'CA', values: { symbol: 'A', sector: 'Tech' } },
  { id: 'CB', values: { symbol: 'B', sector: 'Energy' } },
]);
