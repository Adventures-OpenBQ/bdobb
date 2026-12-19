// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { authHeaders, joinUrl, widgetRequestTransport } from '../lib/dataClient';
import { acquisitionConfiguration, acquisitionParams, type SourceGroups } from '../lib/widgetData/sources';
import { linkedRows, ownedRows } from '../lib/tableExecution/nativeRows';
import { sameRevision } from '../lib/tableExecution/types';
import { runPinned, SqlInputError } from '../lib/linkedSql/coordinator';
import type { SqlExecutor, SqlPreview } from '../lib/linkedSql/executor';
import { backendScope, backendResultScope, currentBackendScope, onBackendChange, type BackendScope, commitReview, deriveAuthority, grant, onRevoke, requireAccess, revoke, revokeAll, revokePublication } from '../lib/linkedSql/trust';
import { parentIds, type SqlDefinition } from '../lib/linkedSql/model';
import { filterDateContext, resolveDateFilters } from "../lib/dateFilters";
import {categoryRecipe} from '../lib/tableModel/categories';
import { resolvePivotParams,composePivotParams,type PivotGroupCandidate } from '../lib/pivotParamGroups';
import { useDashboardStore } from './dashboardStore';
import { validateTableModel as validateAnalyticalModel } from '../lib/tableModel/validation';
import { activeRuntimeKeys, validateRuntimeParams, type RuntimeParams } from '../lib/tableExecution/runtimeParams';
import { validateLinkedBindings } from '../lib/tableModel/linkedBindings';
import type { TableCommitGuard } from './dashboardStore';
import type { BackendConfig, Dashboard, DashboardCard, PivotConfig, TableSort, TableSpec, WidgetDef } from '../lib/types';
import type { TableModelV1 } from '../lib/tableModel/types';
import { isTemporalTable, isUnboundLinkedTable, fitsTableWorker, isBackendTable, isManagedTable, isWorkerTableProducer } from "../lib/tableExecution/eligibility";
import type { BackendAcquisition } from "../lib/widgetData/chartRecipes/financialEvidence";
import { datasetFromRows, parseTableSnapshot } from "../lib/localTableData";
import { tableColumns, tableRows } from "../lib/tableColumns";
import { copyStatementSourceRow } from "../lib/statementFiscal";
import { rowFormats } from '../lib/rowFormats';
import { useWidgetRegistryStore } from "./widgetRegistryStore";
import { createTemporalClient, type TemporalClient } from "../lib/temporal/client";
import { type AcquisitionRunHandle } from "../lib/temporal/generated";
import { createTemporalPager, type TemporalPager, type TemporalPage } from "../lib/temporal/paging";
import { createTemporalTableProvider } from "../lib/tableExecution/remote/temporalProvider";
import { createTemporalSourceAdapter } from "../lib/temporal/sourceAdapter";
import { parseQueryBinding } from "../lib/temporal/bindings";
import { onTemporalScopeChange } from "../lib/temporal/security";
import { useSharedQueryLibraryStore } from "./sharedQueryLibraryStore";
import { BUILTIN_BACKEND_ID, isLinkedMetricCard, LOCAL_TABLE_ID } from '../lib/builtins';
import { isRecord } from '../lib/isRecord';
import { readLocalFile } from '../lib/localFiles';
import { DependencyGraph, validateGraph } from '../lib/widgetData/graph';
import type { SourceAdapter } from '../lib/widgetData/source';
import type { ExecutionProvider, ProviderSession, PreparedCsv, LocalWorkerExecutor, TableDefinition, SelectionSpec, Revision, ViewReady } from '../lib/tableExecution/types';
import { ExecutionProtocolError, validateTableModel } from '../lib/tableExecution/validation';
import { createManagedTableProvider, createTableProvider, resolveTableEngine, type TableEngine } from '../lib/tableExecution/rust/providerFactory';
import { useBackendsStore } from './backendsStore';
import { statementYearEnds } from '../hooks/useStatementYearEnds';
import { tableExecutorAdapter } from '../lib/tableExecution/rust/providerContract';
import { beginSubset, appendSubset, commitSubset } from '../lib/tableExecution/subsetTransfer';
import { until } from '../lib/tableExecution/workerClient';
/** Declarative model equality ignores object key insertion order. */
function sameConfig(a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (seen.get(a) === b) return true;
  seen.set(a, b);
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameConfig(left[key], right[key], seen));
}
export type ViewState = {
  status: 'pending' | 'ready' | 'empty' | 'updating' | 'blocked' | 'failed' | 'unavailable';
  requested: Revision;
  sqlRevisions?: Revision[];
  sqlCompletedAt?: number;
  active?: Revision;
  /** Exact producer revision used by this completed linked result (charts mirror it). */
  sourceRevision?: Revision;
  /** Calculated metadata; local widths may be overlaid without changing active. */
  ready?: ViewReady;
  definition: TableDefinition;
  selection: SelectionSpec;
  stale: boolean;
  error?: string;
};
export type TemporalPagingView={pageNumber:number;offset:number;loadedRows:number;totalCount:number;countQuality:'exact'|'lower_bound';hasPrevious:boolean;hasNext:boolean;busy:boolean;error?:string};
type TemporalState={run?:AcquisitionRunHandle;pager:TemporalPager;client:TemporalClient;page?:TemporalPage;view?:TemporalPagingView;controller?:AbortController};
type Node = {
  temporal?:TemporalState;
  edit?: number;
  waitingForSqlInput?: Node;
  inputScope?: BackendScope;
  awaitingBackend?: boolean;
  card: DashboardCard;
  runtimeParams: RuntimeParams;
  groupCandidates: readonly PivotGroupCandidate[];
  groupDiagnostics:{key:string;message:string}[];
  view: ViewState;
  executor?: LocalWorkerExecutor;
  managed?: ProviderSession;
  managedOwners?: Map<LocalWorkerExecutor, { retire: () => void; dispose: () => void }>;
  acquired: boolean;
  incomingColumns?: import('../lib/widgetData/types').DatasetColumn[];
  sourceRevision?: Revision;
  controller?: AbortController;
  probe?: AbortController;
  acquisition?: { controller: AbortController; promise: Promise<void> };
  version: number;
  promise?: Promise<void>;
};
type Runtime = {
  stopTrust?: () => void;
  nodes: Map<string, Node>;
  dependencies: DependencyGraph;
  malformed: Set<string>;
  seen: Set<string>;
  invalid?: string;
  groups?:Dashboard['groups'];
  groupsDisabled?:boolean;
  /** The dashboard's exchange: whose calendar a date filter's `bd` steps on. */
  exchange?: string;
  leases: number;
  jobs: Set<Promise<void>>;
};
export type ExecutionDependencies = {
  sqlExecutor?: SqlExecutor;
  sqlAccess?: {
    canRead: (dashboardId: string, card: DashboardCard, field: string) => boolean;
    subscribe: (listener: () => void) => () => void;
  };
  liveDashboard?: (id: string) => Dashboard | undefined;
  viewerAuthority?: {isViewer:()=>boolean;subscribe:(listener:()=>void)=>()=>void};
  managedProvider?: (card: DashboardCard) => ExecutionProvider;
  temporalClient?: (card:DashboardCard)=>TemporalClient;
  temporalManagedProvider?:(card:DashboardCard,identity:{executionId:string;resultHash:string})=>ExecutionProvider;
  executor?: (id: string) => LocalWorkerExecutor;
  engine?: TableEngine;
  source?: (card: DashboardCard, dashboardId?: string, scope?: SourceGroups) => SourceAdapter | undefined;
  reconcileSelection?: (dashboardId: string, widgetId: string, definition: TableDefinition, selection: SelectionSpec, guard: TableCommitGuard) => Promise<boolean>;
};
/**
 * The rows each backend table card fetched, handed over by its WidgetCard so
 * the worker never fetches a second time. `ready` settles on the first rows.
 */
export type BackendRequest = { readonly dashboardId: string; readonly cardId: string };
// Table presentation settings do not change the backend request.
function backendConfiguration(card: DashboardCard, scope?: SourceGroups, params = acquisitionParams(card, scope)) {
  return [card.backendId, card.widgetId, params];
}
type BackendDefaults = { spec?: TableSpec; pivot?: PivotConfig; sorting?: TableSort[] };
type BackendRows = BackendDefaults & {
  retired?: boolean;
  scope?: BackendScope;
  requestScope?: BackendScope;
  actualRequestScope?: BackendScope;
  configuration: ReturnType<typeof backendConfiguration>;
  request?: BackendRequest;
  data?: unknown;
  acquisition?: BackendAcquisition;
  ready: Promise<void>;
  resolve: () => void;
};
// The question outlives its mounted or off-tab fetch hook. Each actual GET
// still owns a distinct BackendRequest, and only that ticket can deliver rows.
export type RunQuestion = {
  params: Record<string, string>;
  fiscalYearEnd?: Record<string, number>;
  intent: string;
  sourceParams?: Record<string, string>;
  progress: { wire: string | null; held: boolean; bounds?: { min: Date; max: Date } };
};
type BackendProducer = { backendId: string; widgetId: string; identity: string; questionIdentity: string };
type BackendOwner = { slots: BackendRows[]; producer?: BackendProducer; armed?: RunQuestion; wire?: string; revision: number };
function canonicalHeaders(headers: Record<string, string>) {
  return Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}
function canonicalRequestUrl(address: string) {
  try {
    const url = new URL(address);
    url.searchParams.sort();
    return url.href;
  } catch {
    // Preserve the configured address. The normal fetch path reports invalid URLs.
    return address;
  }
}
function backendProducer(card: DashboardCard, backend: BackendConfig | undefined, widget: WidgetDef): BackendProducer {
  const queryCredential = backend?.authLocation === 'query' && backend.headerName && backend.headerValue
    ? [backend.headerName, backend.headerValue] : undefined;
  const transport = widgetRequestTransport(widget);
  const identity = JSON.stringify([transport, widget.runButton === true, backend?.id, backend && canonicalRequestUrl(joinUrl(backend.baseUrl, widget.endpoint)), widget.dataKey,
    queryCredential, backend && canonicalHeaders(authHeaders(backend))]);
  // Refreshing transport authorization retires rows, but replays the last Run.
  const questionIdentity = JSON.stringify([transport, widget.runButton === true, backend?.id, widget.endpoint, widget.dataKey, widget.table]);
  return { backendId: card.backendId, widgetId: card.widgetId, identity, questionIdentity };
}
function pendingRows(configuration: BackendRows['configuration']): BackendRows {
  let resolve!: () => void;
  const ready = new Promise<void>(done => { resolve = done; });
  return { configuration: structuredClone(configuration), ready, resolve };
}
/**
 * A backend table the user never hid columns on hides its `hide: true`
 * columns, as TableRenderer's hiddenFields does in-thread. The spec is passed
 * in (the registry's for an ordinary table, the AG translator's carried spec
 * for a translated widget) so a translated card hides its translated columns.
 */
function defaultHidden(card: DashboardCard, table: TableDefinition['table'], spec: TableSpec | undefined): TableDefinition['table'] {
  if (table.hidden || !isBackendTable(card)) return table;
  const hidden = spec?.columns?.filter(c => c.hide === true).map(c => c.field) ?? [];
  return hidden.length ? { ...table, hidden } : table;
}
// V5 also accepts bare arrays for ordinary tables. A SQL source requires
// explicit evidence that the provider delivered the entire requested input.
const receiptFields = new Set(['interval', 'start_date', 'end_date', 'symbol', 'currency', 'unit', 'date',
  'fund_symbol', 'etf_kind', 'weight_basis', 'holdings_coverage', 'as_of', 'retrieved_at']);
