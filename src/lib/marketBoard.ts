// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { fillMissingTableFields, identifyRows } from "./widgetData/identity";
import { asRecord } from "./isRecord";
import type { Row, TableColumn } from "./tableColumns";

// Worker result blocks omit hidden fields such as _fmt. Bind formatting to the
// exact acquired row identity so it survives sorting, filtering and refresh.
export function boardSources(rows: readonly Row[]) {
  const copies = rows.map(row => ({ ...row }));
  fillMissingTableFields(copies);
  return new Map(identifyRows(copies).map(row => [row.id, row.values]));
}

function rowFormat(row: Row, field: string) {
  return asRecord(asRecord(row._fmt)?.[field]);
}

export function boardHeatScales(rows: readonly Row[], columns: readonly TableColumn[]) {
  const maxima = new Map<string, number>();
  for (const { field, renderFn } of columns) {
    if (!renderFn.includes("heat")) continue;
    const magnitudes = rows.flatMap(row => {
      const value = row[field];
      return typeof value === "number" && Number.isFinite(value) && !rowFormat(row, field) ? [Math.abs(value)] : [];
    }).sort((a, b) => a - b);
    maxima.set(field, magnitudes[Math.floor(magnitudes.length * 0.9)] || magnitudes.at(-1) || 0);
  }
  return maxima;
}

export function boardNumber(row: Row, column: TableColumn, value: number, heatMax = 0) {
  const field = column.field;
  const format = rowFormat(row, field);
  const formatter = format?.formatterFn ?? column.format?.formatterFn;
  const percent = formatter === "normalizedPercent" || formatter === "percent";
  const scaled = formatter === "normalizedPercent" ? value * 100 : value;
  const digits = format?.decimalPlaces ?? column.format?.decimalPlaces;
  const fixed = formatter === "int" ? 0 : typeof digits === "number" && Number.isInteger(digits) && digits >= 0 && digits <= 20
    ? digits : percent ? 2 : undefined;
  const abs = Math.abs(value);
  const text = scaled.toLocaleString("en-US", {
    minimumFractionDigits: fixed ?? (Number.isInteger(value) ? 0 : 2),
    maximumFractionDigits: fixed ?? (abs >= 100 ? 2 : abs >= .01 ? 4 : 6),
  });
  const heat = column.renderFn.includes("heat");
  const sign = value > 0 && (heat || column.signed) ? "+" : "";
  const suffix = typeof format?.suffix === "string" ? format.suffix : "";
  const max = typeof format?.heatScale === "number" && format.heatScale > 0 ? format.heatScale : heatMax || abs || 1;
  const opacity = (0.1 + 0.55 * Math.min(1, abs / max)).toFixed(2);
  const background = heat && value !== 0 ? `rgba(${value > 0 ? "12, 163, 12" : "208, 59, 59"}, ${opacity})` : undefined;
  return { text: sign + text + (percent ? "%" : "") + suffix, background };
}
