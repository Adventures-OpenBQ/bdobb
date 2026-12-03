// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { compileAnalyticalModel } from '../tableModel/calculate';
import { validateFiscalContext } from '../tableModel/fiscalContext';
import { evaluateSourceFormulas } from '../tableModel/formulaEvaluation';
import { filterKindFor } from '../tableFiltering';
import { validateTableModel } from '../tableModel/validation';
import type { DatasetColumn, DatasetRow, WidgetDataset } from '../widgetData/types';
import type { ResponseEnvelope, SubsetBatch, TableDefinition } from './types';

/**
 * The input rows in the order they were received, unfiltered and unsorted,
 * for the Excel pivot export's Data sheet. With a report model, each row also
 * carries what the engine derives per source row: source-formula values and
 * the member of every non-native category (a period key such as `2024-Q1`).
 * Those are the engine's own values, so the sheet cannot disagree with the table.
 */
// The type the table view infers for an untyped column, so a CSV's dates reach the sheet as dates.
function typed(columns: DatasetColumn[], rows: DatasetRow[]): DatasetColumn[] {
  const values = rows.map(r => r.values);
  return columns.map(c => {
    if (c.dtype) return c;
    const kind = filterKindFor({ field: c.id, header: c.label, renderFn: [], colorRules: [], hiddenByDefault: false }, values);
    return kind === 'none' ? c : { ...c, dtype: kind === 'date' ? 'dateString' as const : kind };
  });
}

export function sourceRows(input: WidgetDataset, definition: TableDefinition): { columns: DatasetColumn[]; rows: DatasetRow[] } {
  const model = validateTableModel(definition.analytical).model;
  if (!model) return { columns: typed(input.columns, input.rows), rows: input.rows };
  const fiscal = validateFiscalContext(input.provenance.metadata?.fiscalContext);
  const compiled = compileAnalyticalModel(model, { columns: input.columns, fiscal: fiscal.context });
  const evaluated = evaluateSourceFormulas(input.rows, compiled);
  const taken = new Set(evaluated.columns.map(c => c.id));
  const columns: DatasetColumn[] = typed(evaluated.columns, evaluated.rows);
  for (const c of model.categories) {
    if (taken.has(c.id) || (c.transform === 'native' && !c.legacyBucket)) continue;
    taken.add(c.id); columns.push({ id: c.id, label: c.name });
  }
  const ids = columns.map(c => c.id);
  // A failed formula or category leaves no own value on the row: the cell is blank.
  const rows = evaluated.rows.map(row => ({ id: row.id, values: Object.fromEntries(ids.map(id => [id, Object.hasOwn(row.values, id) ? row.values[id] ?? null : null])) }));
  return { columns, rows };
}

/** The same batch shape `presented` streams, so the client's subset transfer accepts it unchanged. */
export function* sourceBatches(input: WidgetDataset, definition: TableDefinition, envelope: ResponseEnvelope, transferId: string, batchSize = 500): Iterable<SubsetBatch> {
  const { columns, rows } = sourceRows(input, definition);
  for (let offset = 0, sequence = 0; offset < Math.max(1, rows.length); offset += batchSize, sequence++)
    yield structuredClone({ ...envelope, kind: 'subset' as const, transferId, sequence,
      ...(sequence === 0 ? { columns, provenance: input.provenance, freshness: input.freshness } : {}),
      rows: rows.slice(offset, offset + batchSize), final: offset + batchSize >= rows.length });
}
