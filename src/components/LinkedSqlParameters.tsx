// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useSyncExternalStore, useCallback, useEffect, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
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
function SourceSchema({ d, id, alias, insert }: {
  d:string; id:string; alias:string; insert:(value:string)=>void;
}) {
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
      setSchema({
        input: input.columns, presented: presented.columns, names:namesFor(input.columns,true),
        base:input.rows.length, filtered:flags.filtered.reduce((a,b)=>a+b,0),
        selected:flags.selected.reduce((a,b)=>a+b,0), shown:presented.rows.length,
        asOf:input.freshness.lastSuccessAt,
      });
    }).catch(()=>{ if (!signal.aborted) setError(true); });
    return ()=>controller.abort();
  },[d,id,view.active]);
  if (error) return <p>Snapshot unavailable. Refresh the source and reopen Schema.</p>;
  if (!schema) return <p>Inspecting source…</p>;
  const fields = (columns:DatasetColumn[], base:boolean) => columns.map(c=>{
    const name = base ? schema.names.get(c.id)! : c.id;
    const hidden = base && (view.definition.table.hidden?.includes(c.id) || !schema.presented.some(p=>p.id===c.id));
    return <button type="button" key={c.id} onClick={()=>insert(quote(name))}>
      {c.label !== c.id && c.label + ' · '}{c.id}{name !== c.id && ' → '+name} · {c.dtype}{hidden && ' (hidden from presentation)'}
    </button>;
  });
  return <>
    <div className="sql-line">
      {([['',schema.base],['filtered',schema.filtered],['selected',schema.selected],['presented',schema.shown]] as const)
        .map(([suffix,count])=><button type="button" key={suffix} onClick={()=>insert(quote(alias)+(suffix?'.'+suffix:''))}>
          {suffix || 'base'} · {count}
        </button>)}
      {schema.asOf ? new Date(schema.asOf).toLocaleString() : 'Current revision '+view.active?.output}
    </div>
    <strong>Input · base, filtered and selected</strong>
    <div className="sql-line">{fields(schema.input,true)}
      {['_row_id','_filtered','_selected'].map(id=><button type="button" key={id} onClick={()=>insert(quote(id))}>{id}</button>)}
    </div>
    <strong>Presented</strong>
    <div className="sql-line">{fields(schema.presented,false)}</div>
  </>;
}