function completeBackendSnapshot(data: unknown) {
  return isRecord(data) && data.completeness === 'complete' && !!tableRows(data.rows)
    && Object.keys(data).every(key => ['rows', 'receipt', 'completeness'].includes(key))
    && isRecord(data.receipt) && Object.keys(data.receipt).length > 0
    && Object.entries(data.receipt).every(([key, value]) => receiptFields.has(key)
      && typeof value === 'string' && value.length <= 4096 && value.trim().length > 0);
}
function backendTableSource(card: DashboardCard, entry: BackendRows): SourceAdapter {
  return { async acquire() {
    if (entry.retired) throw Error('Backend input retired. Refresh the table.');
    await entry.ready;
    if (entry.retired) throw Error('Backend input retired. Refresh the table.');
    if (entry.scope && !currentBackendScope(entry.scope)) throw Error('Backend changed. Refresh the table.');
    // The card's own fetch failed: its children must not keep the previous rows.
    if (entry.data instanceof Error) throw entry.data;
    const parsed = parseTableSnapshot(entry.data);
    if (!fitsTableWorker(parsed.data)) throw new Error('This table is too large for the table engine');
    const spec = entry.spec ?? useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.table;
    // Copied: datasetFromRows fills absent keys, and these rows are also on screen.
    const rows = (tableRows(parsed.data, spec) ?? []).map(copyStatementSourceRow);
    // The provider's aggregation hint rides as column metadata, so a linked table's input keeps it for Rita's describe_table (V9-P2).
    const columns = spec ? tableColumns(rows, spec).map(c => ({ id: c.field, label: c.header, ...(c.cellDataType ? { dtype: c.cellDataType } : {}), ...(c.format ? { format: c.format } : {}), ...(c.hint ? { metadata: { aggregationHint: c.hint } } : {}) })) : [];
    const formats = spec?.rowFormatField ? rowFormats(rows, spec.rowFormatField) : undefined;
    const dataset = datasetFromRows(rows, card.id, 0, 'backend', formats, columns, parsed.snapshot, entry.acquisition);
    // Preserve acquired values and row identities; metadata is not an analytical data column.
    if (spec?.rowFormatField) dataset.columns = dataset.columns.filter(column => column.id !== spec.rowFormatField);
    return { kind: 'dataset', dataset };
  } };
}
/** Only this store owns acquisition and activation; UI caches consume exact active revisions. */
export function createTableExecutionStore(deps: ExecutionDependencies) {
  const backendRefreshers = new Map<string, () => void>();
  // A request can start before React synchronizes the new dashboard definition.
  // Keep the source waiters keyed by definition until that handoff converges.
  let wireRevision = 0;
  const backendRows = new Map<string, Map<string, BackendOwner>>();
  function ownerFor(d: string, id: string) {
    let cards = backendRows.get(d);
    if (!cards) {
      cards = new Map();
      backendRows.set(d, cards);
    }
    let owner = cards.get(id);
    if (!owner) {
      owner = { slots: [], revision: 0 };
      cards.set(id, owner);
    }
    return owner;
  }
  function rowsEntry(owner: BackendOwner, configuration: BackendRows['configuration']) {
    let entry = owner.slots.find(slot => sameConfig(slot.configuration, configuration));
    if (!entry) {
      entry = pendingRows(configuration);
      owner.slots.push(entry);
    }
    return entry;
  }
  function backendSource(d: string, card: DashboardCard) {
    return backendTableSource(card, rowsEntry(ownerFor(d, card.id), backendConfiguration(card, dashboards.get(d))));
  }
  function buildDefinition(d: string, card: DashboardCard): TableDefinition {
    const base = card.table ?? card.tableDefinition?.table ?? {};
    const rest = card.tableDefinition ?? { search: '' };
    if (!isBackendTable(card)) return { ...rest, table: base };
    const configuration = backendConfiguration(card, dashboards.get(d));
    const entry = backendRows.get(d)?.get(card.id)?.slots.find(slot => sameConfig(slot.configuration, configuration));
    const spec = entry?.spec ?? useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.table;
    const table = defaultHidden(card, base, spec);
    return { ...rest, table: { ...table,
      ...(!table.pivot && entry?.pivot ? { pivot: entry.pivot } : {}),
      ...(!table.sorting && entry?.sorting ? { sorting: entry.sorting } : {}),
    } };
  }
  function retireSlot(entry: BackendRows) {
    entry.retired = true;
    delete entry.data; delete entry.acquisition; delete entry.spec; delete entry.pivot; delete entry.sorting;
    delete entry.scope; delete entry.requestScope; delete entry.actualRequestScope; delete entry.request;
    entry.resolve();
  }
  function keepSlots(owner: BackendOwner, keep: (slot: BackendRows) => boolean) {
    const retained = owner.slots.filter(keep);
    for (const slot of owner.slots) if (!retained.includes(slot)) retireSlot(slot);
    owner.slots = retained;
  }
  function releaseBackendRows(d: string, id: string) {
    const cards = backendRows.get(d), owner = cards?.get(id);
    if (owner) for (const slot of owner.slots) retireSlot(slot);
    cards?.delete(id);
    if (cards?.size === 0) backendRows.delete(d);
  }
  function backendSourceFor(d: string, card: DashboardCard) {
    return deps.source?.(card, d, dashboards.get(d)) ?? (isBackendTable(card) ? backendSource(d, card) : undefined);
  }
  function makeExecutor(id: string, sqlResult = false) {
    if (deps.executor) return deps.executor(id);
    const engine = deps.engine ?? resolveTableEngine();
    // DuckDB already produced this table. Preserve its exact types in the existing worker.
    if (!sqlResult && engine==='polars' && import.meta.env.VITE_NATIVE_ROWS==='1')
      return ownedRows(()=>createTableProvider(id,'typescript'), undefined, ()=>createTableProvider(id,'polars'));
    return createTableProvider(id, sqlResult && engine === 'polars' ? 'typescript' : engine);
  }
  const managedProvider = deps.managedProvider ?? ((card: DashboardCard) => {
    const backend=useBackendsStore.getState().backends.find(b=>b.id===card.backendId);
    if(!backend) throw new Error('Managed connection unavailable; reconnect or rebind the source');
    return createManagedTableProvider(backend);
  });
  async function openManaged(node: Node, inputRevision: number, signal: AbortSignal) {
    if(isTemporalTable(node.card)){
      const binding=parseQueryBinding(node.card.queryBinding),target=binding.tableExecution;
      if(!target)throw new Error('Temporal managed target unavailable');
      sourceFor(node);const state=node.temporal;if(!state)throw new Error('Temporal source unavailable');
      const page=await state.pager.open(signal);if(signal.aborted||node.temporal!==state)throw new DOMException('Temporal source changed','AbortError');
      state.page=page;const identity={executionId:page.executionId,resultHash:page.page.receipt.result_hash};
      const backend=useBackendsStore.getState().backends.find(b=>b.id===target.backendId);
      const provider=deps.temporalManagedProvider?deps.temporalManagedProvider(node.card,identity):backend?createTemporalTableProvider({tableBackend:backend,temporalBackendId:target.sourceBackendId,...identity}):undefined;
      if(!provider)throw new Error('Managed table connection unavailable');
      return provider.open({kind:'remote',sourceId:identity.executionId,snapshotId:identity.resultHash,managed:{version:1,inputRevision}}, {protocolVersion:1,widgetId:node.card.id,locale:new Intl.Collator().resolvedOptions().locale,signal});
    }

    const source=node.card.managedSource;
    if(!source || source.version!==1 || !source.sourceId) throw new Error('Source unavailable; re-upload or rebind a source');
    return managedProvider(node.card).open({kind:'remote',sourceId:source.sourceId,snapshotId:'',managed:{version:1,inputRevision}},
      {protocolVersion:1,widgetId:node.card.id,locale:new Intl.Collator().resolvedOptions().locale,signal});
  }
  /** A replaced derived session remains alive for already admitted consumers. */
  function adaptManaged(node: Node, session: ProviderSession): LocalWorkerExecutor {
    const adapter = tableExecutorAdapter(session);
    let leases = 0, retired = false, disposed = false;
    const dispose = () => { if (disposed) return; disposed = true; adapter.dispose(); node.managedOwners?.delete(executor); };
    const retain = () => {
      if (disposed || retired) throw new Error('Table result session was replaced; retry with the current result');
      leases++;
      let released = false;
      return () => { if (released) return; released = true; leases--; if (retired && leases === 0) dispose(); };
    };
    const executor: LocalWorkerExecutor = {
      ...adapter,
      importFile: async () => { throw new Error('Managed sources require upload or registration'); },
      identityWitness: (...args) => adapter.identityWitness!(...args),
      async chartData(...args) { const release = retain(); try { return await adapter.chartData(...args); } finally { release(); } },
      presented(...args) {
        // Async generator bodies start on next(), but ownership begins at acquisition.
        const release = retain(), signal = args[1];
        const finish = () => { signal.removeEventListener('abort', abort); release(); };
        const iterator = (async function* () {
          try { yield* adapter.presented(...args); } finally { finish(); }
        })();
        const close = iterator.return.bind(iterator);
        iterator.return = async value => { try { return await close(value); } finally { finish(); } };
        const fail = iterator.throw.bind(iterator);
        iterator.throw = async error => { try { return await fail(error); } finally { finish(); } };
        const abort = () => { void iterator.return(undefined).catch(() => { /* caller observes read cancellation */ }); };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
        return iterator;
      },
      dispose,
    };
    // An older server has no source export: without the method the card offers no pivot item.
    if (session.capabilities.features.includes('sourceExport')) executor.sourceRows = (revision, signal) => executor.presented(revision, signal, false, true);
    node.managedOwners ??= new Map();
    node.managedOwners.set(executor, { dispose, retire: () => { retired = true; if (leases === 0) dispose(); } });
    return executor;
  }
  function retireExecutor(node: Node, executor: LocalWorkerExecutor | undefined) {
    if (!executor) return;
    const owner = node.managedOwners?.get(executor);
    if (owner) owner.retire(); else executor.dispose();
  }
  function disposeTemporal(node:Node){node.temporal?.controller?.abort();node.temporal?.pager.dispose();node.temporal=undefined;}
  function disposeNode(node: Node) {
    disposeTemporal(node);
    node.probe?.abort();
    node.executor?.dispose();
    for (const owner of node.managedOwners?.values() ?? []) owner.dispose();
  }
  const dashboards = new Map<string, Runtime>(), listeners = new Set<() => void>(), missingViews = new Map<string, ViewState>();
  const viewSubscriptions = new Map<string, { dashboardId: string; widgetId: string; snapshot: ViewState; listeners: Set<() => void> }>();
  // Only ViewState consumers use this cutoff. Coordinators and other runtime
  // projections still receive every global notification.
  const notifyViews = () => {
    for (const entry of [...viewSubscriptions.values()]) {
      const next = api.readView(entry.dashboardId, entry.widgetId);
      if (next === entry.snapshot) continue;
      entry.snapshot = next;
      for (const listener of [...entry.listeners]) listener();
    }
  };
  const parameterSubscriptions = new Map<string, { dashboardId: string; widgetId: string; runtime: RuntimeParams; candidates: readonly PivotGroupCandidate[]; listeners: Set<() => void> }>();
  const notifyParameters = () => {
    for (const entry of [...parameterSubscriptions.values()]) {
      const runtime = api.readRuntimeParams(entry.dashboardId, entry.widgetId);
      const candidates = api.readGroupCandidates(entry.dashboardId, entry.widgetId);
      if (runtime === entry.runtime && candidates === entry.candidates) continue;
      entry.runtime = runtime; entry.candidates = candidates;
      for (const parameterListener of [...entry.listeners]) parameterListener();
    }
  };
  const emit = () => listeners.forEach(fn => fn());
  const get = (d: string, id: string) => dashboards.get(d)?.nodes.get(id);
  function pagingView(state:TemporalState,busy=false,error?:string):TemporalPagingView|undefined {
    const page=state.page;if(!page)return undefined;
    return {pageNumber:page.pageNumber,offset:page.offset,loadedRows:page.page.rows.length,totalCount:page.page.total_count,countQuality:page.page.count_quality,hasPrevious:page.hasPrevious,hasNext:page.hasNext,busy,...(error?{error}:{})};
  }
  function sourceFor(node:Node,dashboardId?:string):SourceAdapter|undefined {
    if(!deps.temporalClient||!isTemporalTable(node.card)||node.card.linkedSource)return dashboardId ? backendSourceFor(dashboardId, node.card) : deps.source?.(node.card);
    const binding=parseQueryBinding(node.card.queryBinding);
    if(!node.temporal){
      const client=deps.temporalClient(node.card);
      const state:TemporalState={client,pager:createTemporalPager(client,binding,{progress:handle=>{
        if(node.temporal!==state)return;
        state.run=structuredClone(handle);node.view={...node.view};emit();
      }})};
      node.temporal=state;
    }
    const state=node.temporal;
    return {async acquire(signal){
      const page=state.page??await state.pager.open(signal);
      if(signal.aborted||node.temporal!==state)throw new DOMException('Temporal acquisition cancelled','AbortError');
      state.page=page;state.view=pagingView(state,!!state.controller);
      return createTemporalSourceAdapter(state.client,binding,page).acquire(signal);
    }};
  }
  async function navigateTemporal(d:string,id:string,direction:'next'|'previous'):Promise<void>{
    const runtime=dashboards.get(d),node=get(d,id),state=node?.temporal;
    if(!runtime||runtime.invalid||!node||!state?.page||state.controller)return;
    if(direction==='next'?!state.page.hasNext:!state.page.hasPrevious)return;
    const controller=new AbortController();state.controller=controller;state.view=pagingView(state,true);
    node.view={...node.view};emit();
    const owns=()=>!controller.signal.aborted&&get(d,id)===node&&node.temporal===state&&!runtime.invalid;
    try{
      const page=await state.pager[direction](controller.signal);if(!owns())return;
      state.page=page;state.view=pagingView(state,true);invalidate(runtime,id,true);emit();
      await ensure(d,id);
    }catch(error){if(owns())state.view=pagingView(state,false,error instanceof Error?error.message:'Temporal page unavailable');}
    finally{if(owns()){state.controller=undefined;state.view=pagingView(state,false,state.view?.error);node.view={...node.view};emit();}}
  }
  const emptyCandidates=Object.freeze([]) as readonly PivotGroupCandidate[];
  const emptyRuntime=Object.freeze({}) as RuntimeParams;
  const snapshotRuntime=(value:RuntimeParams):RuntimeParams=>{const copy=structuredClone(value);for(const entry of Object.values(copy)){if(entry.source==='viewer'&&entry.memberKeys)Object.freeze(entry.memberKeys);Object.freeze(entry);}return Object.freeze(copy);};
  const snapshotCandidates=(candidates:readonly PivotGroupCandidate[])=>{const copy=structuredClone(candidates);for(const candidate of copy){Object.freeze(candidate.entry);Object.freeze(candidate);}return Object.freeze(copy);};
  const viewer=()=>deps.viewerAuthority?.isViewer()===true;
  function prune(node:Node,next:TableDefinition,model:TableModelV1|undefined,sourceChanged=false):boolean {
    // Group baselines are resolved by the caller. Only session entries need pruning.
    if (!Object.keys(node.runtimeParams).length) return false;
    // The caller validates the next input once for pruning and group resolution.
    // Identical raw inputs need the same validation result only within this call.
    const previous=node.view.definition.analytical===next.analytical?model:validateAnalyticalModel(node.view.definition.analytical).model;
    const active=model?activeRuntimeKeys(model):new Map<string,string>();
    const prior=previous?activeRuntimeKeys(previous):new Map<string,string>();
    const retained=Object.fromEntries(Object.entries(node.runtimeParams).filter(([key])=>!sourceChanged&&active.has(key)&&active.get(key)===prior.get(key)&&categoryRecipe(model!.categories.find(c=>c.id===active.get(key))!)===categoryRecipe(previous!.categories.find(c=>c.id===prior.get(key))!)));
    if(sameConfig(node.runtimeParams,retained))return false;
    node.runtimeParams=snapshotRuntime(retained);return true;
  }
  /** Widths describe the local presentation, not the analytical result identity.
   * Only a settled local result can retain its revision; all other edits still
   * go through normal invalidation and provider validation. */
  function updateWidths(runtime: Runtime, node: Node, definition: TableDefinition, selection: SelectionSpec): boolean {
    const previous = node.view;
    if (runtime.invalid || node.managed || isManagedTable(node.card) || !node.executor || !node.acquired
      || node.promise || node.acquisition || previous.stale || previous.error
      || !['ready', 'empty'].includes(previous.status) || !previous.active || !previous.ready
      || !sameRevision(previous.active, previous.requested) || !sameRevision(previous.ready.revision, previous.active)
      || !sameConfig(previous.selection, selection)) return false;
    const analytical = (value: TableDefinition) => {
      const table = { ...value.table }; delete table.widths;
      return { ...value, table };
    };
    if (!sameConfig(analytical(previous.definition), analytical(definition))) return false;
    try { validateTableModel(definition, selection); } catch { return false; }
    // Keep resolved filters and all calculated inspection metadata. Overlay only
    // the owned presentation field; do not mutate an admitted result snapshot.
    const table = { ...previous.ready.inspection.definition.table }; delete table.widths;
    if (Object.hasOwn(definition.table, 'widths')) table.widths = structuredClone(definition.table.widths);
    node.view = { ...previous, definition: structuredClone(definition), ready: {
      ...previous.ready, inspection: { ...previous.ready.inspection,
        definition: { ...previous.ready.inspection.definition, table } },
    } };
    return true;
  }
  function invalidate(runtime: Runtime, id: string, acquire = false) {
    invalidateMany(runtime, new Map([[id, acquire]]));
  }

  function invalidateMany(runtime: Runtime, changes: ReadonlyMap<string, boolean>) {
    const affected = runtime.dependencies.affected(changes.keys());
    for (const id of affected) {
      const node = runtime.nodes.get(id);
      if (!node) continue;
      // A SQL model edit can coincide with an input change in the same batch.
      const acquire = changes.get(id) || (node.card.linkedSql && runtime.dependencies.hasChangedInput(id, affected));
      node.controller?.abort();
      node.waitingForSqlInput=undefined;
      node.version++;
      node.promise = undefined;
      if (acquire) {
        node.probe?.abort();
        node.probe = undefined;
        node.acquisition?.controller.abort();
        node.acquisition = undefined;
        node.acquired = false;
        node.sourceRevision = undefined;
      }
      node.view = { ...node.view, status: node.view.active ? 'updating' : 'pending', stale: !!node.view.active, error: undefined, requested: { ...node.view.requested, model: node.view.requested.model + 1, output: node.view.requested.output + 1 } };
    }
  }
  function unavailable(node: Node, status: 'blocked' | 'unavailable' | 'failed', error: string) {
    node.view = { ...node.view, status, error, stale: !!node.view.active };
    emit();
  }
  function acquireInput(d: string, runtime: Runtime, node: Node, source: SourceAdapter, prepared?: PreparedCsv): Promise<void> {
    if (node.acquired)
      return Promise.resolve();
    if (node.acquisition)
      return node.acquisition.promise;
    const acquisition = { controller: new AbortController(), promise: Promise.resolve() };
    node.acquisition = acquisition;
    const executor = node.executor!;
    const inputRevision = node.view.requested.input + 1;
    node.view = { ...node.view, requested: { ...node.view.requested, input: inputRevision } };
    const entry = isBackendTable(node.card) ? rowsEntry(ownerFor(d, node.card.id), backendConfiguration(node.card, runtime)) : undefined;
    const ownsAcquisition = () => !acquisition.controller.signal.aborted && node.acquisition === acquisition && runtime.nodes.get(node.card.id) === node && !runtime.invalid && (!entry || (!entry.retired && (!entry.requestScope || currentBackendScope(entry.requestScope))));
    acquisition.promise = (async () => {
      // Model generations may change while this shared acquisition remains valid.
      if (source.nativeCsv && executor.registerCsv) {
        try {
          if (prepared) await prepared.commit(inputRevision, acquisition.controller.signal);
          else await executor.registerCsv(source.nativeCsv, inputRevision, acquisition.controller.signal);
        } catch (error) {
          if (source.nativeCsv.revalidate && ownsAcquisition()) {
            purgeInputs(runtime, new Set([node.card.id]), 'Source verification failed');
            revoke(node.card.id, d);
            emit();
          }
          throw error;
        }
        if (!ownsAcquisition()) throw new DOMException('Acquisition cancelled', 'AbortError');
        node.inputScope = entry?.scope;
        node.acquired = true;
        return;
      }
      const acquired = await acquireWithCancellation(source, acquisition.controller.signal);
      if (!ownsAcquisition())
        throw new DOMException('Acquisition cancelled', 'AbortError');
      if (acquired.kind === 'file') {
        // Statement rows are relabelled in the worker: a first import names their reporters, the
        // main thread asks the card's year-end backend, and a second import relabels with the answers.
        // ponytail: the file is parsed twice when it holds statement rows; keep the parse if it shows.
        const reporters = await executor.importFile(acquired.name, acquired.bytes, inputRevision, acquisition.controller.signal, {});
        if (reporters?.length && acquired.yearEnds) {
          const yearEnds = await acquired.yearEnds(reporters);
          if (!ownsAcquisition())
            throw new DOMException('Acquisition cancelled', 'AbortError');
          await executor.importFile(acquired.name, acquired.bytes, inputRevision, acquisition.controller.signal, yearEnds);
        }
      } else
        await executor.registerInput(acquired.dataset, inputRevision, acquisition.controller.signal);
      if (!ownsAcquisition())
        throw new DOMException('Acquisition cancelled', 'AbortError');
      node.inputScope = entry?.scope;
      node.acquired = true;
    })().finally(() => {
      if (node.acquisition === acquisition)
        node.acquisition = undefined;
    });
    return acquisition.promise;
  }
  // Keep a settled linked tree live while the host verifies its source. A
  // changed body is already registered and must not be downloaded twice.
  function verifyRefresh(d: string, runtime: Runtime, node: Node): boolean {
    const executor = node.executor;
    if (!executor?.prepareCsv || !executor.registerCsv || !node.acquired || node.acquisition ||
        runtime.invalid || node.card.linkedSql || node.card.linkedSource || isBackendTable(node.card)) return false;
    const id = node.card.id;
    const settledTree = () => {
      for (const key of runtime.dependencies.affected([id])) {
        const item = runtime.nodes.get(key);
        if (!item || item.promise || item.card.linkedSql || !item.view.active || item.view.stale ||
            !['ready', 'empty'].includes(item.view.status)) return false;
        // Relative dates can move independently of the dataset.
        const filters = item.view.definition.table.columnFilters;
        if (filters?.length && !sameConfig(filters, resolveDateFilters(filters, filterDateContext(runtime.exchange)))) return false;
      }
      return true;
    };
    if (!settledTree()) return false;
    const source = sourceFor(d, node.card);
    if (!source?.nativeCsv?.revalidate) return false;
    const csv = source.nativeCsv;
    node.probe?.abort();
    const probe = new AbortController();
    node.probe = probe;
    const current = () => !probe.signal.aborted && node.probe === probe && node.executor === executor &&
      dashboards.get(d) === runtime && runtime.nodes.get(id) === node && !runtime.invalid;
    const job = executor.prepareCsv(csv, probe.signal).then(async prepared => {
      try {
        if (!current()) return;
        // Concurrent model edits already own their invalidations. Never replace them on a 304.
        if (prepared.unchanged) return;
        node.probe = undefined;
        invalidate(runtime, id, true);
        const acquisition = acquireInput(d, runtime, node, source, prepared);
        emit();
        void ensure(d, id);
        await acquisition;
      } finally {
        prepared.dispose();
      }
    }).catch(() => {
      if (!current()) return;
      purgeInputs(runtime, new Set([id]), 'Source verification failed');
      revoke(id, d);
      emit();
    }).finally(() => {
      if (node.probe === probe) node.probe = undefined;
      runtime.jobs.delete(job);
    });
    runtime.jobs.add(job);
    return true;
  }

  function prepareSql(d: string, id: string, definition: SqlDefinition, preview: SqlPreview, signal: AbortSignal, automatic = false) {
    const runtime = dashboards.get(d), node = get(d, id);
    if (!runtime || runtime.invalid || !node) throw Error('Dashboard unavailable');
    const query = structuredClone(definition);
    parentIds({ ...node.card, linkedSql: query });
    const version = node.version;
    const edit = automatic ? undefined : node.edit = (node.edit ?? 0) + 1;
    const current = () => {
      if (get(d, id) !== node || runtime.invalid || node.version !== version || (!automatic && (node.edit !== edit || viewer()))) return false;
      if (!deps.liveDashboard) return true;
      const cards = deps.liveDashboard(d)?.tabs.flatMap(t => t.cards);
      const live = cards?.find(c => c.id === id);
      return !!cards && !!live && sameConfig(acquisitionConfiguration(live), acquisitionConfiguration(node.card)) &&
        sameConfig([live.tableDefinition, live.table, live.tableSelection], [node.card.tableDefinition, node.card.table, node.card.tableSelection]) &&
        parentIds({ ...node.card, linkedSql: query }).every(source => {
          const p = get(d, source)?.card, liveParent = cards.find(c => c.id === source);
          return p && liveParent && sameConfig([p.tableDefinition, p.table, p.tableSelection],
            [liveParent.tableDefinition, liveParent.table, liveParent.tableSelection]) && api.sourceMatches(d, source, cards);
        });
    };
    return runPinned(query, preview, signal, () => sqlAuthority(d, id, query), current, (source, alias) => {
      const parent = get(d, source), revision = parent?.view.active, ready = parent?.view.ready;
      if (!parent?.executor || !ready || !revision || !['ready', 'empty'].includes(parent.view.status) ||
        !isWorkerTableProducer(parent.card) || !checkSqlPath(d, source))
        throw new SqlInputError(alias,'unavailable');
      const epoch = parent.version, executor = parent.executor;
      return {
        executor, revision: { ...revision }, columns: ready.inspection.inputColumns,
        isCurrent: () => get(d, source) === parent && parent.version === epoch && parent.executor === executor &&
          parent.view.active === revision && !parent.view.stale && checkSqlPath(d, source)
      };
    }, deps.sqlExecutor);
  }

  async function publishSql(d: string, node: Node, query: SqlDefinition, signal: AbortSignal, automatic: boolean) {
    const runtime = dashboards.get(d)!, id = node.card.id;
    const candidate = await prepareSql(d, id, query, false, signal, automatic);
    let staged: LocalWorkerExecutor | undefined;
    try {
      const check = () => { if (!candidate.isCurrent()) throw new DOMException('Linked SQL changed. Retry.', 'AbortError'); };
      check();
      const changed = !sameConfig(node.card.linkedSql, query);
      const revisions = parentIds({ ...node.card, linkedSql: query }).map(source => ({ ...get(d, source)!.view.active! }));
      const selection: SelectionSpec = { kind: 'none' };
      const stored = node.view.definition, filters = stored.table.columnFilters;
      validateLinkedBindings(stored, candidate.dataset.columns);
      const applied = filters?.length ? { ...stored, table: { ...stored.table, columnFilters: resolveDateFilters(filters, filterDateContext(runtime.exchange)) } } : stored;
      const composed = composePivotParams(node.groupCandidates, node.runtimeParams);
      const requested = { ...node.view.requested, input: node.view.requested.input + 1 };
      if (!automatic) { requested.model++; requested.output++; }
      staged = makeExecutor(id, true);
      await staged.registerInput(candidate.dataset, requested.input, candidate.signal);
      check();
      const ready = await staged.applyModel(applied, selection, requested, candidate.signal, true, undefined, [], composed.runtime);
      check();
      if (!sameRevision(ready.revision, requested) || ready.completeness.kind !== 'complete') throw Error('Invalid SQL table result');
      if (deps.sqlAccess && ready.inspection.inputColumns.some(c => !deps.sqlAccess!.canRead(d, node.card, c.id)))
        throw Error('Linked SQL field access unavailable');
      ready.diagnostics.push(...[...node.groupDiagnostics, ...composed.diagnostics].slice(0, 64).map(d => ({ code: 'PIVOT_GROUP_REFUSED', severity: 'warning' as const, message: d.message })));
      const save = !viewer() && (changed || node.card.tableSelection && node.card.tableSelection.kind !== 'none');
      const guard: TableCommitGuard = {
        expected: structuredClone(node.card), linkedSql: query, isCurrent: candidate.isCurrent,
        beforePublish: () => {
          check();
          const authority = sqlAuthority(d, id, query);
          if (!automatic) invalidate(runtime, id, true);
          const previous = node.executor;
          node.card = { ...node.card, linkedSql: query, ...(save && { table: stored.table, tableDefinition: stored, tableSelection: selection }) };
          runtime.dependencies.bind(id, parentIds(node.card));
          node.waitingForSqlInput = undefined;
          node.executor = staged;
          staged = undefined;
          node.acquired = true;
          node.incomingColumns = candidate.dataset.columns;
          node.view = {
            ...node.view, requested, active: requested, sqlRevisions: revisions, ready, selection,
            sqlCompletedAt: candidate.dataset.freshness.lastSuccessAt ?? Date.now(),
            status: ready.topLevelCount === 0 ? 'empty' : 'ready', stale: false, error: undefined
          };
          if (changed) commitReview(authority);
          retireExecutor(node, previous);
        },
      };
      if (save && deps.reconcileSelection) {
        if (!await deps.reconcileSelection(d, id, stored, selection, guard)) throw Error('Linked SQL save refused. Retry.');
      } else guard.beforePublish();
      emit();
      if (!automatic) wakeChildren(runtime, d, id);
    } finally {
      staged?.dispose();
      candidate.dispose();
    }
  }

  function wakeChildren(runtime: Runtime, d: string, id: string) {
    for (const childId of runtime.dependencies.childrenOf(id)) {
      const child = runtime.nodes.get(childId);
      if (child && (child.waitingForSqlInput ? child.waitingForSqlInput.card.id === id : ['pending', 'updating'].includes(child.view.status)))
        void ensure(d, child.card.id);
    }
  }

  function ensure(d: string, id: string): Promise<void> {
    const runtime = dashboards.get(d), node = get(d, id);
    if (!runtime || !node)
      return Promise.resolve();
    if (runtime.invalid) {
      unavailable(node, 'blocked', runtime.invalid);
      return Promise.resolve();
    }
    try {
      // Validate the original imported intent before defaults/toolkit overlays can mask it.
      if (node.card.tableDefinition !== undefined || node.card.tableSelection !== undefined)
        validateTableModel(node.card.tableDefinition === undefined ? { table: node.card.table ?? {}, search: '' } : node.card.tableDefinition,
          node.card.tableSelection === undefined ? { kind: 'none' } : node.card.tableSelection);
      validateTableModel(node.view.definition, node.view.selection);
    }
    catch (error) {
      node.controller?.abort();
      node.acquisition?.controller.abort();
      disposeNode(node); node.executor = undefined; node.managed=undefined; node.acquired = false;
      unavailable(node, 'blocked', error instanceof Error ? error.message : 'Invalid table definition');
      return Promise.resolve();
    }
    if (isUnboundLinkedTable(node.card) || node.card.linkedSql?.sources.some(s=>'missing' in s)) {
      const alias=node.card.linkedSql?.sources.find(s=>'missing' in s)?.alias;
      unavailable(node,'blocked',alias ? alias+' missing. Choose a replacement source.' : 'Choose a table source.');
      return Promise.resolve();
    }
    if (!node.card.linkedChart && !isLinkedMetricCard(node.card) && !isWorkerTableProducer(node.card)) {
      unavailable(node, 'unavailable', 'This presentation is unavailable as a table source; restore Table view');
      return Promise.resolve();
    }
    if (node.awaitingBackend && isBackendTable(node.card)) return Promise.resolve();
    if (node.promise)
      return node.promise;
    if (node.view.status === 'ready' || node.view.status === 'empty')
      return Promise.resolve();
    node.waitingForSqlInput=undefined;
    const version = node.version, controller = new AbortController();
    node.controller = controller;
    // Noncooperative acquisition/transport must still never activate an obsolete generation.
    const current = () => !controller.signal.aborted && dashboards.get(d) === runtime && runtime.nodes.get(id) === node && node.version === version;
    const job = (async () => {
      let candidate: {session: ProviderSession; executor: LocalWorkerExecutor; upstream: Revision; columns: import('../lib/widgetData/types').DatasetColumn[]} | undefined;
      try {
        const sourceId = node.card.linkedSource?.sourceWidgetId;
        if (node.card.linkedSql) {
          if (!node.acquired) {
            const query=node.card.linkedSql;
            const parents=parentIds(node.card);
            // Only consume acquired inputs. The ordinary graph owns acquisition
            // and wakes this consumer on completion, even across dashboard tabs.
            await Promise.resolve();
            if (!current()) return;
            for (const [index,source] of parents.entries()) {
              const parent=get(d,source);
              if (!parent || (!parent.waitingForSqlInput && !['pending','updating'].includes(parent.view.status))) continue;
              node.waitingForSqlInput=parent;
              if (!parent.view.active) {
                unavailable(node,'blocked',query.sources[index].alias+' is not ready. Open the source tab and run the table.');
              }
              return;
            }
            for (const [index,source] of parents.entries()) {
              const parent=get(d,source);
              if (!parent || !['ready','empty'].includes(parent.view.status)) {
                unavailable(node,'blocked',query.sources[index].alias+' unavailable. Restore the source and retry.');
                return;
              }
            }
            await publishSql(d,node,query,controller.signal,true);
            return;
          }
        }
        else if (sourceId) {
          const parent = runtime.nodes.get(sourceId);
          if (!parent) {
            unavailable(node, 'unavailable', `Source ${sourceId} unavailable; choose a source`);
            return;
          }
          await ensure(d, sourceId);
          if (!current())
            return;
          if(parent.waitingForSqlInput) {
            node.waitingForSqlInput=parent;
            if(!node.view.active) unavailable(node,'blocked',parent.view.error ?? 'Waiting for linked SQL inputs');
            return;
          }
          if (!parent.view.active || !['ready', 'empty'].includes(parent.view.status)) {
            unavailable(node, parent.view.status === 'unavailable' ? 'unavailable' : 'blocked', `Source ${sourceId}: ${parent.view.error ?? parent.view.status}`);
            return;
          }
          if (!checkSqlPath(d, sourceId)) return;
          const upstream = { ...parent.view.active };
          if (node.card.linkedChart || isLinkedMetricCard(node.card)) {
            node.view = { ...node.view, status: parent.view.status, active: upstream, requested: upstream, sourceRevision: upstream, ready: parent.view.ready, stale: false, error: undefined };
            emit();
            return;
          }
          if (!node.acquired || !node.sourceRevision || !sameRevision(node.sourceRevision, upstream)) {
            const native=parent.executor && linkedRows(parent.executor,upstream,()=>createTableProvider(id,'typescript'));
            if (native) {
              node.executor?.dispose();
              node.executor=native;
              node.view={...node.view,requested:{...node.view.requested,input:node.view.requested.input+1}};
              node.acquired=true;
              node.sourceRevision=upstream;
              node.incomingColumns=parent.view.ready!.columns;
            } else if (parent.managed) {
              if (parent.managed.consistency?.kind !== 'snapshot' || !parent.managed.capabilities.linkedDerivation || !parent.managed.deriveLinked)
                throw new Error('This server does not support linked result derivation');
              const inputRevision = node.view.requested.input + 1;
              node.view = { ...node.view, requested: { ...node.view.requested, input: inputRevision } };
              const session = await parent.managed.deriveLinked(upstream, { protocolVersion: 1, widgetId: id, inputRevision,
                locale: new Intl.Collator().resolvedOptions().locale, signal: controller.signal });
              if (!current()) { session.result.dispose(); return; }
              candidate = { session, executor: adaptManaged(node, session), upstream, columns: parent.view.ready!.columns };
            } else {
            let transaction: ReturnType<typeof beginSubset> | undefined;
            for await (const batch of parent.executor!.presented(upstream, controller.signal)) {
              if (!current() || parent.view.active !== undefined && !sameRevision(parent.view.active, upstream))
                return;
              transaction ??= beginSubset(batch.transferId, upstream);
              appendSubset(transaction, batch);
            }
            if (!current() || !transaction)
              return;
            // No child registration/calculation until the entire exact producer revision arrives.
            const data = commitSubset(transaction);
            node.executor ??= makeExecutor(id);
            node.view = { ...node.view, requested: { ...node.view.requested, input: node.view.requested.input + 1 } };
            await node.executor.registerInput(data, node.view.requested.input, controller.signal);
            if (!current()) return;
            node.acquired = true;
            node.sourceRevision = upstream;
            node.incomingColumns = data.columns;
            }
          }
        }
        else if (isManagedTable(node.card)) {
          if (!node.acquired) {
            const inputRevision=node.view.requested.input+1;
            node.view={...node.view,requested:{...node.view.requested,input:inputRevision}};
            if(!node.managed) {
              const session=await openManaged(node,inputRevision,controller.signal);
              if(!current()){session.result.dispose();return;}
              node.managed=session;
              node.executor=adaptManaged(node,session);
            }
            node.acquired=true;
          }
        }
        else {
          const source = sourceFor(node, d);
          if (!source) {
            revoke(id, d);
            unavailable(node, 'unavailable', 'Source unavailable; choose a source');
            return;
          }
          node.executor ??= makeExecutor(id);
          await acquireInput(d, runtime, node, source);
        }
        if (!current())
          return;
        const incomingColumns = candidate?.columns ?? node.incomingColumns;
        if ((node.card.linkedSql || node.card.linkedSource) && incomingColumns) validateLinkedBindings(node.view.definition, incomingColumns);
        // Only the root's private full input can prove a linked identity vanished.
        const provenAbsentIds: string[] = [];
        let witnessUnavailable = false;
        if (node.card.linkedSource && node.view.selection.kind !== 'none') {
          const path: Node[] = [node];
          while (path[0].card.linkedSource) {
            const ancestor = runtime.nodes.get(path[0].card.linkedSource!.sourceWidgetId);
            if (!ancestor) break;
            path.unshift(ancestor);
          }
          const root = path[0], rootRevision = root.view.active;
          const candidates = [...new Set(node.view.selection.kind === 'explicit' ? node.view.selection.ids : node.view.selection.excludedIds)];
          const generations = path.map(ancestor => ancestor.version);
          const witnessCurrent = () => current() && path.every((ancestor, i) => runtime.nodes.get(ancestor.card.id) === ancestor && ancestor.version === generations[i])
            && !!rootRevision && !!root.view.active && sameRevision(rootRevision, root.view.active);
          witnessUnavailable = path.length > 64;
          if (path.length <= 64 && rootRevision && root.executor?.identityWitness) {
            for (let offset = 0; offset < candidates.length; offset += 1200) {
              const ids = candidates.slice(offset, offset + 1200);
              const proof = await root.executor.identityWitness(rootRevision, path.map(ancestor => ancestor.view.definition), ids, controller.signal);
              if (!witnessCurrent()) return;
              if (!sameRevision(proof.revision, rootRevision)) return;
              // Bind answers to their query: incomplete/duplicate answers prove nothing.
              for (const id of ids) {
                const answers = proof.identities.filter(witness => witness.id === id);
                if (answers.length === 1 && answers[0].state === 'absent') provenAbsentIds.push(id);
              }
            }
          }
        }
        const composed=composePivotParams(node.groupCandidates,node.runtimeParams);
        // A date filter's expression (T-1bd ...) is stored as text and resolved
        // to its day here, every time the model is applied -- so each refresh
        // moves it. The stored definition keeps the text.
        const stored = node.view.definition, filters = stored.table.columnFilters;
        const applied = filters?.length ? { ...stored, table: { ...stored.table, columnFilters: resolveDateFilters(filters, filterDateContext(runtime.exchange)) } } : stored;
        const requested = { ...node.view.requested }, ready = await (candidate?.executor ?? node.executor)!.applyModel(applied, node.view.selection, requested, controller.signal, !node.card.linkedSource, node.view.ready?.selectionNamespace, provenAbsentIds, composed.runtime);
        if (!current() || !sameRevision(ready.revision, requested))
          return;
        ready.diagnostics.push(...[...node.groupDiagnostics,...composed.diagnostics].slice(0,64).map(d=>({code:'PIVOT_GROUP_REFUSED',severity:'warning' as const,message:d.message})));
        if (witnessUnavailable) ready.diagnostics.push({ code: 'IDENTITY_WITNESS_UNAVAILABLE', severity: 'info', message: 'Selection identities retained because this source chain exceeds the identity proof limit.' });
        if (ready.selection && !sameConfig(ready.selection, node.view.selection)) {
          const selection = structuredClone(ready.selection), definition = structuredClone(node.view.definition);
          const guard: TableCommitGuard = {
            expected: structuredClone(node.card), isCurrent: current,
            beforePublish: () => {
              if (!current()) return;
              node.card = { ...node.card, table: definition.table, tableDefinition: definition, tableSelection: selection };
              node.view = { ...node.view, selection };
            },
          };
          if (deps.reconcileSelection && !viewer()) {
            const accepted = await deps.reconcileSelection(d, id, definition, selection, guard);
            if (!current()) return;
            if (!accepted) { unavailable(node, 'failed', 'Selection reconciliation could not be saved; retry the table.'); return; }
          } else if(viewer()) node.view={...node.view,selection};
          else guard.beforePublish();
        }
        if (!checkSqlPath(d, id) || !current()) return;
        if (candidate) {
          const previous = node.executor;
          node.executor = candidate.executor; node.managed = candidate.session;
          node.sourceRevision = candidate.upstream; node.incomingColumns = candidate.columns; node.acquired = true;
          candidate = undefined;
          retireExecutor(node, previous);
        }
        if (ready.completeness.kind !== 'complete' || (deps.sqlAccess &&
            ready.inspection.inputColumns.some(c => deps.sqlAccess!.canRead(d, node.card, c.id) !== true))) revoke(id, d);
        if (!current()) return;
        node.view = { ...node.view, active: requested, sourceRevision: node.sourceRevision, ready, status: ready.topLevelCount === 0 ? 'empty' : 'ready', stale: false, error: undefined };
        emit();
      }
      catch (error) {
        if (current() && !node.acquired && !node.card.linkedSql) revoke(id, d);
        if (current())
          unavailable(node, error instanceof ExecutionProtocolError && error.descriptor.code === 'MISSING_FIELD' ? 'blocked' : 'failed', error instanceof Error ? error.message : 'Table execution failed');
      } finally { candidate?.executor.dispose(); }
    })().finally(() => {
      runtime.jobs.delete(job);
      if (current()) {
        node.promise = undefined;
        const waiting=node.waitingForSqlInput;
        if(!waiting) wakeChildren(runtime,d,id);
        // The last parent may have settled between our readiness check and
        // this finally callback, while our promise still prevented a wake.
        else if(!waiting.waitingForSqlInput && !['pending','updating'].includes(waiting.view.status)) void ensure(d,id);
      }
    });
    node.promise = job;
    runtime.jobs.add(job);
    return job;
  }
  function retireBackendInput(d: string, cardId: string, owner: BackendOwner) {
    owner.revision = ++wireRevision;
    owner.wire = undefined;
    keepSlots(owner, slot => !slot.request);
    const runtime = dashboards.get(d);
    if (runtime?.nodes.has(cardId)) {
      invalidate(runtime, cardId, true);
      // A replaced authenticated producer must not leave privileged output in
      // the source or descendants while its replacement is still pending.
      const clear = (id: string, seen = new Set<string>()) => {
        if (seen.has(id)) return;
        seen.add(id);
        const node = runtime.nodes.get(id);
        if (!node) return;
        node.sourceRevision = undefined;
        node.view = { ...node.view, active: undefined, sourceRevision: undefined, ready: undefined, status: 'pending', stale: false, error: undefined };
        for (const child of runtime.nodes.values()) if (child.card.linkedSource?.sourceWidgetId === id) clear(child.card.id, seen);
      };
      clear(cardId);
      void ensure(d, cardId);
    }
    emit();
  }
  function sqlAuthority(d: string, id: string, definition: SqlDefinition) {
    const runtime = dashboards.get(d);
    if (!runtime || runtime.invalid) throw new Error('Dashboard unavailable');
    const live = deps.liveDashboard?.(d);
    const cards = deps.liveDashboard ? live?.tabs.flatMap(t => t.cards) ?? []
      : [...runtime.nodes.values()].map(node => node.card);
    return deriveAuthority(d, id, definition, viewer(), cards, card => {
      const node = runtime.nodes.get(card.id), ready = node?.view.ready;
      if (!node?.view.active || !ready || node.managed
          || !sameConfig(acquisitionConfiguration(node.card, runtime), acquisitionConfiguration(card, live ?? runtime))
          || !sameConfig(node.card.linkedSql, card.linkedSql)) return;
      // The local worker receives the entire file or authorized backend response.
      // A provider with finer ACLs must also prove every acquired field.
      const local = card.widgetId === LOCAL_TABLE_ID || card.linkedSource || card.linkedSql
        || (isBackendTable(card) && node.inputScope && currentBackendScope(node.inputScope)
          && node.inputScope.backendId === (useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.backendId ?? card.backendId));
      return { backend: node.inputScope, columns: ready.inspection.inputColumns, complete: !!local && ready.completeness.kind === 'complete',
        canRead: field => deps.sqlAccess ? deps.sqlAccess.canRead(d, card, field) : true };
    });
  }

  function checkSqlPath(d: string, id: string) {
    const seen = new Set<string>();
    let node = get(d, id);
    while (node && !seen.has(node.card.id)) {
      const card = node.card;
      seen.add(card.id);
      if (card.linkedSql) {
        try { requireAccess(sqlAuthority(d, card.id, card.linkedSql)); }
        catch { revokePublication(d, card.id); return false; }
      }
      node = card.linkedSource ? get(d, card.linkedSource.sourceWidgetId) : undefined;
    }
    return true;
  }

  function purgeInputs(runtime: Runtime, ids: ReadonlySet<string>, error: string) {
    if (!ids.size) return;
    // Rejected SQL documents have unknown inputs. Always purge them and their consumers.
    const affected = runtime.dependencies.affected([...ids, ...runtime.malformed]);
    for (const id of affected) {
      const node = runtime.nodes.get(id);
      if (!node) continue;
      node.waitingForSqlInput=undefined;
      node.version++;
      node.controller?.abort();
      node.acquisition?.controller.abort();
      node.acquisition = undefined;
      node.promise = undefined;
      disposeNode(node);
      node.executor = undefined;
      node.managed = undefined;
      node.acquired = false;
      node.sourceRevision = undefined;
      node.incomingColumns = undefined;
      node.inputScope = undefined;
      node.runtimeParams = emptyRuntime;
      node.view = { ...node.view, active: undefined, sourceRevision: undefined, ready: undefined,
        sqlCompletedAt: undefined, sqlRevisions: undefined, status: 'blocked', stale: false, error };
    }
  }

  function watchTrust(d: string, runtime: Runtime) {
    const stop = onRevoke(d, ids => {
      if (!ids.size) return;
      purgeInputs(runtime, ids, 'Local linked SQL review required');
      emit();
    });
    const stopBackend = onBackendChange(backendId => {
      const sources = new Set<string>();
      for (const [id, owner] of [...(backendRows.get(d)?.entries() ?? [])]) {
        if (owner.producer?.backendId !== backendId && !owner.slots.some(slot =>
          slot.requestScope?.backendId === backendId || slot.scope?.backendId === backendId || slot.configuration[0] === backendId)) continue;
        owner.armed = undefined;
        releaseBackendRows(d, id);
        sources.add(id);
      }
      for (const [id, node] of runtime.nodes) {
        if (node.inputScope?.backendId === backendId || (node.card.backendId === backendId &&
          (isBackendTable(node.card) || node.card.managedSource))) sources.add(id);
      }
      if (!sources.size) return;
      for (const id of sources) { const node = runtime.nodes.get(id); if (node) node.awaitingBackend = true; }
      purgeInputs(runtime, sources, 'Backend changed. Refresh the source table.');
      for (const id of sources) revoke(id, d);
      emit();
    });
    const unsubscribe = deps.sqlAccess?.subscribe(() => {
      for (const { card, view } of runtime.nodes.values())
        if (view.ready?.inspection.inputColumns.some(c => deps.sqlAccess!.canRead(d, card, c.id) !== true))
          revoke(card.id, d);
    });
    return () => { stopBackend(); stop(); unsubscribe?.(); };
  }

  const api = {
    /** The mounted card or off-tab runner owns the backend request, not its worker cache. */
    bindBackendRefresh(d: string, id: string, refresh: () => void) {
      const key = JSON.stringify([d, id]);
      backendRefreshers.set(key, refresh);
      return () => { if (backendRefreshers.get(key) === refresh) backendRefreshers.delete(key); };
    },
    subscribeView(d: string, id: string, listener: () => void) {
      const key = JSON.stringify([d, id]);
      let entry = viewSubscriptions.get(key);
      if (!entry) {
        entry = { dashboardId: d, widgetId: id, snapshot: api.readView(d, id), listeners: new Set() };
        viewSubscriptions.set(key, entry);
        listeners.add(notifyViews);
      }
      entry.listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        entry.listeners.delete(listener);
        if (!entry.listeners.size) viewSubscriptions.delete(key);
        if (!viewSubscriptions.size) listeners.delete(notifyViews);
      };
    },
    subscribeParameters(d: string, id: string, listener: () => void) {
      const key = JSON.stringify([d, id]);
      let entry = parameterSubscriptions.get(key);
      if (!entry) {
        entry = { dashboardId: d, widgetId: id, runtime: api.readRuntimeParams(d, id), candidates: api.readGroupCandidates(d, id), listeners: new Set() };
        parameterSubscriptions.set(key, entry);
        listeners.add(notifyParameters);
      }
      entry.listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        entry.listeners.delete(listener);
        if (!entry.listeners.size) parameterSubscriptions.delete(key);
        if (!parameterSubscriptions.size) listeners.delete(notifyParameters);
      };
    },
    sqlAuthority,
    async prepareSql(d:string,id:string,definition:SqlDefinition,preview:SqlPreview,signal:AbortSignal) {
      return prepareSql(d,id,definition,preview,signal);
    },
    async applySql(d:string,id:string,definition:SqlDefinition,signal=new AbortController().signal) {
      const node=get(d,id);
      if(!node) throw Error('Table unavailable');
      const query=structuredClone(definition);
      parentIds({...node.card,linkedSql:query});
      api.grantSql(d,id,query);
      await publishSql(d,node,query,signal,false);
    },
    grantSql(d: string, id: string, definition: SqlDefinition) {
      const node=get(d,id),runtime=dashboards.get(d);
      const applied=sameConfig(node?.card.linkedSql,definition);
      grant(sqlAuthority(d, id, definition), applied);
      if(applied && node && runtime && !node.acquired && !node.promise) invalidate(runtime,id,true);
      emit();
    },
    revokeSql(d: string, id: string) { revoke(id, d); },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    syncDashboard(dashboard: Dashboard) {
      const runtime: Runtime = dashboards.get(dashboard.id) ?? { nodes: new Map(), dependencies: new DependencyGraph(), malformed: new Set(), seen: new Set(), leases: 0, jobs: new Set() };
      runtime.stopTrust ??= watchTrust(dashboard.id, runtime);
      const previousGroups = { groups: runtime.groups, groupsDisabled: runtime.groupsDisabled };
      dashboards.set(dashboard.id, runtime);runtime.groups=structuredClone(dashboard.groups);runtime.groupsDisabled=dashboard.groupsDisabled;runtime.exchange=dashboard.exchange;
      const allCards = dashboard.tabs.flatMap(tab => tab.cards);
      const cards = allCards.filter(c => isTemporalTable(c) || c.linkedSql !== undefined || isUnboundLinkedTable(c) || c.widgetId === LOCAL_TABLE_ID || c.linkedSource || isBackendTable(c) || isManagedTable(c));
      const ids = new Set(cards.map(c => c.id));
      const changes = new Map<string, boolean>();
      const unavailableSources: Node[] = [];
      const inputs = new Map<string, string[]>();
      // A previously owned deleted source is unavailable, whereas foreign persisted references are invalid.
      try {
        const onDashboard = new Map(allCards.map(c => [c.id, c]));
        const graph = cards.map(c => {
          const sources = parentIds(c);
          inputs.set(c.id, sources);
          // Omit a locally orphaned edge only. A placeholder node here would
          // also admit foreign references to the same absent ID.
          const missing = c.linkedSource?.localMissingId;
          return { id: c.id, producer: !c.linkedChart && !isLinkedMetricCard(c),
            sources: missing && !onDashboard.has(missing) ? sources.filter(id => id !== missing) : sources };
        });
        const missing = new Set<string>();
        for (const card of cards) {
          if (typeof card.id !== 'string' || !card.id) throw new Error('Invalid table identity');
          const source = card.linkedSource;
          if (source !== undefined && (!source || source.kind !== 'widget' || typeof source.sourceWidgetId !== 'string' || !source.sourceWidgetId))
            throw new Error(`Invalid source reference on ${card.id}; choose a source in this dashboard`);
        }
        // Only tables feed linked tables: a backend chart or metric is on the dashboard yet not a source (#21).
        for (const node of graph) for (const source of node.sources) {
          if (ids.has(source)) continue;
          const card = onDashboard.get(source);
          // Keep an undiscovered provider as a graph leaf only. No execution
          // node exists until discovery, so only its consumers are unavailable.
          if (card && card.backendId !== BUILTIN_BACKEND_ID && !card.linkedChart && !isLinkedMetricCard(card) &&
              !useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)) missing.add(source);
          else if (card) throw new Error(`Card ${source} cannot feed a linked table; only a table can`);
          else if (runtime.seen.has(source)) missing.add(source);
        }
        validateGraph([...graph, ...Array.from(missing, id => ({ id }))]);
        runtime.invalid = undefined;
      }
      catch (error) {
        runtime.invalid = (error as Error).message;
      }
      for (const [id, node] of runtime.nodes)
        if (!ids.has(id)) {
          revoke(id, dashboard.id);
          node.controller?.abort();
          node.acquisition?.controller.abort();
          node.acquisition = undefined;
          disposeNode(node);
          runtime.nodes.delete(id);
          releaseBackendRows(dashboard.id, id);
          runtime.dependencies.bind(id, []);
          runtime.malformed.delete(id);
          changes.set(id, true);
        }
      for (const card of cards) {
        // A registered node now supplies its own stable snapshot.
        missingViews.delete(JSON.stringify([dashboard.id, card.id]));
        const existing = runtime.nodes.get(card.id), definition:TableDefinition = buildDefinition(dashboard.id, card), selection = card.tableSelection ?? { kind: 'none' };
        if (!existing) {
          // Existing nodes resolve their live definition below; a persisted-card
          // baseline is needed only when initializing a new node.
          const baseline=resolvePivotParams(validateAnalyticalModel(definition.analytical).model,card.bindings,dashboard.groups,dashboard.groupsDisabled);
          runtime.nodes.set(card.id, { card: structuredClone(card), runtimeParams:emptyRuntime, groupCandidates:snapshotCandidates(baseline.candidates),groupDiagnostics:baseline.diagnostics, acquired: false, version: 0, view: { status: 'pending', requested: { widgetId: card.id, input: 0, model: 1, output: 1 }, definition: structuredClone(definition), selection: structuredClone(selection), stale: false } });
        } else {
          const sourceChanged = !sameConfig(backendConfiguration(existing.card, previousGroups), backendConfiguration(card, runtime))
            || !sameConfig(existing.card.linkedSql, card.linkedSql)
            || !sameConfig(existing.card.linkedSource, card.linkedSource) || !sameConfig(existing.card.managedSource, card.managedSource)
            || !sameConfig(existing.card.queryBinding, card.queryBinding)
            || isWorkerTableProducer(existing.card) !== isWorkerTableProducer(card);
          if (sourceChanged) revoke(card.id, dashboard.id);
          // Compare against the last persisted card, separately from live runtime edits.
          // A form-only edit still needs a post-sync notification for strict authoring
          // guards. Reapply the registered input without awaiting another HTTP fetch.
          const paramsChanged = !sameConfig(existing.card.params, card.params);
          const definitionChanged = !sameConfig(existing.card.tableDefinition, card.tableDefinition);
          const tableChanged = !sameConfig(existing.card.table, card.table);
          const selectionChanged = !sameConfig(existing.card.tableSelection, card.tableSelection);
          const nextDefinition = definitionChanged ? definition : tableChanged
            ? { ...existing.view.definition, table: definition.table } : existing.view.definition;
          const nextSelection = selectionChanged ? selection : existing.view.selection;
          const modelChanged = !sameConfig(existing.view.definition, nextDefinition) || !sameConfig(existing.view.selection, nextSelection);
          const model=validateAnalyticalModel(nextDefinition.analytical).model;
          const runtimeChanged=prune(existing,nextDefinition,model,sourceChanged);
          const liveBaseline=resolvePivotParams(model,card.bindings,dashboard.groups,dashboard.groupsDisabled);
          // A hidden baseline must remain current for Reset, but only effective
          // runtime inputs or diagnostics require a new calculated result.
          const candidatesChanged = !sameConfig(existing.groupCandidates, liveBaseline.candidates);
          const groupsChanged = !sameConfig(existing.groupDiagnostics, liveBaseline.diagnostics)
            || (candidatesChanged && !sameConfig(
              composePivotParams(existing.groupCandidates, existing.runtimeParams),
              composePivotParams(liveBaseline.candidates, existing.runtimeParams)));
          if (candidatesChanged) existing.groupCandidates=snapshotCandidates(liveBaseline.candidates);
          existing.groupDiagnostics=liveBaseline.diagnostics;
          if (sourceChanged) {
            const owner = backendRows.get(dashboard.id)?.get(card.id);
            if (owner) {
              // The most recent Run owns its result while the user edits a draft.
              // An incompatible draft waits separately. A new Run retires the old ticket.
              const runButtonTable = isBackendTable(card) && useWidgetRegistryStore.getState().find(card.backendId, card.widgetId)?.runButton === true;
              const keepArmed = runButtonTable && existing.card.widgetId === card.widgetId && existing.card.backendId === card.backendId;
              // The new hook may already have observed the replacement before sync.
              if (!runButtonTable || owner.producer?.backendId !== card.backendId || owner.producer.widgetId !== card.widgetId) {
                owner.armed = undefined;
              }
              keepSlots(owner, slot => Boolean(keepArmed && slot.request)
                || sameConfig(slot.configuration, backendConfiguration(card, runtime)));
            }
          }
          existing.card = structuredClone(card);
          const presentationOnly = modelChanged && !sourceChanged && !runtimeChanged && !groupsChanged
            && updateWidths(runtime, existing, nextDefinition, nextSelection);
          if (modelChanged && !presentationOnly) {
            existing.view = { ...existing.view, definition: structuredClone(nextDefinition), selection: structuredClone(nextSelection) };
          }
          if(sourceChanged)disposeTemporal(existing);
          if(sourceChanged && existing.managed){disposeNode(existing);existing.executor=undefined;existing.managed=undefined;}
          if (sourceChanged || paramsChanged || (modelChanged && !presentationOnly) || runtimeChanged || groupsChanged)
            changes.set(card.id, sourceChanged);
          if (!card.linkedSql && !isUnboundLinkedTable(card) && !card.linkedChart && !isLinkedMetricCard(card) && !isWorkerTableProducer(card)) {
            unavailableSources.push(existing);
          }
        }

        // Validation may have stopped early. Preserve revocation for rejected documents.
        try {
          runtime.dependencies.bind(card.id, inputs.get(card.id) ?? parentIds(card));
          runtime.malformed.delete(card.id);
        } catch {
          runtime.dependencies.bind(card.id, []);
          runtime.malformed.add(card.id);
        }
        runtime.seen.add(card.id);
      }
      invalidateMany(runtime, changes);
      for (const node of unavailableSources) {
        disposeNode(node);
        node.executor = undefined;
        unavailable(node, 'unavailable', 'This presentation is unavailable as a table source; restore Table view');
      }
      if (runtime.invalid)
        for (const node of runtime.nodes.values()) {
          node.controller?.abort();
          node.acquisition?.controller.abort();
          node.acquisition = undefined;
          disposeNode(node);
          node.executor = undefined;
          node.managed = undefined;
          node.acquired = false;
          node.promise = undefined;
          unavailable(node, 'blocked', runtime.invalid);
        }
      emit();
      for (const node of runtime.nodes.values())
        if (!runtime.invalid && node.card.linkedSource && !runtime.nodes.has(node.card.linkedSource.sourceWidgetId))
          unavailable(node, 'unavailable', `Source ${node.card.linkedSource.sourceWidgetId} unavailable; choose a source`);
      if (runtime.leases || [...runtime.nodes.values()].some(n => n.executor))
        for (const card of cards)
          void ensure(dashboard.id, card.id);
    },
    /** A new producer may wait for a calendar or refuse validation before any URL is sent. */
    observeBackendProducer(d: string, card: DashboardCard, backend: BackendConfig | undefined, widget: WidgetDef,
      initialQuestion?: () => RunQuestion) {
      const owner = ownerFor(d, card.id);
      const producer = backendProducer(card, backend, widget);
      if (!sameConfig(producer, owner.producer)) {
        const replaced = owner.producer !== undefined;
        const sameQuestion = owner.producer?.backendId === producer.backendId
          && owner.producer.widgetId === producer.widgetId && owner.producer.questionIdentity === producer.questionIdentity;
        owner.producer = producer;
        if (!sameQuestion) owner.armed = undefined;
        if (replaced) retireBackendInput(d, card.id, owner);
      }
      return owner.armed ??= initialQuestion?.();
    },
    /** A reader can use an existing compatible question without arming one or acquiring rows. */
    readArmedBackendRequest(d: string, card: DashboardCard, backend: BackendConfig | undefined, widget: WidgetDef) {
      const owner = backendRows.get(d)?.get(card.id);
      return owner?.armed && sameConfig(owner.producer, backendProducer(card, backend, widget)) ? owner.armed : undefined;
    },
    /** Commit a changed Run-button question even if its GET must wait for a calendar. */
    replaceArmedBackendRequest(d: string, cardId: string, previous: RunQuestion, next: RunQuestion) {
      const owner = backendRows.get(d)?.get(cardId);
      if (owner?.armed !== previous) return false;
      owner.armed = next;
      if (owner.slots.some(slot => slot.request)) retireBackendInput(d, cardId, owner);
      return true;
    },
    /** The source card owns the request; consumers only wait for this particular completion. */
    beginBackendRequest(d: string, card: DashboardCard, scope: SourceGroups | undefined = dashboards.get(d), committedParams?: Record<string,string>, deliveryScope?: BackendScope): BackendRequest {
      const owner = ownerFor(d, card.id);
      const configuration = backendConfiguration(card, scope, committedParams);
      const entry = rowsEntry(owner, configuration);
      const request = { dashboardId: d, cardId: card.id };
      const next = entry.request ? pendingRows(configuration) : entry;
      // Supersede every earlier request, preserving waiters for an un-run draft.
      const retained = owner.slots.filter(slot => slot !== entry && !slot.request);
      for (const slot of owner.slots) if (slot !== next && !retained.includes(slot)) retireSlot(slot);
      owner.slots = [next, ...retained];
      next.request = request;
      next.requestScope = deliveryScope ?? backendScope(card.backendId);
      const runtime = dashboards.get(d), node = runtime?.nodes.get(card.id);
      if (next !== entry && runtime && node && sameConfig(next.configuration, backendConfiguration(node.card, runtime))) {
        invalidate(runtime, card.id, true);
        emit();
        void ensure(d, card.id);
      }
      return request;
    },
    identifyBackendRequest(request: BackendRequest, url: string, headers: Record<string, string>, selector?: string, transport: ReturnType<typeof widgetRequestTransport> = {method:'GET',body:undefined}) {
      const owner = backendRows.get(request.dashboardId)?.get(request.cardId);
      const entry = owner?.slots.find(slot => slot.request === request);
      if (!owner || !entry || entry.retired || !entry.requestScope || !currentBackendScope(entry.requestScope)) return;
      entry.actualRequestScope = entry.requestScope;
      // Bind the exact declared method and empty POST body as well as resolved
      // URL/authentication; renderers receive only a generation.
      const wire = JSON.stringify([transport, canonicalRequestUrl(url), selector, canonicalHeaders(headers)]);
      const changed = owner.wire !== undefined && owner.wire !== wire;
      owner.wire = wire;
      if (changed) {
        owner.revision = ++wireRevision;
        emit();
      }
    },
    backendWireRevision(d: string, id: string | undefined) {
      return id ? backendRows.get(d)?.get(id)?.revision ?? 0 : 0;
    },
    /** Fiscal relabelling may deliver updated rows for the same completed request. */
    setBackendRows(request: BackendRequest, data: unknown, acquisition?: BackendAcquisition, defaults?: BackendDefaults) {
      const { dashboardId: d, cardId: id } = request;
      const entry = backendRows.get(d)?.get(id)?.slots.find(slot => slot.request === request);
      if (!entry || entry.retired || (entry.requestScope && !currentBackendScope(entry.requestScope))) return;
      const tagged = backendResultScope(data);
      if (tagged && (!currentBackendScope(tagged) || !sameConfig(tagged, entry.requestScope))) return;
      const scope = completeBackendSnapshot(data) ? tagged ?? entry.actualRequestScope ?? entry.scope : undefined;
      if (data instanceof Error || (entry.scope && !sameConfig(entry.scope, scope))) revoke(id, d);
      entry.scope = scope;
      const defaultsSame = sameConfig(entry.spec, defaults?.spec) && sameConfig(entry.pivot, defaults?.pivot) && sameConfig(entry.sorting, defaults?.sorting);
      if (entry.data === data && entry.acquisition === acquisition && defaultsSame) return;
      const replaced = 'data' in entry;
      entry.data = data;
      entry.acquisition = data instanceof Error ? undefined : acquisition;
      entry.spec = defaults?.spec; entry.pivot = defaults?.pivot; entry.sorting = defaults?.sorting;
      const runtime = dashboards.get(d), node = runtime?.nodes.get(id);
      if (!defaultsSame && runtime && node && sameConfig(entry.configuration, backendConfiguration(node.card, runtime))) {
        const rebuilt = buildDefinition(d, node.card);
        if (!sameConfig(node.view.definition, rebuilt)) node.view = { ...node.view, definition: rebuilt };
      }
      entry.resolve();
      if (!runtime || !node || !sameConfig(entry.configuration, backendConfiguration(node.card, runtime)) || (!replaced && !node.awaitingBackend)) return;
      node.awaitingBackend = false;
      invalidate(runtime, id, true);
      emit();
      void ensure(d, id);
    },
    backendSource,
    ensureTable(d: string, id: string) {
      void ensure(d, id);
    },
    readGroupCandidates(d:string,id:string):readonly PivotGroupCandidate[] {return get(d,id)?.groupCandidates??emptyCandidates;},
    readRuntimeParams(d:string,id:string):RuntimeParams {return get(d,id)?.runtimeParams??emptyRuntime;},
    setViewerParam(d:string,id:string,key:string,memberKeys:string[]|null) {
      if(!viewer())throw new Error('Viewer authority is required');
      const node=get(d,id),runtime=dashboards.get(d);if(!node||!runtime)throw new Error('Table unavailable');
      if(typeof key!=='string')throw new Error('Invalid runtime key');
      const next=validateRuntimeParams({...node.runtimeParams,[key]:{source:'viewer',memberKeys}},node.view.definition);
      if(sameConfig(node.runtimeParams,next))return;
      node.runtimeParams=snapshotRuntime(next);invalidate(runtime,id,false);emit();void ensure(d,id);
    },
    resetViewerParams(d:string,id:string,key?:string) {
      if(!viewer())throw new Error('Viewer authority is required');
      const node=get(d,id),runtime=dashboards.get(d);if(!node||!runtime)return;
      const next={...node.runtimeParams};if(key===undefined){for(const name of Object.keys(next))delete next[name];}else delete next[key];
      if(sameConfig(node.runtimeParams,next))return;
      node.runtimeParams=snapshotRuntime(next);invalidate(runtime,id,false);emit();void ensure(d,id);
    },
    /** Set durable only from a successful commit's beforePublish callback. */
    updateDefinition(d: string, id: string, definition: TableDefinition, selection: SelectionSpec, durable = false) {
      const runtime = dashboards.get(d), node = get(d, id);
      if (!node || !runtime)
        return;
      if (durable) node.card = { ...node.card, table: structuredClone(definition.table), tableDefinition: structuredClone(definition), tableSelection: structuredClone(selection) };
      const model=validateAnalyticalModel(definition.analytical).model;
      const runtimeChanged=prune(node,definition,model);
      const baseline=resolvePivotParams(model,node.card.bindings,runtime.groups,runtime.groupsDisabled);
      if (!sameConfig(node.groupCandidates, baseline.candidates)) node.groupCandidates=snapshotCandidates(baseline.candidates);
      node.groupDiagnostics=baseline.diagnostics;
      if (!runtimeChanged && sameConfig(node.view.definition, definition) && sameConfig(node.view.selection, selection)) {
        void ensure(d, id);
        return;
      }
      if (!runtimeChanged && updateWidths(runtime, node, definition, selection)) {
        emit();
        return;
      }
      node.view = { ...node.view, definition: structuredClone(definition), selection: structuredClone(selection) };
      invalidate(runtime, id);
      emit();
      void ensure(d, id);
    },
    readTemporalRun(d:string,id:string){const run=get(d,id)?.temporal?.run;return run?structuredClone(run):undefined;},
    async cancelTemporalRun(d:string,id:string){await get(d,id)?.temporal?.pager.cancel();},
    readTemporalPaging(d:string,id:string){const node=get(d,id);return node&&!isManagedTable(node.card)?node.temporal?.view:undefined;},
    nextTemporalPage:(d:string,id:string)=>navigateTemporal(d,id,'next'),
    previousTemporalPage:(d:string,id:string)=>navigateTemporal(d,id,'previous'),
    refresh(d: string, id: string) {
      const runtime = dashboards.get(d);
      if (!runtime)
        return;
      let node = runtime.nodes.get(id);
      const seen = new Set<string>();
      while (node?.card.linkedSource) {
        if (seen.has(node.card.id))
          return;
        seen.add(node.card.id);
        node = runtime.nodes.get(node.card.linkedSource.sourceWidgetId);
      }
      if (!node || verifyRefresh(d, runtime, node))
        return;
      if(isTemporalTable(node.card)&&isManagedTable(node.card)){retireExecutor(node,node.executor);node.executor=undefined;node.managed=undefined;}
      disposeTemporal(node);
      const refetch = isBackendTable(node.card) && backendRefreshers.get(JSON.stringify([d, node.card.id]));
      if (refetch) {
        // beginBackendRequest fences the cached input; its completion invalidates consumers.
        refetch();
        return;
      }
      invalidate(runtime, node.card.id, true);
      emit();
      void ensure(d, node.card.id);
    },
    refreshDashboard(d: string) {
      const runtime = dashboards.get(d);
      if (!runtime) return;
      const changes = new Map<string, boolean>();
      for (const node of runtime.nodes.values())
        // A backend table refreshes when its card's refetch hands over new rows.
        if (!node.card.linkedSource && !isBackendTable(node.card) && !verifyRefresh(d, runtime, node))
          changes.set(node.card.id, true);
      if (!changes.size) return;
      invalidateMany(runtime, changes);
      emit();
      for (const id of changes.keys()) void ensure(d, id);
    },
    readView(d: string, id: string): ViewState {
      const node = get(d, id);
      if (node && (!node.view.active || checkSqlPath(d, id)))
        return node.view;
      const key = JSON.stringify([d, id]);
      if (!missingViews.has(key))
        missingViews.set(key, unavailableView(id));
      return missingViews.get(key)!;
    },
    /** Explicit repair inspection: retained invalid intent is never applied to an executor. */
    async repairColumns(d: string, id: string, signal: AbortSignal) {
      const runtime = dashboards.get(d), node = get(d, id);
      if (!runtime || !node || runtime.invalid) throw new Error('Table source unavailable');
      const expected = node.view;
      const current = () => !signal.aborted && get(d, id) === node && node.view === expected;
      const sourceId = node.card.linkedSource?.sourceWidgetId;
      if (sourceId) {
        await ensure(d, sourceId);
        const parent = get(d, sourceId);
        if (!current() || !parent?.view.ready || !['ready', 'empty'].includes(parent.view.status)) throw new Error('Source schema unavailable; restore the source before repairing');
        return structuredClone(parent.view.ready.columns);
      }
      if(node.card.linkedSql) {
        const candidate=await prepareSql(d,id,node.card.linkedSql,false,signal);
        try {
          if(!current() || !candidate.isCurrent()) throw new DOMException('Inspection changed','AbortError');
          return structuredClone(candidate.dataset.columns);
        } finally {candidate.dispose();}
      }
      if(isManagedTable(node.card)) {
        const session=await openManaged(node,1,signal);
        try {
          if(!session.result.previewDefinition)throw new Error('Source schema inspection unavailable');
          const preview=await session.result.previewDefinition({widgetId:id,input:1,model:1,output:1},{table:{},search:''},signal);
          if(!current())throw new DOMException('Inspection changed','AbortError');
          return preview.columns;
        }finally{session.result.dispose();}
      }
      const source = sourceFor(node, d);
      if (!source) throw new Error('Source schema unavailable');
      const executor = makeExecutor(id);
      try {
        const acquired = await acquireWithCancellation(source, signal);
        if (!current()) throw new DOMException('Inspection changed', 'AbortError');
        if (acquired.kind === 'file') await executor.importFile(acquired.name, acquired.bytes, 1, signal);
        else await executor.registerInput(acquired.dataset, 1, signal);
        if (!executor.inputSchema) throw new Error('Source schema inspection unavailable');
        const schema = await executor.inputSchema(signal);
        if (!current()) throw new DOMException('Inspection changed', 'AbortError');
        return schema.columns;
      } finally { executor.dispose(); }
    },
    /** Compare live authoring ownership with detached cards actually accepted by this runtime.
     * Metadata only: never reads source rows or reaches behind a presented linked input. */
    sourceMatches(d: string, id: string, liveCards: readonly DashboardCard[], ownActivation?: {view:ViewState;executor:LocalWorkerExecutor}): boolean {
      const runtime=dashboards.get(d); if(!runtime||runtime.invalid)return false;
      const liveScope = deps.liveDashboard?.(d) ?? runtime;
      const seen=new Set<string>(),pending=[id];
      while(pending.length) {
        const currentId=pending.pop()!;
        if(seen.has(currentId))continue;
        seen.add(currentId);
        const node=runtime.nodes.get(currentId),live=liveCards.find(card=>card.id===currentId);
        if(!node||!live||!sameConfig(node.card.params, live.params)
          ||!sameConfig(acquisitionConfiguration(node.card, runtime),acquisitionConfiguration(live, liveScope)))return false;
        // Only the coordinator's exact own activation may queue another functional
        // edit over already acquired input. Acquisition and every upstream stay strict.
        const ownRecalculation=currentId===id&&node.view.status==='updating'&&node.acquired&&!node.acquisition
          &&ownActivation?.view===node.view&&ownActivation.executor===node.executor
          &&node.view.active?.input===node.view.requested.input;
        if(['pending','updating'].includes(node.view.status)&&!ownRecalculation||currentId!==id&&!['ready','empty'].includes(node.view.status))return false;
        // Upstream authored changes can invalidate a child's presented input before sync.
        if(currentId!==id&&!sameConfig([node.card.tableDefinition,node.card.table,node.card.tableSelection],[live.tableDefinition,live.table,live.tableSelection]))return false;
        if(node.card.linkedSql) {
          if(!node.view.sqlRevisions || !checkSqlPath(d,currentId))return false;
          for(const rev of node.view.sqlRevisions) {
            const parent=runtime.nodes.get(rev.widgetId);
            if(!parent?.view.active || !sameRevision(rev,parent.view.active))return false;
            pending.push(rev.widgetId);
          }
        }
        const parentId=node.card.linkedSource?.sourceWidgetId;
        if(parentId&&node.acquired) {
          const parent=runtime.nodes.get(parentId);
          if(!parent?.view.active||!['ready','empty'].includes(parent.view.status)||!node.sourceRevision||!sameRevision(node.sourceRevision,parent.view.active))return false;
        }
        if(parentId) pending.push(parentId);
      }
      return true;
    },
    reopen(d: string,id: string) {
      const runtime=dashboards.get(d),node=get(d,id);if(!runtime||!node)return;
      retireExecutor(node,node.executor);node.executor=undefined;node.managed=undefined;
      invalidate(runtime,id,true);emit();void ensure(d,id);
    },
    readTemporalSourceReceipt(d:string,id:string){const proof=get(d,id)?.managed?.sourceReceipt;return proof===undefined?undefined:structuredClone(proof);},
    readCapabilities(d: string,id: string) { return get(d,id)?.managed?.capabilities; },
    readExecutor(d: string, id: string) {
      const node=get(d,id);
      if(node?.view.stale) {
        let root:Node|undefined=node;
        const seen=new Set<string>();
        while(root?.card.linkedSource && !seen.has(root.card.id)) {
          seen.add(root.card.id);
          root=get(d,root.card.linkedSource.sourceWidgetId);
        }
        if(root?.card.linkedSql) return;
      }
      return checkSqlPath(d, id) ? node?.executor : undefined;
    },
    async settled(d: string) {
      const runtime = dashboards.get(d);
      while (runtime?.jobs.size)
        await Promise.all([...runtime.jobs]);
    },
    acquireDashboard(dashboard: Dashboard) {
      api.syncDashboard(dashboard);
      const runtime = dashboards.get(dashboard.id)!;
      runtime.leases++;
      for (const id of runtime.nodes.keys())
        void ensure(dashboard.id, id);
      let released = false;
      return () => {
        if (released)
          return;
        released = true;
        runtime.leases--;
        queueMicrotask(() => {
          if (runtime.leases === 0 && dashboards.get(dashboard.id) === runtime)
            api.disposeDashboard(dashboard.id);
        });
      };
    },
    /** Privileged data must disappear immediately, including every linked descendant. */
    clearTemporalResults() {
      for (const runtime of dashboards.values()) {
        const affected = new Set([...runtime.nodes.values()].filter(n => isTemporalTable(n.card)).map(n => n.card.id));
        let size = -1;
        while (size !== affected.size) { size = affected.size; for (const n of runtime.nodes.values()) if (n.card.linkedSource && affected.has(n.card.linkedSource.sourceWidgetId)) affected.add(n.card.id); }
        for (const id of affected) {
          const node = runtime.nodes.get(id)!;
          disposeTemporal(node);
          node.version++; node.controller?.abort(); node.acquisition?.controller.abort();
          node.acquisition = undefined; node.promise = undefined; disposeNode(node); node.executor = undefined; node.managed=undefined;
          node.acquired = false; node.sourceRevision = undefined; node.incomingColumns = undefined;
          node.view = { ...node.view, active: undefined, sourceRevision: undefined, ready: undefined, status: 'unavailable', stale: false, error: 'TemporalDB scope changed; refresh to reload authorized results' };
        }
      }
      emit();
    },
    disposeDashboard(d: string) {
      for (const key of backendRefreshers.keys()) if (JSON.parse(key)[0] === d) backendRefreshers.delete(key);
      // Includes placeholders read before acquisition or for a missing owner.
      const prefix = JSON.stringify([d]).slice(0, -1) + ',';
      for (const key of missingViews.keys()) if (key.startsWith(prefix)) missingViews.delete(key);
      const runtime = dashboards.get(d);
      for (const id of [...(backendRows.get(d)?.keys() ?? [])]) releaseBackendRows(d, id);
      if (!runtime)
        return;
      revokeAll(d);
      runtime.stopTrust?.();
      dashboards.delete(d);
      for (const node of runtime.nodes.values()) {
        node.controller?.abort();
        node.acquisition?.controller.abort();
        node.acquisition = undefined;
        disposeNode(node);
        releaseBackendRows(d, node.card.id);
      }
      runtime.nodes.clear();
      runtime.dependencies = new DependencyGraph();
      runtime.malformed.clear();
      runtime.seen.clear();
      emit();
    },
  };
  let previousViewer=viewer();
  deps.viewerAuthority?.subscribe(()=>{
    const currentViewer=viewer();if(previousViewer&&!currentViewer){for(const [d,runtime]of dashboards){for(const [id,node]of runtime.nodes){if(Object.keys(node.runtimeParams).length){node.runtimeParams=emptyRuntime;invalidate(runtime,id,false);void ensure(d,id);}}}emit();}previousViewer=currentViewer;
  });
  return api;
}
function unavailableView(id: string): ViewState {
  return { status: 'unavailable', requested: { widgetId: id, input: 0, model: 0, output: 0 }, definition: { table: {}, search: '' }, selection: { kind: 'none' }, stale: false, error: 'Table unavailable' };
}
export const tableExecutionStore = createTableExecutionStore({
  // Pin one engine for the lifetime of this window, including newly opened dashboards.
  ...(import.meta.env.VITE_TABLE_ENGINE === 'polars' ? { engine: resolveTableEngine() } : {}),
  liveDashboard: id => useDashboardStore.getState().dashboards.find(dashboard => dashboard.id === id),
  viewerAuthority:{isViewer:()=>useDashboardStore.getState().viewer,subscribe:listener=>useDashboardStore.subscribe(listener)},
  reconcileSelection: async (d, id, definition, selection, guard) => {
    const { useDashboardStore } = await import('./dashboardStore');
    return useDashboardStore.getState().commitTableDefinition(d, id, definition, selection, guard);
  }, temporalClient:card=>{
      const state=useBackendsStore.getState(),backend=state.backends.find(b=>b.id===card.backendId);
      if(!backend||state.services[backend.id]!=='TemporalDB')throw new Error(backend&&(state.statuses[backend.id]??'unknown')==='unknown'?'Waiting for backend discovery or startup credentials…':'TemporalDB source unavailable; reconnect the original service');
      return createTemporalClient(backend);
    }, source: (card) => card.widgetId === LOCAL_TABLE_ID && !card.linkedSource ? { async acquire(signal) {
      const bytes = await readLocalFile(card.params.file);
      if (signal.aborted)
        throw new DOMException('Aborted', 'AbortError');
      const backendId = card.params.fiscalYearEndBackend;
      const backend = backendId ? useBackendsStore.getState().backends.find(b => b.id === backendId) : undefined;
      return { kind: 'file', name: card.params.file, bytes, ...(backend ? { yearEnds: (symbols: string[]) => statementYearEnds(backend, symbols) } : {}) };
    } } : undefined });
onTemporalScopeChange(() => {
  useSharedQueryLibraryStore.getState().clear();
  tableExecutionStore.clearTemporalResults();
});
export type TableExecutionStore = ReturnType<typeof createTableExecutionStore>;

/** Release store waiters immediately even when a native read ignores cancellation. */
const acquisitionCancelled = () => new DOMException('Acquisition cancelled', 'AbortError');
async function acquireWithCancellation(source: SourceAdapter, signal: AbortSignal): ReturnType<SourceAdapter['acquire']> {
  if (signal.aborted) throw acquisitionCancelled();
  return until(source.acquire(signal), signal, acquisitionCancelled);
}
