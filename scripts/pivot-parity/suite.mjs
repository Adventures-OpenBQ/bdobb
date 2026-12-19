// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { invoke } from '@tauri-apps/api/core';
import { input } from '../../src/lib/tableExecution/fixtures';
import { createTableProvider, resolveTableEngine } from '../../src/lib/tableExecution/rust/providerFactory';
import { collectPresentedExport, collectSourceExport, toCsv, toJsonRows } from '../../src/lib/export';
import { createTableExecutionStore } from '../../src/stores/tableExecutionStore';

const results = [];
const signal = new AbortController().signal;
const none = {kind: 'none'};
let current = 'startup', abortNext;
const events = [];
globalThis.Worker = class extends globalThis.Worker {
  constructor(url, options) {
    super(url, options);
    this.addEventListener('message', ({data}) => {
      if (data.kind === 'nativeAggregate') {
        events.push({ request: data.operation, bytes: data.bytes?.byteLength ?? 0 });
        if (abortNext) {
          const target = abortNext;
          abortNext = undefined;
          queueMicrotask(() => target.abort());
        }
      }
      if (data.kind === 'qaConsumed') events.push(data);
    });
  }
};
const encode = data => JSON.stringify(data, (_, value) =>
  typeof value === 'bigint' ? {exactInteger: value.toString()} : value);
function check(ok, detail) {
  if (!ok) throw Error(encode({current, detail}));
}
function equal(actual, expected, label) {
  const a = encode(actual), b = encode(expected);
  if (a === b) return;
  let i = 0;
  while (a[i] === b[i]) i++;
  throw Error(encode({current, label, i, actual: a.slice(Math.max(i-60,0), i+120),
    expected: b.slice(Math.max(i-60,0), i+120)}));
}
async function emptyRegistry() {
  for (let i = 0; i < 100; i++) {
    if (await invoke('live') === 0) return;
    await new Promise(r => setTimeout(r, 20));
  }
  throw Error('Native registration retained');
}
const definition = (op = 'sum', extra = {}) => ({
  table: {pivot: {enabled: true, grouping: ['region'], split: [], aggregationFns: {revenue: op}, ...extra}},
  search: '',
});
const dataset = (entries) => ({ ...structuredClone(input),
  rows: entries.map(([region, revenue], i) => ({id:'r'+i, values:{
    region, revenue, team: ['one','two'][i%2], date: '2026-01-0'+(1+Math.floor(i/2)),
  }})),
});
const base = [['Z',9],['A',-4],['Z',-12],['東京',7],['A',5],['東京',8],['B',0]];
const data = dataset(base);
function formula(divisor) {
  const literal = value => ({kind:'literal', value});
  const sum = {kind:'reference',target:'measure',id:'sum'};
  const binary = (operator, left, right) => ({kind:'binary',operator,left,right});
  return { table:{},search:'',analytical:{
    schemaVersion:1, params:{promotePage:true, filters:[]},enabled:true,
    categories:[{id:'regionCategory',name:'Region',sourceFieldId:'region',transform:'native'}],
    measures:[{id:'sum', sourceFieldId:'revenue',aggregation:'sum'}],
    formulas:[{id:'branch',name:'Branch',scope:'aggregate',expression:'',ast:{
      kind:'call', function:'IF', args:[binary('>',sum,literal(0)),binary('/',sum,literal(divisor)),literal(-1)],
    }}],
    layout:{rows:['regionCategory'], columns:[], values:['sum','branch']},
    checklists:[], resultFilters:[], subtotals:{grandTotal:true,groups:true},
  }};
}

