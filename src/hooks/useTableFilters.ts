// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useMemo } from 'react';
import { getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef, type ColumnFiltersState } from '@tanstack/react-table';
import type { Row, TableColumn } from '../lib/tableColumns';
import type { FieldKind } from '../lib/pivotTable';
import { accessorFor, filterFnFor } from '../lib/tableFiltering';
import { filterDateContext, resolveDateFilters } from '../lib/dateFilters';
import type { ResolveContext } from '../lib/dateExpressions';
const DEFAULT_DATE_CONTEXT = filterDateContext();
export function useResolvedFilters(columnFilters: ColumnFiltersState, rows: unknown, ctx: ResolveContext | undefined): ColumnFiltersState {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rows is the refresh signal
  return useMemo(() => resolveDateFilters(columnFilters, ctx ?? DEFAULT_DATE_CONTEXT), [columnFilters, rows, ctx]);
}

export function useFilteredRows(
  rows: Row[],
  columns: TableColumn[],
  kinds: ReadonlyMap<string, FieldKind>,
  columnFilters: ColumnFiltersState,
): Row[] {
  const defs = useMemo<ColumnDef<Row>[]>(
    () =>
      columns.map((column) => ({
        id: column.field,
        accessorFn: accessorFor(column),
        filterFn: filterFnFor(kinds.get(column.field) ?? "none"),
        enableColumnFilter: kinds.get(column.field) !== "none",
      })),
    [columns, kinds],
  );
  const table = useReactTable({
    data: rows,
    columns: defs,
    state: { columnFilters },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const model = table.getFilteredRowModel().rows;
  return useMemo(() => model.map((r) => r.original), [model]);
}
