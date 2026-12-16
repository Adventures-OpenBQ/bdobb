// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { createContext, useContext, useMemo, useSyncExternalStore, useCallback, useEffect, useRef, useState,
  type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalDialog } from '../hooks/useModalDialog';
import { DialogShell } from './dialogs/DialogShell';
import { SqlField, type SqlFieldHandle } from './SqlField';
import { sqlNamespace, type SourceFields } from '../lib/linkedSql/editorLanguage';
import type { Dashboard, DashboardCard } from '../lib/types';
import type { DatasetColumn, WidgetDataset } from '../lib/widgetData/types';
import { canUseLinkedSource } from '../lib/widgetData/sources';
import { isManagedTable } from '../lib/tableExecution/eligibility';
import type { Revision } from '../lib/tableExecution/types';
import { SqlFieldError } from '../lib/linkedSql/fields';
import { SqlInputError, type SqlCandidate } from '../lib/linkedSql/coordinator';
import { sqlAvailable, type SqlPreview } from '../lib/linkedSql/executor';
import { namesFor } from '../lib/linkedSql/fields';
import type { SqlDefinition } from '../lib/linkedSql/model';
import { checkSql, UnknownRelation } from '../lib/linkedSql/policy';
import { readSnapshot } from '../lib/linkedSql/transfer';
import { onRevoke, requireAccess } from '../lib/linkedSql/trust';
import { sqlPrebinding, useDashboardStore } from '../stores/dashboardStore';
import { tableExecutionStore as runtime } from '../stores/tableExecutionStore';
import './LinkedSqlParameters.css';

type Props = { dashboardId: string; cardId: string; viewer: boolean };
type Executor = ReturnType<typeof runtime.readExecutor>;

// Check again after collecting rows and after asynchronous workbook creation.
export function assertCurrentExport(d: string, id: string, revision: Revision | undefined, executor: Executor) {
  const view = runtime.readView(d, id);
  const cards = useDashboardStore.getState().dashboards.find(owner => owner.id === d)?.tabs.flatMap(t => t.cards);
  if (!cards || !runtime.sourceMatches(d, id, cards) || !revision || !executor || view.active !== revision || view.stale ||
      !['ready','empty'].includes(view.status) || runtime.readExecutor(d,id) !== executor)
    throw Error('Table changed during export');
}

function sourceIssue(dashboard: Dashboard, target: string, card: DashboardCard) {
  if (isManagedTable(card)) return 'Managed tables cannot supply complete local snapshots.';
  if (!canUseLinkedSource(dashboard, target, card.id)) return 'Requires a table with no circular links.';
  const view = runtime.readView(dashboard.id,card.id);
  if (!view.active || view.stale || !['ready','empty'].includes(view.status))
    return 'Open the source tab and refresh the table.';
  try {
    const access = runtime.sqlAuthority(dashboard.id,target,{
      version:1, sql:'SELECT * FROM source', sources:[{alias:'source',sourceWidgetId:card.id}],
    });
    if (access.canReadAll && !access.viewer) return '';
  } catch { /* A new dashboard may still be synchronizing. */ }
  return 'Requires complete access, including hidden fields.';
}

const quote = (id:string) => '"' + id.replaceAll('"','""') + '"';
type Schema = { input: DatasetColumn[]; presented: DatasetColumn[]; names: Map<string,string>;
  base: number; filtered: number; selected: number; shown: number; asOf?: number };