// Ignore only per-request correlation IDs. Compare order, identities, metadata,
// diagnostics, selections and values, including the final partial page.
function body(response) {
  const copy = {...response};
  delete copy.requestId;
  return copy;
}
async function snapshot(worker, rev, ready) {
  const pages = [], rows = [];
  async function walk(groupPath, count) {
    const offsets = Array.from({length:Math.max(1,Math.ceil(count/2))},(_,i)=>i*2);
    for (const offset of offsets.reverse()) {
      const page = await worker.rows(rev,{groupPath,offset,limit:2},signal);
      equal(page.siblingCount,count,'siblings');
      equal(page.rows.length,Math.min(2,count-offset),'page size');
      pages.push(body(page));
      if (!groupPath.length) rows.unshift(...page.rows);
      for (const g of page.groups) if (g.childCount) await walk(g.path,g.childCount);
    }
  }
  await walk([],ready.topLevelCount);
  const totals = body(await worker.totals(rev,signal));
  const summary = body(await worker.selection(rev,{kind:'summary'},rows.map(r=>r.id),signal));
  const raw = await collectSourceExport(worker,rev,signal);
  const all = await collectPresentedExport(worker,rev,signal);
  const selected = await collectPresentedExport(worker,rev,signal,false);
  const formats = ({rows,columns}) => [toCsv(rows,columns),toJsonRows(rows,columns)];
  return {ready:body(ready),pages,rows,totals,summary,raw,all,selected,
    allFormats:formats(all),selectedFormats:formats(selected)};
}
let version = 0, inputId = 0;
const pair = ['typescript','polars'].map(engine=>createTableProvider('parity',engine));
async function replace(source) {
  inputId++;
  for (const w of pair) await w.registerInput(source,inputId,signal);
}
async function compare(name, def, route, selection=none) {
  current=name;
  const rev={widgetId:'parity',input:inputId,model:++version,output:version};
  events.length=0;
  const snapshots=[];
  for (const w of pair) {
    const ready=await w.applyModel(def,selection,rev,signal);
    snapshots.push(await snapshot(w,rev,ready));
    if (w===pair[0]) equal(events,[],'reference must be TypeScript');
  }
  const [ref,actual]=snapshots;
  equal(actual,ref,'worker parity');
  const requests=events.filter(e=>e.request);
  const used=events.filter(e=>e.kind==='qaConsumed');
  equal(requests.length,route==='native'?1:0,'native requests');
  if (route==='fallback') equal(used,[],'native values used');
  else {
    check(used.length>0,'no native values consumed');
    equal(used.map(e=>e.operation),ref.rows.map(()=>def.table.pivot.aggregationFns.revenue),'operation');
    const ordered=values=>values.sort((a,b)=>a-b);
    equal(ordered(used.map(e=>e.aggregate)),ordered(ref.rows.map(r=>r.values.revenue)),'native groups');
  }
  results.push({name,route,registration:requests[0]?.bytes??0,groups:used.length,
    pages:ref.pages.length,raw:ref.raw.rows.length,full:ref.all.rows.length,
    selected:ref.selected.rows.length,totals:ref.totals.values});
  return ref;
}

async function matrix() {
  await replace(data);
  const sum=await compare('sum',definition(),'native');
  equal(sum.totals.values.revenue,13,'grand total');
  const id=sum.rows[0].id;
  const explicit=await compare('select group',definition(),'cached',{kind:'explicit',ids:[id]});
  equal(explicit.selected.rows.length,1,'only selected group');
  const excluded=await compare('exclude group',definition(),'cached',{kind:'allMatching',excludedIds:[id]});
  equal(excluded.selected.rows.length,3,'all except one');
  for (const op of ['min','max']) await compare(op,definition(op),'native');
  const sorted=definition();
  sorted.table.sorting=[{id:'revenue',desc:true}];
  const order=await compare('sorted',sorted,'native');
  equal(order.rows.map(r=>r.values.revenue),[15,1,0,-3],'descending');
  for (const op of ['median','uniqueCount','mean','count','first','last'])
    await compare(op,definition(op),'fallback');
  await compare('nested',definition('sum',{grouping:['region','team']}),'fallback');
  await compare('split',definition('sum',{split:['team']}),'fallback');
  await compare('search',{...definition(),search:'東京'},'fallback');
  const filtered=definition();
  filtered.table.columnFilters=[{id:'revenue',value:{min:1}}];
  const positive=await compare('filter',filtered,'fallback');
  equal(positive.totals.values.revenue,29,'filtered total');
  for (const divisor of [2,0]) {
    const f=await compare('conditional / '+divisor,formula(divisor),'fallback');
    if (divisor) equal(f.totals.values.branch,6.5,'aggregate formula');
    else check(f.totals.cellErrors?.branch,f.totals);
  }
  for (const [fn, expected] of [['LN', Math.log(13)], ['SQRT', Math.sqrt(13)]]) {
    const model = formula(1);
    model.analytical.formulas[0].ast = {
      kind:'call', function:fn, args:[{kind:'reference', target:'measure', id:'sum'}],
    };
    const result = await compare(fn, model, 'fallback');
    check(Math.abs(result.totals.values.branch - expected) < 1e-12, fn + ' total');
    check(result.rows.some(row => row.cellErrors?.branch), fn + ' negative input');
  }
  for (const bucket of ['week','month','quarter','year']) {
    const dated = definition('sum',{grouping:['date'], buckets:{date:bucket}});
    const result = await compare('date ' + bucket, dated, 'fallback');
    equal(result.totals.values.revenue,13,'bucket total');
  }
  for(const [name,entries] of [
    ['edit',[['Z',99],...base.slice(1)]],
    ['regroup',[['B',9],...base.slice(1)]],
    ['insert',[...base,['new',-7]]],
    ['delete',base.slice(1,-1)],
    ['reverse',base.slice().reverse()],
    ['integer boundaries',[['x',2147483647],['x',2147483647],['y',-2147483648],['y',-2147483648]]],
  ]) {
    await replace(dataset(entries));
    const s=await compare(name,definition(),'native');
    equal(s.totals.values.revenue,entries.reduce((a,b)=>a+b[1],0),'mutation total');
    if(name==='integer boundaries') equal(s.rows.map(r=>r.values.revenue).sort((a,b)=>a-b),
      [-4294967296,4294967294],'wide sums');
  }
  for (const [name,entry] of [['null measure',['Z',null]],['null key',[null,1]],['decimal',['A',1.25]],
    ['wide integer',['B',2147483648]],['empty key',['',3]]]) {
    await replace(dataset([...base,entry]));
    await compare(name,definition(),'fallback');
  }
  await replace(data);
  await compare('restored',definition(),'native');
}

