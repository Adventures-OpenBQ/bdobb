// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type {AcquisitionPolicy,AcquisitionPolicySummary} from '../../lib/temporal/generated';
import {useEffect,useMemo,useState} from 'react';
import {useModalDialog} from '../../hooks/useModalDialog';
import {DialogShell} from './DialogShell';
import {useSharedQueryLibraryStore} from '../../stores/sharedQueryLibraryStore';
import {useBackendsStore} from '../../stores/backendsStore';
import {createTemporalClient} from '../../lib/temporal/client';
import {parseContract,parseExport,type ParameterSpec,type QueryDefinition} from '../../lib/temporal/contracts';
import {acceptsExpression,defaultParams,paramText,parseParamText,previewParam} from '../../lib/temporal/params';
import {layoutFromTable,savedLayout,tableDefinitionFromLayout,withLayout} from '../../lib/temporal/presentation';
import type {TableDefinition} from '../../lib/tableExecution/types';
import {parseQueryBinding,type QueryBinding} from '../../lib/temporal/bindings';
import {temporalScope} from '../../lib/temporal/security';
import {TEMPORAL_MODE_LABELS,basisLabel} from '../../lib/temporal/labels';
import {pickImportFile} from '../../lib/pickImportFile';
import {saveTextFile} from '../../lib/saveTextFile';
const TYPE_LABELS:Record<ParameterSpec['type'],string>={string:'Text',integer:'Whole number',number:'Number',boolean:'Yes / no',date:'Date',timestamp:'Timestamp',uuid:'UUID'};
const PLACEHOLDERS:Partial<Record<ParameterSpec['type'],string>>={date:'YYYY-MM-DD or T-1bd',timestamp:'2026-10-16T16:00:00-04:00 or T-1h',uuid:'00000000-0000-0000-0000-000000000000'};
/** One field per declared parameter. Date and timestamp fields take v5 relative expressions, resolved at run time. */
export function ParamField({spec,value,onChange}:{spec:ParameterSpec;value:string|boolean;onChange:(v:string|boolean)=>void}){
 const id=`bd-query-param-${spec.name}`;
 if(spec.type==='boolean')return <div className="bd-query-param"><label className="bd-query-param-head" htmlFor={id}><span className="bd-query-param-name">{spec.name}</span><span className="bd-badge">{TYPE_LABELS.boolean}</span></label><select id={id} className="bd-input" aria-label={`Parameter ${spec.name}`} value={paramText(value)} onChange={e=>onChange(e.target.value)}><option value="">{spec.nullable?'Null':!spec.required?'Use default':'Choose yes or no'}</option><option value="true">Yes</option><option value="false">No</option></select></div>;
 const text=String(value);const parsed=parseParamText(spec,text);const preview=parsed.ok?previewParam(spec,parsed.value):null;
 return <div className="bd-query-param"><label className="bd-query-param-head" htmlFor={id}><span className="bd-query-param-name">{spec.name}{spec.required?<span aria-hidden="true"> *</span>:null}</span><span className="bd-badge">{TYPE_LABELS[spec.type]}</span>{spec.nullable?<span className="bd-muted">blank = null</span>:null}</label>
  <input id={id} className="bd-input" aria-label={`Parameter ${spec.name}`} aria-invalid={!parsed.ok||undefined} inputMode={spec.type==='integer'||spec.type==='number'?'decimal':undefined} placeholder={PLACEHOLDERS[spec.type]} value={text} onChange={e=>onChange(e.target.value)}/>
  {!parsed.ok&&text!==''?<span className="bd-query-param-hint bd-query-param-hint--error">{parsed.error}</span>:preview?<span className="bd-query-param-hint">Resolves to {preview} now · frozen into the receipt at run time</span>:acceptsExpression(spec)?<span className="bd-query-param-hint bd-muted">Fixed value, or a relative date resolved each run</span>:null}
 </div>;
}
export function QueryLibraryDialog({backendId,onClose,onBind,onFeed,readOnly=false,currentTable}:{backendId:string;onClose:()=>void;onBind:(binding:QueryBinding,layout?:TableDefinition)=>Promise<void>;/** Spec 2026-11-13 G4: offers "Open as table and feed a symbol group"; called after the bind and close. */onFeed?:()=>void;readOnly?:boolean;/** The widget's current table, offered for "Save pivot with query". */currentTable?:{definition?:TableDefinition;queryId?:string}}){
 const dialogRef=useModalDialog(onClose);const library=useSharedQueryLibraryStore();
 const backend=useBackendsStore(s=>s.backends.find(b=>b.id===backendId));const service=useBackendsStore(s=>s.services[backendId]);const status=useBackendsStore(s=>s.statuses[backendId]);
 const discovering=!!backend&&(status??'unknown')==='unknown';
 const client=useMemo(()=>backend&&service==='TemporalDB'?createTemporalClient(backend):null,[backend,service]);
 const [search,setSearch]=useState(''),[selected,setSelected]=useState<QueryDefinition>(),[latest,setLatest]=useState(false),[params,setParams]=useState<Record<string,string|boolean>>({}),[applyLayout,setApplyLayout]=useState(true),[description,setDescription]=useState(''),[execution,setExecution]=useState(''),[editor,setEditor]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [showPolicies,setShowPolicies]=useState(false),[policies,setPolicies]=useState<AcquisitionPolicySummary[]>([]),[policyId,setPolicyId]=useState(''),[policy,setPolicy]=useState<AcquisitionPolicy>(),[policyError,setPolicyError]=useState('');
 useEffect(()=>{setShowPolicies(false);setPolicies([]);setPolicyId('');setPolicy(undefined);setPolicyError('');},[client,backendId,library.scope]);
 useEffect(()=>{
  if(!showPolicies||!client)return;const abort=new AbortController();
  void client.policies(abort.signal).then(items=>{if(!abort.signal.aborted)setPolicies(items);}).catch(e=>{if(!abort.signal.aborted)setPolicyError(e instanceof Error?e.message:'Policies unavailable');});
  return()=>abort.abort();
 },[client,showPolicies]);
 useEffect(()=>{
  setPolicy(undefined);setPolicyError('');if(!client||!policyId)return;
  const summary=policies.find(p=>p.policy_id===policyId&&p.enabled);if(!summary)return;
  const abort=new AbortController();void client.policy(policyId,summary.revision,abort.signal).then(item=>{if(!abort.signal.aborted){if(item.policy_id!==policyId||item.revision!==summary.revision||!item.enabled)throw Error('Policy changed; reload policies');setPolicy(item);}}).catch(e=>{if(!abort.signal.aborted)setPolicyError(e instanceof Error?e.message:'Policy unavailable');});return()=>abort.abort();
 },[client,policyId,policies]);
 useEffect(()=>{if(library.scope===null){setSelected(undefined);setEditor('');setParams({});setDescription('');setNotice('');}},[library.scope]);
 const reload=()=>client?library.load(temporalScope(backendId),client):Promise.resolve();
 // eslint-disable-next-line react-hooks/exhaustive-deps -- store actions are stable; connection config scopes this load
 useEffect(()=>{void reload();},[client,backendId]);
 const action=async(work:()=>Promise<unknown>)=>{setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'Query request failed');}finally{setBusy(false);}};
 const select=(q:QueryDefinition)=>{setSelected(q);setPolicyId('');setPolicy(undefined);setLatest(false);const d=defaultParams(q.parameters);setParams(Object.fromEntries(q.parameters.map(p=>[p.name,paramText(d[p.name])])));setApplyLayout(true);setDescription(q.description??'');setEditor(JSON.stringify(q,null,2));};
 const bindingParams=(q:QueryDefinition)=>{const out:Record<string,unknown>={};const errors:string[]=[];for(const spec of q.parameters){const raw=params[spec.name]??'';const r=parseParamText(spec,String(raw));if(!r.ok)errors.push(r.error);else if(!('omit' in r&&r.omit))out[spec.name]=r.value;}if(errors.length)throw Error(errors.join('; '));return out;};
 const layout=selected?savedLayout(selected):null;
 const ownLayout=currentTable?.queryId&&selected?.query_id===currentTable.queryId?layoutFromTable(currentTable.definition):null;
 // Blank omits the key: a server built before `description` refuses unknown fields, even null.
 const withDescription=(q:QueryDefinition):QueryDefinition=>{const {description:_old,...rest}=q;const text=description.trim();return text?{...rest,description:text}:rest;};
 const disabled=busy||readOnly||!client;
 const acquisition=policy?{version:1 as const,policyId:policy.policy_id,policyRevision:policy.revision}:undefined;
 /** Open as table widget; `feed` then hands the bound table to Feed symbol group (spec 2026-11-13 G4). */
 const openSelected=async(feed:boolean)=>{if(!selected)return;const binding=parseQueryBinding({kind:'query',queryId:selected.query_id,revisionPolicy:latest?'latest':'fixed',...(latest?{}:{revision:selected.revision}),params:bindingParams(selected),context:selected.temporal,...(acquisition?{acquisition}:{})});await onBind(binding,layout&&applyLayout?tableDefinitionFromLayout(layout):undefined);onClose();if(feed)onFeed?.();};
 return <DialogShell dialogRef={dialogRef} modifier="bd-dialog--query-library" ariaLabel="Query library" title="Query library" eyebrow="TemporalDB" subtitle="Shared definitions · revisions are fixed unless you opt in to latest" onClose={onClose} footerActions={<button className="bd-button" onClick={onClose}>Done</button>}>
  {!client?<p className={discovering?"bd-notice":"bd-notice bd-notice--error"} role={discovering?"status":"alert"}>{discovering?"Waiting for backend discovery or startup credentials…":"TemporalDB source unavailable. Reconnect the original service."}</p>:null}
  <div className="bd-query-tools"><input className="bd-input" type="search" aria-label="Search queries" placeholder="Search saved queries…" value={search} onChange={e=>setSearch(e.target.value)}/><button className="bd-button" disabled={busy||!client} onClick={()=>void action(reload)}>Reload library</button><button className="bd-button" disabled={disabled} onClick={()=>void action(async()=>{const file=await pickImportFile('TemporalDB query library');if(!file)return;if('refusal' in file)throw Error(file.refusal);const data=parseExport(JSON.parse(file.text));const report=await library.importEntries(client!,data.entries);setNotice(report.entries.map(e=>`${e.index+1}: ${e.status}${e.reason?' — '+e.reason:''}`).join('; '));await saveTextFile('temporaldb-import-report.json','Import report',JSON.stringify({report,original:await client!.exportImport(report.import_id)},null,2));await reload();})}>Import queries</button></div>
  {library.status==='loading'?<p className="bd-notice" role="status">Loading shared queries…</p>:null}
  {library.error?<p className="bd-notice bd-notice--error" role="alert">{library.error}</p>:null}
  {library.stale?<p className="bd-notice bd-notice--warning" role="status">Stale library. Reload before using these definitions.</p>:null}
  {error?<p className="bd-notice bd-notice--error" role="alert">{error}</p>:null}{notice?<p className="bd-notice" role="status">{notice}</p>:null}
  <div className="bd-query-list">{library.entries.filter(q=>`${q.title} ${q.description??''}`.toLowerCase().includes(search.toLowerCase())).map(q=><article className={`bd-list-row bd-query-row${selected?.query_id===q.query_id?' bd-query-row--selected':''}`} aria-label={q.title} key={q.query_id}><div className="bd-row-copy"><h3 className="bd-row-title">{q.title}</h3>{q.description?<p className="bd-muted bd-query-description">{q.description}</p>:null}<div className="bd-query-meta"><span className="bd-badge">{q.kind==='sql'?'SQL':'Dataset'}</span><span className="bd-badge">Revision {q.revision}</span><span className="bd-badge">{TEMPORAL_MODE_LABELS[q.temporal.mode]??q.temporal.mode}</span><span className="bd-badge">{basisLabel(q.temporal.knowledge_basis)}</span>{savedLayout(q)?<span className="bd-badge bd-badge--accent">Pivot saved</span>:null}</div></div><div className="bd-actions"><button className="bd-button" aria-label={`Export ${q.title}`} disabled={busy||!client} onClick={()=>void action(async()=>{await saveTextFile('temporaldb-query.json','TemporalDB query',JSON.stringify(await library.exportQuery(client!,q.query_id,q.revision),null,2));})}>Export</button><button className="bd-button bd-button--primary" aria-label={`Select ${q.title}`} aria-pressed={selected?.query_id===q.query_id} disabled={disabled||library.stale} onClick={()=>select(q)}>Select</button></div></article>)}{library.status==='ready'&&!library.entries.length?<p className="bd-empty">No shared queries yet. Create one under Create or revise definition.</p>:null}</div>
  {selected?<fieldset className="bd-query-selected"><legend>{selected.title} · revision {selected.revision}</legend><label><input type="checkbox" checked={latest} onChange={e=>setLatest(e.target.checked)}/>Follow latest revision (explicit opt in)</label>{selected.parameters.length?<div className="bd-query-params" role="group" aria-label="Query parameters">{selected.parameters.map(spec=><ParamField key={spec.name} spec={spec} value={params[spec.name]??''} onChange={v=>setParams(p=>({...p,[spec.name]:v}))}/>)}</div>:<p className="bd-muted">This query takes no parameters.</p>}
   <div className="bd-query-acquisition"><p className="bd-muted">{policy?`Automatic acquisition · ${policy.title} · revision ${policy.revision}`:'Cache-only: reads retained data without provider requests.'}</p>
    {selected.temporal.mode==='current_corrected'?<><button className="bd-button" disabled={disabled} onClick={()=>setShowPolicies(true)}>Choose acquisition policy</button>{showPolicies?<label>Acquisition policy<select className="bd-input" aria-label="Acquisition policy" value={policyId} disabled={disabled} onChange={e=>{setPolicy(undefined);setPolicyId(e.target.value);}}><option value="">Cache-only</option>{policies.filter(p=>p.enabled).map(p=><option key={p.policy_id} value={p.policy_id}>{p.title} · revision {p.revision}</option>)}</select></label>:null}</>:<p className="bd-muted">Historical modes use retained data.</p>}
    {policy?<details open><summary>Saved policy assumptions</summary><p>{policy.limits?.max_requests} requests · {policy.limits?.max_bytes} bytes · {policy.limits?.timeout_seconds} seconds</p><pre>{JSON.stringify({sources:policy.sources,mappings:policy.mappings,limits:policy.limits},null,2)}</pre></details>:null}
    {policyError?<p role="alert">{policyError}</p>:null}
   </div>
   {layout?<label><input type="checkbox" checked={applyLayout} onChange={e=>setApplyLayout(e.target.checked)}/>Apply the pivot layout saved with this query</label>:null}
   <div className="bd-actions"><button className="bd-button bd-button--primary" disabled={disabled||library.stale||!!policyId&&!policy} onClick={()=>void action(()=>openSelected(false))}>Open as table widget</button>
   {onFeed?<button className="bd-button" disabled={disabled||library.stale||!!policyId&&!policy} onClick={()=>void action(()=>openSelected(true))}>Open as table and feed a symbol group</button>:null}
   {ownLayout?<button className="bd-button" title="Saves this widget's pivot rows, columns, values and column order as a new revision. Widths, sorting and filters stay yours." disabled={disabled||library.stale} onClick={()=>void action(async()=>{const current=await client!.get(selected.query_id,selected.revision);const saved=await library.save(client!,withLayout(current,ownLayout),current.revision);setSelected(saved);setEditor(JSON.stringify(saved,null,2));const binding=parseQueryBinding({kind:'query',queryId:saved.query_id,revisionPolicy:latest?'latest':'fixed',...(latest?{}:{revision:saved.revision}),params:bindingParams(saved),context:saved.temporal});await onBind(binding);setNotice(`Pivot saved with ${saved.title} as revision ${saved.revision}. This widget now uses revision ${saved.revision}.`);})}>Save pivot with query</button>:null}</div></fieldset>:null}
  <fieldset className="bd-query-pinned"><legend>Pinned execution</legend><label>Execution ID <input className="bd-input" aria-label="Execution ID" value={execution} onChange={e=>setExecution(e.target.value)}/></label><button className="bd-button" disabled={disabled} onClick={()=>void action(async()=>{await onBind(parseQueryBinding({kind:'execution',executionId:execution}));onClose();})}>Open pinned execution</button></fieldset>
  <details className="bd-query-editor"><summary>Create or revise definition</summary><label>Description<input className="bd-input" aria-label="Query description" maxLength={2000} placeholder="What this query answers, shown in the library" value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Definition (TemporalDB v1 JSON)<textarea className="bd-input" aria-label="Query definition" rows={12} value={editor} onChange={e=>setEditor(e.target.value)}/></label><div className="bd-actions"><button className="bd-button" disabled={disabled} onClick={()=>void action(async()=>{const q=parseContract('QueryDefinition',JSON.parse(editor));const saved=await library.save(client!,withDescription(q));select(saved);})}>Save new query</button><button className="bd-button" disabled={disabled||!selected} onClick={()=>void action(async()=>{const q=parseContract('QueryDefinition',JSON.parse(editor));const saved=await library.save(client!,withDescription({...q,query_id:selected!.query_id}),selected!.revision);select(saved);})}>Save new revision</button></div></details>
 </DialogShell>;
}