// Only inspect a source at the editor's request. Retain metadata, never rows.
type Fields = Omit<SourceFields,'alias'>;
function SourceSchema({ d, id, alias, insert, onFields }: {
  d:string; id:string; alias:string; insert:(value:string)=>void; onFields:(fields:Fields)=>void;
}) {
  const report = useRef(onFields);
  report.current = onFields;
  const view = useSyncExternalStore(runtime.subscribe, () => runtime.readView(d,id));
  const [schema,setSchema] = useState<Schema>();
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    const executor = runtime.readExecutor(d,id);
    const revision = view.active;
    if (!executor || !revision) return;
    void readSnapshot(executor,revision,true,signal).then(({input,flags,presented})=>{
      if (signal.aborted || !presented) return;
      assertCurrentExport(d,id,revision,executor);
      const names=namesFor(input.columns,true);
      report.current({
        input: input.columns.map(c=>({name:names.get(c.id)!,dtype:c.dtype ?? ''})),
        presented: presented.columns.map(c=>({name:c.id,dtype:c.dtype ?? ''})),
      });
      setSchema({
        input: input.columns, presented: presented.columns, names:namesFor(input.columns,true),
        base:input.rows.length, filtered:flags.filtered.reduce((a,b)=>a+b,0),
        selected:flags.selected.reduce((a,b)=>a+b,0), shown:presented.rows.length,
        asOf:input.freshness.lastSuccessAt,
      });
    }).catch(()=>{ if (!signal.aborted) setError(true); });
    return ()=>controller.abort();
  },[d,id,view.active]);
  if (error) return <p className="bd-sql-empty">Snapshot unavailable. Refresh the source and reopen Schema.</p>;
  if (!schema) return <p className="bd-sql-empty">Inspecting source…</p>;
  const fields = (columns:DatasetColumn[], base:boolean) => columns.map(c=>{
    const name = base ? schema.names.get(c.id)! : c.id;
    const hidden = base && (view.definition.table.hidden?.includes(c.id) || !schema.presented.some(p=>p.id===c.id));
    return <button type="button" key={c.id} className={hidden ? 'bd-sql-token bd-sql-token--hidden' : 'bd-sql-token'}
      title={hidden ? 'Hidden from presentation' : undefined} onClick={()=>insert(quote(name))}>
      {quote(name)} <small>{c.label !== c.id && c.label + ' · '}{name !== c.id && c.id + ' · '}{c.dtype}{hidden && ' · hidden'}</small>
    </button>;
  });
  return <div className="bd-service-detail bd-sql-fields">
    <div className="bd-sql-fields-head">
      <h4>Insert at cursor</h4>
      <span className="bd-muted">{schema.asOf ? new Date(schema.asOf).toLocaleString() : 'Current revision '+view.active?.output}</span>
    </div>
    <div className="bd-sql-group"><span>Views</span><div className="bd-sql-tokens">
      {([['',schema.base],['filtered',schema.filtered],['selected',schema.selected],['presented',schema.shown]] as const)
        .map(([suffix,count])=><button type="button" key={suffix} className="bd-sql-token bd-sql-token--view"
          onClick={()=>insert(quote(alias)+(suffix?'.'+suffix:''))}>
          {quote(alias)+(suffix?'.'+suffix:'')} <small>{count}</small>
        </button>)}
    </div></div>
    <div className="bd-sql-group"><span>Input fields</span><div className="bd-sql-tokens">
      {fields(schema.input,true)}
      {['_row_id','_filtered','_selected'].map(id=><button type="button" key={id} className="bd-sql-token" onClick={()=>insert(quote(id))}>{quote(id)}</button>)}
    </div></div>
    <div className="bd-sql-group"><span>Presented fields</span><div className="bd-sql-tokens">{fields(schema.presented,false)}</div></div>
  </div>;
}

const numeric = (column:DatasetColumn) => column.dtype === 'number' ? 'num' : undefined;

