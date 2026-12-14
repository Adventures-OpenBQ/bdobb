// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isRecord } from './isRecord';
import type { CellFormat } from './format';
import type { Row } from './tableColumns';
import type { ColumnFormatterFn } from './types';

const formatters = new Set<ColumnFormatterFn>(['int', 'none', 'percent', 'normalized', 'normalizedPercent', 'dateToYear', 'currency']);

/** Explicitly declared metadata only. Never infer styles from names or execute callbacks. */
export function rowFormats(rows: readonly Row[], field: string): Record<string, CellFormat>[] {
  return rows.map(row => {
    const result: Record<string, CellFormat> = Object.create(null);
    const raw = Object.hasOwn(row, field) ? row[field] : undefined;
    if (!isRecord(raw)) return result;
    for (const [id, value] of Object.entries(raw).slice(0, 10000)) {
      if (id === field || id.length > 4096 || !Object.hasOwn(row, id) || !isRecord(value)) continue;
      const format: CellFormat = {};
      if (Object.hasOwn(value, 'formatterFn') && typeof value.formatterFn === 'string' && formatters.has(value.formatterFn as ColumnFormatterFn))
        format.formatterFn = value.formatterFn as ColumnFormatterFn;
      if (Object.hasOwn(value, 'decimalPlaces') && typeof value.decimalPlaces === 'number' && Number.isInteger(value.decimalPlaces) && value.decimalPlaces >= 0 && value.decimalPlaces <= 20)
        format.decimalPlaces = value.decimalPlaces;
      if (Object.hasOwn(value, 'currency') && typeof value.currency === 'string' && /^[A-Za-z]{3}$/.test(value.currency))
        format.currency = value.currency;
      if (Object.keys(format).length) Object.defineProperty(result, id, { value: format, enumerable: true });
    }
    return result;
  });
}