async function edgeCases() {
  current='formula cycle';
  const draft={id:'draft',name:'Comparison',scope:'aggregate',expression:'Comparison'};
  const rev={widgetId:'parity',input:inputId,model:version,output:version};
  const request={definition:formula(2),draft,bindings:[]};
  events.length=0;
  const bind=await Promise.all(pair.map(async w=>body(await w.bindFormula(rev,request,signal))));
  equal(bind[1],bind[0],'cycle diagnostics');
  check(!bind[0].ast && bind[0].bindingDiagnostics.some(d=>d.code==='cycle'),bind[0]);
  equal(events,[],'draft ran native query');

  await replace(dataset([['A',4],['A',-6],['B',13],['B',17]]));
  for(const op of ['first','last']) {
    const tie=await compare('tied dates '+op,definition(op),'fallback');
    equal(tie.rows.map(r=>r.values.revenue),op==='first'?[4,13]:[-6,17],'stable tie');
  }
  const mixed=definition('sum',{aggregationFns:{revenue:'sum',team:'uniqueCount'}});
  await compare('multi measure',mixed,'fallback');

  const keys=['A','a','é','e\u0301','__proto__','constructor','north,west','7','07','東京','"quoted"'];
  const varied=dataset(Array.from({length:143},(_,i)=>[keys[(i*7)%keys.length],(i*1723)%1009-507]));
  for (const row of varied.rows) row.values.date='2026-01-01';
  await replace(varied);
  for(const op of ['sum','min','max']) {
    const ref=await compare('text keys '+op,definition(op),'native');
    equal(ref.rows.length,keys.length,'distinct keys');
    for(const row of ref.rows) {
      const values=varied.rows.filter(r=>r.values.region===row.groupPath[0].value).map(r=>r.values.revenue);
      equal(row.values.revenue,op==='sum'?values.reduce((a,b)=>a+b,0):Math[op](...values),'key membership');
    }
  }
}

async function exactExports() {
  for(const [type,values] of [['int64',[-9223372036854775808n,9007199254740993n,9223372036854775807n]],
    ['uint64',[18446744073709551615n,9007199254740992n,9007199254740993n]]]) {
    const exact=dataset(values.map(v=>['A',v]));
    exact.columns[0].sqlInteger=type;
    exact.provenance.sourceKind='sql';
    await replace(exact);
    const ref=await compare(type+' flat exact export',{table:{sorting:[{id:'revenue',desc:true}]},search:''},'fallback');
    const ordered=values.slice().sort((a,b)=>a>b?-1:1);
    equal(ref.rows.map(r=>r.values.revenue),ordered,'exact order');
    equal(JSON.parse(ref.allFormats[1]).map(row=>row.Revenue),ordered.map(String),'exact JSON');
    for(const v of values) check(ref.allFormats[0].includes(String(v)),'missing exact CSV value');
  }
}

