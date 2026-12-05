/* global AbortSignal, console, fetch, process */
// V9 supplemental service acceptance. Run inside the pinned image, sequentially
// with the original currency fixture, as UID 10001 with Docker --network none.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';

assert(['ed3e78e8ee26849b164cc6af09e77332c06bc203','9ce29e31612fd47fc1a8cf7ae6cd27c723789fcf'].includes(process.argv[2]));
const sourceRevision = process.argv[2];
assert.equal(JSON.parse(await readFile('/app/source.json', 'utf8')).revision, sourceRevision);
assert.equal(process.getuid(), 10001);
assert.equal(process.getgid(), 10001);
const workerBudget = 536870912;
const hint = {time:'last', frequencies:['quarter'], entity:'require_selection', status:'conditional', ruleset:'eodhd-1'};
const dates = ['2026-01-05','2026-01-06','2026-01-07'];
const prices = [100,765432.12345,120];
const rows = dates.map((date,i) => ({date,symbol:'AAA.US',adjusted_close:prices[i],cohort:i === 1 ? 'omit' : 'keep'}));
const columns = Object.keys(rows[0]).map(id => ({id,label:id}));
const catalog = {daily:{endpoint:'/prices',params:[],data:{table:{columnsDefs:[
  {field:'adjusted_close',aggregation:hint},
  {field:'cohort',aggregation:{...hint,time:'median-ish'}},
]}}}};
const requests = [];
const provider = createServer((req,res) => {
  requests.push([req.method,req.url]);
  const data = req.url === '/prices' ? rows : req.url === '/widgets.json' ? catalog : undefined;
  res.writeHead(req.method === 'GET' && data ? 200 : 404, {'content-type':'application/json'});
  res.end(JSON.stringify(data ?? {}));
});
const dir = await mkdtemp('/tmp/v9-changed-fields-');
let service;
let stopped;
function fromWire(x) {
  switch (x.tag) {
    case 'record': return Object.fromEntries(x.value.map(([k,v]) => [k,fromWire(v)]));
    case 'array': return x.value.map(fromWire);
    case 'f64': case 'string': case 'bool': return x.value;
    default: throw Error('Unexpected fixture wire tag: '+x.tag);
  }
}
try {
  provider.listen(0,'127.0.0.1');
  await once(provider,'listening');
  const url = 'http://127.0.0.1:'+provider.address().port;
  const token = randomBytes(32).toString('hex');
  const provenance = {sourceKind:'backend',sourceWidgetId:'daily',parameters:{
    symbol:'AAA.US',start_date:dates[0],end_date:dates[2],interval:'1d',
  }};
  const backend = {url,widgets:{daily:{url:url+'/prices',parameters:[],
    response:{kind:'rows',columns,provenance,completeness:{kind:'complete',warnings:[]}}}}};
  await writeFile(dir+'/backends.json',JSON.stringify({maxBytes:100000,maxRows:10,maxColumns:10,timeoutMs:5000,backends:{qa:backend}}),{mode:0o600});
  const config = {listen:'127.0.0.1:18080',catalog_path:dir+'/sources',
    catalog:{limits:{max_parse_bytes:8388608,max_upload_bytes:1048576,max_row_block_rows:10},backend_widgets:{qa:{daily:[]}}},
    auth:{desktop_tokens:{},gateway_token:token},
    ingestion:{node:process.execPath,entry:'/app/server/table-ingest/dist/child.mjs',backend_config:dir+'/backends.json',max_concurrent_children:1,max_child_heap_mb:128},
    worker:{executable:'/app/bin/pivot-native-worker',memory_budget_bytes:workerBudget,max_frame_bytes:8392704,max_starting_workers:2},
    runtime:{compute_workers:1,max_admitted_jobs:2,max_http_requests:4}};
  await writeFile(dir+'/settings.json',JSON.stringify(config),{mode:0o600});
  service = spawn('/app/bin/table-service',[],{env:{...process.env,TABLE_SERVICE_CONFIG:dir+'/settings.json'},stdio:['ignore','ignore','inherit']});
  stopped = once(service,'exit');
  const base='http://127.0.0.1:18080';
  let ready=false;
  for (let attempt=0; attempt<100 && !ready; attempt++) {
    try { ready=(await fetch(base+'/healthz')).status===401; } catch { /* Readiness retry while the owned service starts. */ }
    if (!ready) await sleep(25);
  }
  assert(ready,'service startup');
  async function call(path,method,body) {
    const res=await fetch(base+path,{method,signal:AbortSignal.timeout(30000),headers:{
      'X-Table-Gateway-Token':token,'X-Table-Principal':'v9-qa-owner','Content-Type':'application/json',
    },body:JSON.stringify(body)});
    assert.equal(res.status,200,path+' returned '+res.status);
    return res.json();
  }
  const source=await call('/sources/backends','POST',{idempotencyKey:'v9-changed-fields',binding:{backendId:'qa',widgetId:'daily',params:{}}});
  const session=await call('/sessions','POST',{sourceId:source.sourceId,protocolVersion:1,widgetId:'daily',locale:'en-US',inputRevision:1});
  const revision={widgetId:'daily',input:1,model:1,output:1};
  async function command(request, handle=session) {
    const envelope=await call('/sessions/'+handle.sessionId+'/commands','POST',{
      sessionId:handle.sessionId,sourceSnapshotId:handle.sourceSnapshotId,...(handle.resultId?{resultId:handle.resultId}:{}),
      wire:JSON.stringify({protocolVersion:1,sessionId:1,request:{...request,revision}}),
    });
    const response=JSON.parse(envelope.wire).response;
    assert.equal(response.requestId,request.requestId);
    return {handle:envelope,response};
  }
  const schema=(await command({kind:'inputSchema',requestId:'schema'})).response;
  const column=id=>schema.columns.find(c=>c.id===id);
  assert.deepEqual(fromWire(column('adjusted_close').metadata.aggregationHint),hint);
  assert.equal(column('cohort').metadata?.aggregationHint,undefined);
  const applied=await command({kind:'applyModel',requestId:'apply',selection:{kind:'none'},
    definition:{protocolVersion:1,locale:'en-US',definition:{table:{},search:'keep'}},
    runtimeParams:[],reconcileMissing:false,provenAbsentIds:[]});
  const chart=(await command({kind:'chartData',requestId:'chart',fields:['date','symbol','adjusted_close']},applied.handle)).response;
  assert.equal(chart.kind,'chartData');
  assert.equal(chart.provenance.sourceKind,'backend');
  assert.deepEqual(chart.rows.map(r=>[fromWire(r.values.date),fromWire(r.values.symbol),fromWire(r.values.adjusted_close)]),
    [[dates[0],'AAA.US',100],[dates[2],'AAA.US',120]]);
  const omissions=fromWire(chart.provenance.metadata.priceOmissions);
  assert.deepEqual(omissions,{acquired:3,delivered:2,dateField:'date',symbolFields:['symbol'],points:[['AAA.US',dates[1]]]});
  assert.equal(chart.completeness.acquiredRowCount,3);
  assert(!JSON.stringify(chart.provenance).includes(String(prices[1])));
  assert(!Object.hasOwn(chart.provenance.metadata,'priceCoordinatePlan'));
  assert(requests.some(([method,path])=>method==='GET' && path==='/prices'));
  assert(requests.some(([method,path])=>method==='GET' && path==='/widgets.json'));
  await call('/sessions/'+session.sessionId,'DELETE');
  await call('/sources/'+source.sourceId,'DELETE');
  console.log(JSON.stringify({status:'PASS',sourceRevision,architecture:process.arch,workerBudget,uid:process.getuid(),
    requests,acceptedHint:hint,rejectedMalformedHint:true,acquired:3,delivered:2,omissions}));
} finally {
  if(service && service.exitCode===null && service.signalCode===null) {service.kill('SIGTERM');await stopped;}
  provider.closeAllConnections();
  if(provider.listening) await new Promise(resolve=>provider.close(resolve));
  await rm(dir,{recursive:true,force:true});
}