function Description({data}:{data:WidgetDataset}) {
  return <div className="sql-results">
    <p role="status">SQL check passed. Output columns: {data.columns.length}. Preview to test the data.</p>
    <table>
      <caption>DESCRIBE result</caption>
      <thead><tr><th scope="col">Column</th><th scope="col">DuckDB type</th></tr></thead>
      <tbody>{data.columns.map(column=><tr key={column.id}>
        <td>{column.label}</td><td>{String(column.metadata?.duckdbType ?? 'Unknown')}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Preview({data}:{data:WidgetDataset}) {
  const rows = data.rows.slice(0,100);
  const total = data.completeness.totalRowCount ?? data.rows.length;
  return <div className="sql-results"><table>
    <caption>Preview · {rows.length} rows{data.rows.length > rows.length || total > rows.length || data.completeness.kind === 'sample' ? ' · truncated to 100 rows' : ''}</caption>
    <thead><tr>{data.columns.map(c=><th scope="col" key={c.id}>{c.label}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.id}>{data.columns.map(c=><td key={c.id}>{String(r.values[c.id] ?? 'NULL')}</td>)}</tr>)}</tbody>
  </table></div>;
}

function Expanded({close,children}:{close:()=>void; children:React.ReactNode}) {
  const ref = useModalDialog(close);
  return <dialog ref={ref} aria-label="Linked SQL table" className="sql-dialog">{children}</dialog>;
}

export function LinkedSqlParameters({dashboardId,cardId,viewer}:Props):React.ReactElement {
  const dashboard = useDashboardStore(s=>s.dashboards.find(d=>d.id===dashboardId));
  const readOnly = useDashboardStore(s=>s.viewer);
  const card = dashboard?.tabs.flatMap(t=>t.cards).find(c=>c.id===cardId);
  if (!dashboard || !card || viewer || readOnly) return <p>SQL editing requires an editor.</p>;
  if (!sqlAvailable()) return <p>Local SQL is unavailable on this platform. Use a supported web browser.</p>;
  return <Editor key={JSON.stringify([dashboardId,cardId,card.linkedSql])} dashboard={dashboard} card={card}/>;
}

const duplicateOutput = 'Duplicate output names. Use AS to give each result column a unique name.';

function Editor({dashboard,card}:{dashboard:Dashboard;card:DashboardCard}) {
  const d=dashboard.id, id=card.id;
  const [initial] = useState<SqlDefinition>(()=>{
    const sourceWidgetId=sqlPrebinding(card);
    return card.linkedSql ?? {version:1,sources:sourceWidgetId?[{alias:'source',sourceWidgetId}]:[],sql:'SELECT * FROM source.presented'};
  });
  const [draft,setDraft] = useState(initial);
  const [expanded,setExpanded] = useState(false);
  const [schema,setSchema] = useState<string>();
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
  const text = useRef<HTMLTextAreaElement>(null);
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
      setSchema(undefined);
    });
    return ()=>{unsubscribe(); revoke(); stop();};
  },[d,id,stop,cancel]);

  const choices=dashboard.tabs.flatMap(tab=>tab.cards.filter(c=>c.id!==id).map(c=>({
    id:c.id, label:tab.name+' / '+(c.title || c.widgetId)+' · '+c.id, issue:sourceIssue(dashboard,id,c),
  })));
  const bindings=draft.sources.map(s=>'sourceWidgetId' in s ? choices.find(c=>c.id===s.sourceWidgetId) : undefined);
  let problem='';
  if (!bindings.length) problem='Add a table to begin.';
  else if (bindings.some(b=>!b || b.issue)) problem='Repair unavailable sources before running SQL.';
  else try { checkSql(draft); } catch (e) {
    if (e instanceof UnknownRelation) problem='Unknown source “'+e.alias+'”. Update the SQL or add this alias.';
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
      } else await runtime.applySql(d,id,draft,signal);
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
    const field=text.current!;
    const start=field.selectionStart;
    edit({...draft,sql:draft.sql.slice(0,start)+value+draft.sql.slice(field.selectionEnd)});
    field.focus();
    requestAnimationFrame(()=>field.setSelectionRange(start+value.length,start+value.length));
  }
  const content=<div className="sql-editor">
    <div className="sql-line">
      <strong>Sources</strong>
      <button type="button" className="bd-button" onClick={()=>{
        let alias='source', n=1;
        while(draft.sources.some(s=>s.alias.toLowerCase()===alias)) alias='source'+(++n);
        edit({...draft,sources:[...draft.sources,{alias,missing:true}]});
      }}>+ Add card</button>
      <button type="button" className="bd-button sql-expand" onClick={()=>setExpanded(!expanded)}>{expanded?'Collapse':'Expand editor'}</button>
    </div>
    {draft.sources.map((s,i)=>{
      const selected=bindings[i];
      const selectedId=selected?.id;
      const replace=(binding:typeof s)=>edit({...draft,sources:draft.sources.map((b,j)=>i===j?binding:b)});
      const view=selectedId && runtime.readView(d,selectedId);
      return <div className="sql-source" key={i}>
        <div className="sql-line">
          <input aria-label={'Alias '+(i+1)} value={s.alias} onChange={e=>replace({...s,alias:e.target.value})}/>
          <select aria-label={'Change source '+(i+1)} value={selectedId??''} onChange={e=>replace({alias:s.alias,sourceWidgetId:e.target.value})}>
            <option disabled value="">Choose tab / table</option>
            {choices.map(c=>{
              const used=bindings.some((b,j)=>i!==j && b?.id===c.id);
              return <option key={c.id} value={c.id} disabled={!!c.issue || used}>{c.label}{used?' · Already bound':c.issue?' · '+c.issue:''}</option>;
            })}
          </select>
          <button type="button" disabled={!selected || !!selected.issue} aria-expanded={!!selected && schema===selectedId}
            onClick={()=>setSchema(schema===selectedId?undefined:selectedId)}>Schema</button>
          <button type="button" aria-label={'Remove '+s.alias} onClick={()=>edit({...draft,sources:draft.sources.filter((_,j)=>i!==j)})}>Remove</button>
        </div>
        {!selected ? <span>{s.alias} missing. Change source to choose a table.</span>
          : selected.issue ? <span>{s.alias} · {selected.issue}</span>
          : view && <span>{view.status} · revision {view.active?.output} · {view.ready?.completeness.acquiredRowCount ?? '—'} input rows</span>}
        {selected && !selected.issue && schema===selected.id &&
          <SourceSchema key={JSON.stringify([selected.id,view && view.active])} d={d} id={selected.id} alias={s.alias} insert={insert}/>}
      </div>;
    })}
    <label>SQL<textarea aria-label="SQL" ref={text} rows={expanded?12:5} spellCheck={false} value={draft.sql}
      onChange={e=>edit({...draft,sql:e.target.value})}/></label>
    <p>Review SQL and all sources, including hidden input fields. Workspace sync and exports include SQL literals. Keep secrets out of queries.</p>
    {(problem || error) && <p role="alert">{problem || error}</p>}
    <div className="sql-line">
      <button type="button" className="bd-button" disabled={!!problem || !!token} onClick={enable}>Enable locally</button>
      <button type="button" className="bd-button" disabled={!!problem || !token || !!busy} title="Describe the result columns and types without calculating rows" onClick={()=>void run('check')}>Check SQL</button>
      <button type="button" className="bd-button" disabled={!!problem || !token || !!busy} onClick={()=>void run(true)}>Preview</button>
      <button type="button" className="bd-button" onClick={()=>edit(card.linkedSql ?? initial)}>Revert</button>
      <button type="button" className="bd-button bd-button--primary" disabled={!!problem || !token || !!busy} onClick={()=>void run(false)}>Apply</button>
      {(card.linkedSql || token) && <button type="button" onClick={()=>runtime.revokeSql(d,id)}>Revoke access</button>}
      <span role="status">{busy || (token?'Enabled locally':'')}</span>
    </div>
    {preview?.isCurrent() && (checked
      ? <Description data={preview.dataset}/>
      : <Preview data={preview.dataset}/>)}
  </div>;
  return expanded ? <Expanded close={()=>setExpanded(false)}>{content}</Expanded> : content;
}