async function cancellation() {
  current='cancel native apply';
  await replace(data);
  events.length=0;
  const controller=new AbortController();
  abortNext=controller;
  const rev={widgetId:'parity',input:inputId,model:++version,output:version};
  const [outcome]=await Promise.allSettled([pair[1].applyModel(definition(),none,rev,controller.signal)]);
  check(outcome.status==='rejected' && outcome.reason.name==='AbortError' && controller.signal.aborted,'abort required');
  check(events.length===1 && events[0].request==='sum','must cancel after request and before consumption');
  await compare('recover cancelled worker',definition('min'),'native');
  const [stale]=await Promise.allSettled([pair[1].totals(rev,signal)]);
  check(stale.status==='rejected' && stale.reason.descriptor?.code==='REVISION_MISMATCH',String(stale.reason));
}

async function linked(engine) {
  current='linked '+engine;
  events.length=0;
  const store=createTableExecutionStore({
    engine,source:()=>({acquire:async()=>({kind:'dataset',dataset:structuredClone(data)})}),
  });
  const root={id:'root',widgetId:'local_table',backendId:'builtin',params:{file:'parity-1218'},
    layout:{x:0,y:0,w:1,h:1}};
  const link=(id,sourceWidgetId)=>({...root,id,linkedSource:{kind:'widget',sourceWidgetId}});
  const release=store.acquireDashboard({id:'d',name:'parity',tabs:[{id:'t',name:'t',cards:[
    root,{...link('pivot','root'),table:definition().table},link('leaf','pivot'),
  ]}]});
  const trace=[];
  try {
    async function read(count) {
      await store.settled('d');
      const pivot=store.readView('d','pivot'),leaf=store.readView('d','leaf');
      check(pivot.status==='ready'&&leaf.status===(count===0?'empty':'ready'),[pivot.status,leaf.status,pivot.error,leaf.error,pivot.selection,pivot.ready?.topLevelCount,leaf.ready?.topLevelCount,trace.length]);
      const source=store.readExecutor('d','pivot'),target=store.readExecutor('d','leaf');
      const selected=await collectPresentedExport(source,pivot.active,signal,false);
      const linkedData=await collectSourceExport(target,leaf.active,signal);
      equal(linkedData.rows.length,count,'linked input');
      equal(selected.rows.length,count,'selected scope');
      equal(linkedData.rows.map(r=>r.values.revenue),selected.rows.map(r=>r.Revenue),'linked values');
      equal(leaf.sourceRevision,pivot.active,'linked revision');
      trace.push([pivot.active,leaf.active,linkedData.rows,selected.rows]);
      return [pivot,source];
    }
    const [view,worker]=await read(4);
    const first=await worker.rows(view.active,{groupPath:[],limit:1,offset:0},signal);
    const id=first.rows[0].id;
    const all=await worker.selection(view.active,{kind:'all'},[id],signal);
    equal(all.selectedCount,4,'offscreen selection');
    store.updateDefinition('d','pivot',definition(),all.selection);
    const [selected]=await read(4);
    const except=await worker.selection(selected.active,{kind:'toggle',rowId:id},[id],signal);
    equal(except.selection,{kind:'allMatching',excludedIds:[id]},'group exclusion');
    store.updateDefinition('d','pivot',definition(),except.selection);
    await read(3);
    store.updateDefinition('d','pivot',definition(),{kind:'explicit',ids:[id]});
    await read(1);
    const group=first.rows[0].groupPath[0].value;
    const other=data.rows.find(row=>row.values.region!==group);
    store.updateDefinition('d','root',{table:{},search:''},{kind:'explicit',ids:[other.id]});
    const [hidden]=await read(0);
    equal(hidden.selection,{kind:'explicit',ids:[id]},'retain hidden group');
    store.updateDefinition('d','root',{table:{},search:''},none);
    await read(1);
    equal(trace.at(-1)[3],trace[3][3],'restore group after removing upstream selection');
    return {trace,events:events.slice()};
  } finally {
    release();
    await emptyRegistry();
  }
}
try {
  equal(resolveTableEngine(),'typescript','default before explicit provider choice');
  await matrix();
  await edgeCases();
  await exactExports();
  await cancellation();
  pair.forEach(w=>w.dispose());
  await emptyRegistry();
  const ts=await linked('typescript'),native=await linked('polars');
  equal(ts.events,[],'linked reference');
  equal(native.trace,ts.trace,'linked results');
  equal(native.events.filter(e=>e.request).length,3,'linked aggregate requests');
  equal(native.events.filter(e=>e.kind==='qaConsumed').length,21,'linked consumption');
  await invoke('finish',{ok:true,report:encode({results,linkedCounts:native.trace.map(t=>t[2].length)})});
} catch (e) {
  await invoke('finish',{ok:false,report:encode({current,error:e.message,stack:e.stack,events,results})});
}