function Description({data}:{data:WidgetDataset}) {
  return <section className="bd-sql-result" aria-label="DESCRIBE result">
    <div className="bd-sql-result-head">
      <h4>DESCRIBE result</h4>
      <p className="bd-muted" role="status">SQL check passed. Output columns: {data.columns.length}. Preview to test the data.</p>
    </div>
    <div className="bd-sql-result-scroll"><table className="bd-sql-table">
      <caption className="bd-sql-hidden">DESCRIBE result</caption>
      <thead><tr><th scope="col">Column</th><th scope="col">DuckDB type</th></tr></thead>
      <tbody>{data.columns.map(column=><tr key={column.id}>
        <td>{column.label}</td><td><code>{String(column.metadata?.duckdbType ?? 'Unknown')}</code></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function Preview({data}:{data:WidgetDataset}) {
  const rows = data.rows.slice(0,100);
  const total = data.completeness.totalRowCount ?? data.rows.length;
  return <section className="bd-sql-result" aria-label="Preview">
    <div className="bd-sql-result-head"><h4>Preview</h4></div>
    <div className="bd-sql-result-scroll"><table className="bd-sql-table">
      <caption>Preview · {rows.length} rows{data.rows.length > rows.length || total > rows.length || data.completeness.kind === 'sample' ? ' · truncated to 100 rows' : ''}</caption>
      <thead><tr>{data.columns.map(c=><th scope="col" key={c.id} className={numeric(c)}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.id}>{data.columns.map(c=><td key={c.id} className={numeric(c)}>{String(r.values[c.id] ?? 'NULL')}</td>)}</tr>)}</tbody>
    </table></div>
  </section>;
}

// The Editor's footer actions render into the shell's footer through this slot.
const FooterSlot = createContext<HTMLElement | null>(null);

function SqlDialog({card,close,field,children}:{
  card:DashboardCard; close:()=>void; field:React.RefObject<SqlFieldHandle | null>; children:ReactNode;
}) {
  const ref = useModalDialog(close);
  // Focus opens on the editor. A field mounted with the dialog asked for focus
  // while it was still closed, which a browser ignores; this runs after
  // showModal(). An editor that loads later focuses itself (focusOnMount).
  useEffect(()=>{ field.current?.focus(); },[field]);
  const [footer,setFooter] = useState<HTMLElement | null>(null);
  return <DialogShell dialogRef={ref} ariaLabel="Linked SQL table" plain modifier="bd-dialog--sql"
    eyebrow="Linked SQL table" title={card.title ?? 'SQL table'}
    subtitle="Join complete snapshots from cards on this dashboard with one read-only DuckDB query."
    note={<p>Workspace sync and exports include SQL literals. Keep secrets out of queries.</p>}
    footerActions={<span ref={setFooter} className="bd-sql-slot"/>} onClose={close}>
    <FooterSlot.Provider value={footer}>{children}</FooterSlot.Provider>
  </DialogShell>;
}

// Status comes from the saved definition, never the dialog's draft.
function SqlSummary({dashboard,card,open}:{dashboard:Dashboard; card:DashboardCard; open():void}) {
  const d=dashboard.id, id=card.id;
  const [,bump] = useState(0);
  useSyncExternalStore(runtime.subscribe, () => runtime.readView(d,id));
  useEffect(()=>onRevoke(d,()=>bump(n=>n+1)),[d]);
  const saved=card.linkedSql;
  let status='No query yet';
  if (saved) {
    status='Review required';
    try { requireAccess(runtime.sqlAuthority(d,id,saved)); status='Enabled locally'; }
    catch { /* Imported, replaced or revoked. */ }
  }
  const aliases=saved ? saved.sources.map(s=>s.alias) : sqlPrebinding(card) ? ['source'] : [];
  const lines=saved?.sql.split('\n') ?? [];
  return <section className="bd-sql-summary" aria-label="Linked SQL">
    <div className="bd-sql-summary-top">
      <strong>Linked SQL</strong>
      <span className={status==='Enabled locally' ? 'bd-status bd-status--online' : 'bd-status'}>{status}</span>
      {aliases.length > 0 && <span className="bd-muted">{aliases.join(' · ')}</span>}
    </div>
    {saved && <pre>{lines.slice(0,3).join('\n')+(lines.length>3?'\n…':'')}</pre>}
    <div className="bd-actions"><button type="button" className="bd-button" onClick={open}>Edit SQL…</button></div>
  </section>;
}

export function LinkedSqlParameters({dashboardId,cardId,viewer}:Props):React.ReactElement {
  const dashboard = useDashboardStore(s=>s.dashboards.find(d=>d.id===dashboardId));
  const readOnly = useDashboardStore(s=>s.viewer);
  const [open,setOpen] = useState(false);
  const field = useRef<SqlFieldHandle>(null);
  const card = dashboard?.tabs.flatMap(t=>t.cards).find(c=>c.id===cardId);
  if (!dashboard || !card || viewer || readOnly) return <p>SQL editing requires an editor.</p>;
  if (!sqlAvailable()) return <p>Local SQL is unavailable on this platform. Use a supported web browser.</p>;
  return <>
    <SqlSummary dashboard={dashboard} card={card} open={()=>setOpen(true)}/>
    {open && <SqlDialog card={card} close={()=>setOpen(false)} field={field}>
      <Editor key={JSON.stringify([dashboardId,cardId,card.linkedSql])} dashboard={dashboard} card={card}
        fieldRef={field} onApplied={()=>setOpen(false)}/>
    </SqlDialog>}
  </>;
}

const duplicateOutput = 'Duplicate output names. Use AS to give each result column a unique name.';

function Editor({dashboard,card,fieldRef,onApplied}:{
  dashboard:Dashboard; card:DashboardCard; fieldRef:React.RefObject<SqlFieldHandle | null>; onApplied():void;
}) {
  const footer = useContext(FooterSlot);
  const d=dashboard.id, id=card.id;
  const [initial] = useState<SqlDefinition>(()=>{
    const sourceWidgetId=sqlPrebinding(card);
    return card.linkedSql ?? {version:1,sources:sourceWidgetId?[{alias:'source',sourceWidgetId}]:[],sql:'SELECT * FROM source.presented'};
  });
  const [draft,setDraft] = useState(initial);
  // The rail card whose binding panel is open. Nothing is selected on open.
  const [selected,setSelected] = useState<number>();
  const [inspected,setInspected] = useState<ReadonlyMap<string,Fields>>(new Map());
  const [token,setToken] = useState<number>();
  useEffect(()=>{
    if (!card.linkedSql || draft !== initial) return;
    try { setToken(requireAccess(runtime.sqlAuthority(d,id,draft))); }
    catch { /* Imported, replaced or revoked. Await explicit editor approval. */ }
  },[d,id,card.linkedSql,draft,initial]);
  const [preview,setPreview] = useState<SqlCandidate>();
  const [checked,setChecked] = useState(false);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const job = useRef<{controller:AbortController;candidate?:SqlCandidate;pending?:()=>boolean;token:number} | undefined>(undefined);
  const [,refresh] = useState(0);
  const stop = useCallback(()=>{
    const current=job.current;
    job.current=undefined;
    current?.controller.abort();
    current?.candidate?.dispose();
  },[]);
  const cancel = useCallback(()=>{
    stop();
    setPreview(undefined);
    setChecked(false);
    setBusy('');
    setError('');
  },[stop]);
  useEffect(()=>{
    const unsubscribe=runtime.subscribe(()=>{
      const active=job.current;
      if (active?.pending && !active.pending()) {
        cancel();
        setError('Source changed. Preview again when the table is ready.');
      } else if (active?.candidate && !active.candidate.isCurrent()) cancel();
      refresh(n=>n+1);
    });
    const revoke=onRevoke(d,(_,tokens)=>{
      if (job.current && tokens.has(job.current.token)) cancel();
      setToken(old=>old && tokens.has(old)?undefined:old);
      setSelected(undefined);
      // Completion stops offering fields, hidden ones included, read under the revoked grant.
      setInspected(new Map());
    });
    return ()=>{unsubscribe(); revoke(); stop();};
  },[d,id,stop,cancel]);

  const choices=dashboard.tabs.flatMap(tab=>tab.cards.filter(c=>c.id!==id).map(c=>({
    id:c.id, label:tab.name+' / '+(c.title || c.widgetId)+' · '+c.id, issue:sourceIssue(dashboard,id,c),
  })));
  const bindings=draft.sources.map(s=>'sourceWidgetId' in s ? choices.find(c=>c.id===s.sourceWidgetId) : undefined);
  let problem='', unknownAlias:string|undefined, invalidSql=false;
  if (!bindings.length) problem='Add a table to begin.';
  else if (bindings.some(b=>!b || b.issue)) problem='Repair unavailable sources before running SQL.';
  else try { checkSql(draft); } catch (e) {
    invalidSql=true;
    if (e instanceof UnknownRelation) {
      unknownAlias=e.alias;
      problem='Unknown source “'+e.alias+'”. Update the SQL or add this alias.';
    }
    else if (e instanceof Error && e.message==='Duplicate SQL output name') problem=duplicateOutput;
    else if (e instanceof Error && ['Invalid source alias','Duplicate or reserved source alias'].includes(e.message))
      problem='Choose unique, nonreserved aliases starting with a letter. Use only letters, digits and underscores.';
    else problem='Check the aliases, view names and syntax. Use one read-only SELECT.';
  }

  function edit(next:SqlDefinition) {
    cancel();
    setToken(undefined);
    setDraft(next);
  }
  function enable() {
    cancel();
    try {
      runtime.grantSql(d,id,draft);
      setToken(requireAccess(runtime.sqlAuthority(d,id,draft)));
      if (JSON.stringify(draft)===JSON.stringify(card.linkedSql)) runtime.ensureTable(d,id);
    } catch { setError('Review the bindings and refresh each source before enabling SQL.'); }
  }
  async function run(sample:SqlPreview) {
    if (!token || problem || busy) return;
    cancel();
    const controller=new AbortController();
    const signal=controller.signal;
    job.current={controller,token};
    setBusy(sample==='check'?'Checking…':sample?'Previewing…':'Applying…');
    try {
      if (requireAccess(runtime.sqlAuthority(d,id,draft))!==token) throw Error();
      if (sample) {
        // Pin before awaiting prepareSql. A candidate has no isCurrent()
        // until the worker finishes, which can take the entire query budget.
        const pins=bindings.map(binding=>{
          const source=binding!.id;
          return {source,revision:runtime.readView(d,source).active,executor:runtime.readExecutor(d,source)};
        });
        job.current.pending=()=>pins.every(({source,revision,executor})=>{
          const view=runtime.readView(d,source);
          return view.active===revision && !view.stale && ['ready','empty'].includes(view.status)
            && runtime.readExecutor(d,source)===executor;
        });
        const candidate=await runtime.prepareSql(d,id,draft,sample,signal);
        if (signal.aborted || !candidate.isCurrent()) { candidate.dispose(); throw Error(); }
        job.current.pending=undefined;
        job.current.candidate=candidate;
        setChecked(sample==='check');
        setPreview(candidate);
      } else {
        await runtime.applySql(d,id,draft,signal);
        onApplied();
      }
    } catch (err) {
      if (!signal.aborted) {
        const code=err instanceof Error ? err.message : '';
        const messages: Record<string,string> = {
          SQL_ISOLATION: 'Cannot isolate SQL in this browser. Use a supported web client.',
          SQL_TIMEOUT: 'Query exceeded 10 seconds. Reduce the input or simplify the join.',
          SQL_INPUT_BYTES: 'Input exceeds 32 MiB. Choose smaller sources.',
          SQL_OUTPUT_BYTES: 'Result exceeds 16 MiB. Select fewer fields or aggregate rows.',
          SQL_OUTPUT_ROWS: 'Result exceeds 100,000 rows. Filter or aggregate before applying.',
          SQL_BIND: 'Check field names and types in Schema. Qualify ambiguous fields with the table alias.',
          SQL_DUPLICATE: duplicateOutput,
          SQL_QUERY: 'Check field names, duplicate output names and types. Try an explicit cast.',
        };
        if (err instanceof SqlInputError || err instanceof SqlFieldError) setError(err.repair());
        else setError(Object.hasOwn(messages,code) ? messages[code] : 'Check source access, field names, types and result limits, then retry.');
      }
    } finally {
      if (!signal.aborted) {
        if (!job.current?.candidate) job.current=undefined;
        setBusy('');
      }
    }
  }
  function insert(value:string) {
    fieldRef.current?.insert(value);
  }
  // Completion: every alias and its views, plus the fields of sources inspected in this dialog.
  const namespace=useMemo(()=>sqlNamespace(draft.sources.map(s=>({
    alias:s.alias, ...('sourceWidgetId' in s ? inspected.get(s.sourceWidgetId) : undefined),
  }))),[draft.sources,inspected]);
  const panel=selected !== undefined && selected < draft.sources.length ? selected : undefined;
  const ready=!problem && !!token && !busy;
  const actions=<>
    <span className="bd-sql-busy" role="status">{busy}</span>
    <button type="button" className="bd-button bd-button--ghost" onClick={()=>edit(card.linkedSql ?? initial)}>Revert</button>
    <button type="button" className="bd-button" disabled={!ready} title="Describe the result columns and types without calculating rows" onClick={()=>void run('check')}>Check SQL</button>
    <button type="button" className="bd-button" disabled={!ready} onClick={()=>void run(true)}>Preview</button>
    <button type="button" className="bd-button bd-button--primary" disabled={!ready} onClick={()=>void run(false)}>Apply</button>
  </>;
  const revocable=!!(card.linkedSql || token);
  const content=<>
    <div className="bd-ws-strip bd-sql-strip" role="region" aria-label="Local review">
      <span className={token ? 'bd-ws-chip' : 'bd-ws-chip bd-ws-chip--zoom'}>{token ? 'Enabled locally' : 'Review required'}</span>
      <span className="bd-ws-strip-text">Review SQL and all sources, including hidden input fields.</span>
      {!token && <button type="button" className="bd-button bd-button--primary" disabled={!!problem} onClick={enable}>Enable locally</button>}
      {revocable && <button type="button" className="bd-button bd-button--danger" onClick={()=>runtime.revokeSql(d,id)}>Revoke access</button>}
    </div>
    <div className="bd-sql-shell">
      <aside className="bd-ws-rail" aria-label="Sources">
        <div className="bd-ws-rail-head"><span>Sources</span><span>{draft.sources.length}</span></div>
        {draft.sources.map((s,i)=>{
          const binding=bindings[i];
          const view=binding && !binding.issue && runtime.readView(d,binding.id);
          return <button type="button" key={i} className="bd-ws-card" aria-current={panel===i || undefined}
            data-issue={!binding || binding.issue ? '' : undefined} onClick={()=>setSelected(panel===i?undefined:i)}>
            <span className="bd-ws-card-text">
              <span className="bd-ws-card-name"><span className="bd-sql-alias">{s.alias}</span></span>
              <span className="bd-ws-card-label bd-muted">{binding?.label ?? '—'}</span>
              <span className={!binding || binding.issue ? 'bd-status' : 'bd-status bd-status--online'}>
                {!binding ? s.alias+' missing. Change source to choose a table.'
                  : binding.issue ? s.alias+' · '+binding.issue
                  : view && view.status+' · revision '+view.active?.output+' · '+(view.ready?.completeness.acquiredRowCount ?? '—')+' input rows'}
              </span>
            </span>
          </button>;
        })}
        <button type="button" className="bd-ws-card-new" onClick={()=>{
          let alias='source', n=1;
          while(draft.sources.some(s=>s.alias.toLowerCase()===alias)) alias='source'+(++n);
          edit({...draft,sources:[...draft.sources,{alias,missing:true}]});
          setSelected(draft.sources.length);
        }}>+ Add card</button>
      </aside>
      <div className="bd-ws-editor">
        {panel === undefined ? <p className="bd-sql-empty">Choose a source to see its fields.</p> : (()=>{
          const i=panel, s=draft.sources[i], binding=bindings[i];
          const replace=(next:typeof s)=>edit({...draft,sources:draft.sources.map((b,j)=>i===j?next:b)});
          const view=binding && runtime.readView(d,binding.id);
          return <section className="bd-service" aria-label={'Source '+s.alias}>
            <div className="bd-sql-binding">
              <div className="bd-field"><label htmlFor="sql-alias">Alias</label>
                <input id="sql-alias" className="bd-input bd-sql-alias-input" aria-label={'Alias '+(i+1)} value={s.alias}
                  onChange={e=>replace({...s,alias:e.target.value})}/></div>
              <div className="bd-field"><label htmlFor="sql-source">Card</label>
                <select id="sql-source" className="bd-input" aria-label={'Change source '+(i+1)} value={binding?.id??''}
                  onChange={e=>replace({alias:s.alias,sourceWidgetId:e.target.value})}>
                  <option disabled value="">Choose tab / table</option>
                  {choices.map(c=>{
                    const used=bindings.some((b,j)=>i!==j && b?.id===c.id);
                    return <option key={c.id} value={c.id} disabled={!!c.issue || used}>{c.label}{used?' · Already bound':c.issue?' · '+c.issue:''}</option>;
                  })}
                </select></div>
              <button type="button" className="bd-button bd-button--danger" aria-label={'Remove '+s.alias} onClick={()=>{
                edit({...draft,sources:draft.sources.filter((_,j)=>i!==j)});
                setSelected(undefined);
              }}>Remove</button>
            </div>
            {binding && !binding.issue &&
              <SourceSchema key={JSON.stringify([binding.id,view && view.active])} d={d} id={binding.id} alias={s.alias} insert={insert}
                onFields={fields=>setInspected(old=>new Map(old).set(binding.id,fields))}/>}
          </section>;
        })()}
        <div className="bd-field">
          <div className="bd-sql-label"><span id="sql-label">SQL</span>
            <span className="bd-muted">One read-only SELECT · 32 MiB in · 100,000 rows out · 10 s</span></div>
          <SqlField ref={fieldRef} focusOnMount value={draft.sql} onChange={sql=>edit({...draft,sql})}
            onRun={kind=>void run(kind==='check'?'check':true)} namespace={namespace}
            unknownAlias={unknownAlias} invalid={invalidSql}/>
        </div>
        {(problem || error) && <p role="alert" className="bd-notice bd-notice--error">{problem || error}</p>}
        {preview?.isCurrent() && (checked
          ? <Description data={preview.dataset}/>
          : <Preview data={preview.dataset}/>)}
      </div>
    </div>
    {footer && createPortal(actions,footer)}
  </>;
  return content;
}
