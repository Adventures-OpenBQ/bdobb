// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { chartPresentationProvenance, projectChartSources } from '../widgetData/chartRecipes/chartSourceContracts';
import { financialProjectionProvenance } from '../widgetData/chartRecipes/financialEvidence';
import { priceOmissionEvidence } from '../widgetData/chartRecipes/priceEvidence';
import { lineRoles } from '../pivotPresentation/window';
import {resortAnalytical} from './analyticalSortReuse';
import type {RuntimeParams} from './runtimeParams';
import type {TableDefinition,SelectionSpec} from './types';
import { filterKindFor } from '../tableFiltering';
import { inspectionPage, inspectionCounts } from './inspection';
import { selectionSummary } from './selection';
import { eligiblePresentedRows } from '../widgetData/tableOutput';
import type { CalculatedView, Revision, RowRequest, RowBlock, FacetResult, TotalResult, ChartResult, SubsetBatch, ViewReady, LogicalGroup, ResponseEnvelope, SelectionAction, SelectionResult, InspectionRequest, InspectionResult } from './types';
import { membership, type Membership } from '../linkedSql/snapshot';
import type { DatasetRow, WidgetDataset } from '../widgetData/types';
import { ExecutionProtocolError } from './validation';
export interface ResultStore {
  membership?(requestId: string, revision: Revision, input: WidgetDataset): Membership;
  trySort?(definition:TableDefinition,selection:SelectionSpec,revision:Revision,runtimeParams:RuntimeParams|undefined,maximum:number):ResultStore|undefined;
  sortReservation?():number;
  ready(requestId: string, revision: Revision): ViewReady;
  selection(requestId: string, revision: Revision, action: SelectionAction, visibleIds: string[]): SelectionResult;
  rows(requestId: string, revision: Revision, request: RowRequest, headingsOnly?: boolean): RowBlock;
  facets(requestId: string, revision: Revision, categoryId: string): FacetResult;
  inspect(requestId: string, revision: Revision, request: InspectionRequest): InspectionResult;
  totals(requestId: string, revision: Revision): TotalResult;
  chartData(requestId: string, revision: Revision, fields: string[]): ChartResult;
  presented(requestId: string, revision: Revision, transferId: string, batchSize?: number, ignoreSelection?: boolean): Iterable<SubsetBatch>;
}
/** Snapshot a caller-owned view; later caller mutations cannot affect reads. */
export function createResultStore(view: CalculatedView, revision: Revision): ResultStore {
  return createWorkerOwnedResultStore(structuredClone(view), revision);
}
/** Take exclusive ownership of a fresh private view; callers must not retain it. */
export function createWorkerOwnedResultStore(view: CalculatedView, revision: Revision): ResultStore {
  // Source-read evidence is only needed during calculation. Detach both roots
  // without clearing a map potentially retained by guarded experimental callers.
  const pool = view.analytical?.pool;
  if (pool?.sourceDependencies.size) {
    const sourceDependencies: typeof pool.sourceDependencies = new Map();
    pool.sourceDependencies = sourceDependencies;
    pool.universe = { ...pool.universe, sourceDependencies };
  }
  return createOwnedResultStore(view, structuredClone(revision));
}
/** Private candidate ownership only; ordinary callers retain the clone boundary. */
export function createOwnedResultStore(view:CalculatedView,revision:Revision):ResultStore {
  const ownWarnings = view.analytical?.warnings ?? [];
  const modelWarnings = [...(view.modelWarnings ?? []), ...ownWarnings.map(w => ({
    code: w.code, message: w.message.slice(0, 1000), ...(w.categoryId ? { categoryId: w.categoryId } : {}),
    periodCount: w.periods?.length ?? 0, origin: revision,
  }))].slice(0, 100);
  const modelWarningCount = (view.modelWarningCount ?? view.modelWarnings?.length ?? 0) + ownWarnings.length;
  const context = (requestId: string, requested: Revision): ResponseEnvelope => {
    if (!requestId)
      throw new ExecutionProtocolError('INVALID_REQUEST', 'Missing request ID');
    if (['widgetId', 'input', 'model', 'output'].some(k => requested[k as keyof Revision] !== revision[k as keyof Revision]))
      throw new ExecutionProtocolError('REVISION_MISMATCH', 'Requested revision does not match stored revision');
    return { requestId, revision, completeness: view.completeness, diagnostics: view.diagnostics, ...(modelWarningCount ? { modelWarnings, modelWarningCount } : {}) };
  };
  const pivot = view.definition.table.pivot;
  const aggregations = pivot?.measures === undefined ? pivot?.aggregationFns ?? {}
    : Object.fromEntries(pivot.measures.flatMap(measure => measure.aggregation === undefined ? [] : [[measure.id, measure.aggregation]]));
  // Index each visited sibling list once per immutable result. Keep lookup scoped to its parent.
  const groupIndexes = new WeakMap<LogicalGroup[], Map<string, LogicalGroup>>();
  const projection = (rows: DatasetRow[], fields: string[]) => rows.map(r => ({ ...r, ...(r.cellFormats ? {cellFormats:Object.fromEntries(Object.entries(r.cellFormats).filter(([id])=>fields.includes(id)&&Object.hasOwn(r.values,id)))} : {}), ...(r.cellErrors ? {cellErrors:Object.fromEntries(Object.entries(r.cellErrors).filter(([id])=>fields.includes(id)))} : {}), values: Object.fromEntries(fields.filter(f => Object.hasOwn(r.values, f)).map(f => [f, r.values[f]])) }));
  let sourceValues: DatasetRow['values'][] | undefined;
  const statement = (view.definition.analytical as {kind?:string})?.kind === 'statement';
  const roles = lineRoles(view.definition.analytical);
  const inputColumns=(statement ? view.inputColumns : view.analytical?.compiled.columns??view.inputColumns).map(column=>{
    if(column.dtype)return column;
    sourceValues ??= (view.analytical?.pool.universe.rows ?? view.selectionIdentityRows).map(row => row.values);
    const kind=filterKindFor({field:column.id,header:column.label,renderFn:[],colorRules:[],hiddenByDefault:false},sourceValues);
    return kind==='none'?column:{...column,dtype:kind==='date'?'dateString' as const:kind};
  });
  return {
    membership(requestId, requested, input) {
      context(requestId, requested);
      return membership(view, input);
    },
    sortReservation(){return view.sortReuse?.reservation??0;},
    trySort(definition,selection,next,runtimeParams,maximum){
      if(![next.input,next.model,next.output].every(n=>Number.isSafeInteger(n)&&n>=0))return;
      if(next.widgetId!==revision.widgetId||next.input!==revision.input||next.model<=revision.model||next.output<=revision.output)return;
      const candidate=resortAnalytical(view,definition,selection,runtimeParams,maximum);
      return candidate?createOwnedResultStore(candidate,structuredClone(next)):undefined;
    },
    ready(requestId, requested) { return structuredClone({ ...context(requestId, requested), kind: 'viewReady', selection: view.selection, selectionNamespace: view.selectionNamespace, columns: view.columns, ...(view.chartColumns ? { chartColumns: view.chartColumns } : {}), topLevelCount: view.groups.length || view.logicalRows.length, inspection: { inputColumns, inputPeriodicity: view.inputPeriodicity, definition: view.definition, aggregations, counts: inspectionCounts(view), ...(view.paramMatches ? {paramMatches:view.paramMatches} : {}) } }); },
    selection(requestId, requested, action, visibleIds) { return structuredClone({ ...context(requestId, requested), kind: 'selection', ...selectionSummary(view, action, visibleIds) }); },
    rows(requestId, requested, request, headingsOnly) {
      const envelope = context(requestId, requested);
      if (!Number.isSafeInteger(request.offset) || request.offset < 0 || !Number.isSafeInteger(request.limit) || request.limit < 0)
        throw new ExecutionProtocolError('INVALID_REQUEST', 'Row range must be nonnegative safe integers');
      let children = view.groups;
      let group: LogicalGroup | undefined;
      for (const id of request.groupPath) {
        let index = groupIndexes.get(children);
        if (!index) {
          index = new Map(children.map(child => [child.id, child]));
          groupIndexes.set(children, index);
        }
        group = index.get(id);
        if (!group)
          throw new ExecutionProtocolError('INVALID_REQUEST', 'Unknown group path');
        children = group.children;
      }
      const groups = children.slice(request.offset, request.offset + request.limit);
      const source = group?.rows ?? view.logicalRows;
      const start = request.offset + (group ? 1 : 0);
      const rows = children.length ? groups.map(g => g.rows[0]) : source.slice(start, start + request.limit);
      const siblingCount = children.length || source.length - (group ? 1 : 0);
      // The engine has already ordered and filtered these children. Offsets
      // refer to the actual sibling page, never the original template order.
      // Keep ordinary V5 row responses compatible with the frozen wire format.
      const summaryOffsets = headingsOnly && roles.size && !group ? groups
        .map(section => section.children.flatMap((line, i) => {
          const id = line.rows[0].groupPath?.at(-1)?.value;
          return typeof id === 'string' && roles.has(id) ? [i] : [];
        })) : undefined;
      // A sibling page contains selectable group headers by construction.
      // With no selection, no descendants can be checked. Avoid rebuilding
      // the whole hierarchy's Map and Set on every viewport read.
      const knownSelectable = children.length > 0 ||
        (source === view.selectionEligibleRows && !view.groups.length && !view.selectionHierarchy.size);
      const selection = headingsOnly ? undefined :
        view.selection.kind === 'none' && knownSelectable
          ? {
              selection: view.selection, selectedCount: 0, eligibleCount: view.selectionEligibleRows.length,
              checked: false, indeterminate: false,
              rows: rows.map(({ id: rowId }) => ({ rowId, selectable: true, checked: false, indeterminate: false })),
            }
          : selectionSummary(view, { kind: 'summary' }, rows.map(row => row.id));
      return structuredClone({ ...envelope, kind: 'rows', ...(summaryOffsets ? {summaryOffsets} : {}),
        ...(selection && {selection}),
        groupPath: request.groupPath, offset: request.offset,
        rows: headingsOnly ? rows.map(({id,groupPath})=>({id,groupPath,values:{}})) : projection(rows, view.columns.map(c => c.id)),
        siblingCount,
        groups: groups.map(g => ({ rowId: g.rows[0].id, path: g.path, childCount: g.children.length || g.rows.length - 1 })) });
    },
    facets(requestId, requested, categoryId) { const envelope = context(requestId, requested); const facet = view.facets[categoryId]; if (!Object.hasOwn(view.facets, categoryId))
      throw new ExecutionProtocolError('INVALID_REQUEST', `Unknown facet ${categoryId}`); return structuredClone({ ...envelope, ...facet, kind: 'facets', categoryId }); },
    inspect(requestId, requested, request) { return structuredClone({ ...context(requestId, requested), ...inspectionPage(view, request), kind: 'inspect' }); },
    totals(requestId, requested) { return structuredClone({ ...context(requestId, requested), ...view.totals, kind: 'totals' }); },
    chartData(requestId, requested, fields) {
      const envelope = context(requestId, requested);
      if (fields.some(f => !view.columns.some(c => c.id === f))) throw new ExecutionProtocolError('INVALID_REQUEST', 'Unknown chart field');
      const priceProvenance = priceOmissionEvidence({ ...view, columns: view.inputColumns }, view.selectionIdentityRows, view.presentedRows, fields);
      const columns = view.columns.filter(c => fields.includes(c.id));
      const financial = financialProjectionProvenance(priceProvenance, view.presentedRows, columns);
      const provenance = projectChartSources(chartPresentationProvenance(financial, view.selection.kind !== 'none'), columns, view.presentedRows);
      return structuredClone({ ...envelope, kind: 'chartData', columns, rows: projection(view.presentedRows, fields), resultRevision: revision.model, outputRevision: revision.output, provenance, freshness: view.freshness });
    },
    presented(requestId, requested, transferId, batchSize = 500, ignoreSelection = false) {
      const envelope = context(requestId, requested);
      if (!transferId || !Number.isSafeInteger(batchSize) || batchSize < 1)
        throw new ExecutionProtocolError('INVALID_REQUEST', 'Transfer ID and positive safe batch size required');
      const fields = view.columns.map(c => c.id);
      const rows = ignoreSelection ? eligiblePresentedRows(view) : view.presentedRows;
      const priceProvenance = priceOmissionEvidence({ ...view, columns: view.inputColumns }, view.selectionIdentityRows, rows, fields);
      const financial = financialProjectionProvenance(priceProvenance, rows, view.columns);
      const provenance = projectChartSources(chartPresentationProvenance(financial, !ignoreSelection && view.selection.kind !== 'none'), view.columns, rows);
      return (function* () { for (let offset = 0, sequence = 0; offset < Math.max(1, rows.length); offset += batchSize, sequence++)
        yield structuredClone({ ...envelope, kind: 'subset' as const, transferId, sequence, ...(sequence === 0 ? { columns: view.columns, provenance: { ...provenance, presentation: { scope: 'presented' as const, rowCount: rows.length, revision } }, freshness: view.freshness } : {}), rows: projection(rows.slice(offset, offset + batchSize), fields), final: offset + batchSize >= rows.length }); })();
    },
  };
}
