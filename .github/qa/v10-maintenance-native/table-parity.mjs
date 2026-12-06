/* global URL, AbortSignal, console, fetch, process, structuredClone */
// V10 managed-table behavioral parity. Run inside the pinned image, sequentially
// with the original currency fixture, as UID 10001 with Docker --network none.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';

const sourceRevision = process.argv[2];
const expectedHash = {
  f4bcbaee1d63740b95ef3d24c6d78346b3c44dce:'8e37836c2fdbf698d8abfbc9873b5946926227391496bf51bfde66b00ee8c2c7',
  ed3e78e8ee26849b164cc6af09e77332c06bc203:'f1e3c50a70362464f692fd1d69c49a31cf3f280bfb2598de06896dbbfcf346f7',
  '9ce29e31612fd47fc1a8cf7ae6cd27c723789fcf':'f1e3c50a70362464f692fd1d69c49a31cf3f280bfb2598de06896dbbfcf346f7',
}[sourceRevision];
assert(expectedHash, 'unknown table source');
assert.equal(createHash('sha256').update(await readFile('/app/server/table-ingest/dist/child.mjs')).digest('hex'),expectedHash);
const snapshot = JSON.parse(await readFile(new URL('./income-snapshot.json',import.meta.url),'utf8'));
assert.equal(JSON.parse(await readFile('/app/source.json', 'utf8')).revision, sourceRevision);
assert.equal(process.getuid(), 10001);
assert.equal(process.getgid(), 10001);
const workerBudget = 536870912;
const ids=['etf_holdings_tmx_obb','income'];
const requests=[];
const catalog={
  holdings:{endpoint:'/holdings',params:[]},
  income:{endpoint:'/income',params:[{paramName:'period',options:[{value:'annual'},{value:'quarter'}]}]},
};
const provider=createServer((req,res)=>{
  requests.push(req.url);
  const url=new URL(req.url,'http://localhost');
  const data=url.pathname==='/holdings' ? {results:[]} : url.pathname==='/widgets.json' ? catalog :
    url.pathname==='/income' ? {results:snapshot.rows,chart_evidence:snapshot.chart_evidence} :
    url.pathname==='/api/v1/fundamentals/fiscal_year_end' ? {fiscalYearEnd:6} : undefined;
  res.writeHead(req.method==='GET' && data ? 200 : 404,{'content-type':'application/json'});
  res.end(JSON.stringify(data??{}));
});
const dir=await mkdtemp('/tmp/v10-table-parity-');
let service;
let stopped;
function assertRequestMultiset(requests) {
  function canonical(path) {
    const url = new URL(path, 'http://localhost');
    url.searchParams.sort();
    return url.pathname + url.search;
  }
  const expected = ['/holdings?symbol=SPY', '/widgets.json',
    '/income?symbol=HSBA.LSE&period=annual', '/widgets.json',
    '/api/v1/fundamentals/fiscal_year_end?symbol=HSBA.LSE'];
  assert.deepEqual(requests.map(canonical).sort(), expected.map(canonical).sort());
}
function fromWire(x) {
  switch (x.tag) {
    case 'record': return Object.fromEntries(x.value.map(([k,v]) => [k,fromWire(v)]));
    case 'array': return x.value.map(fromWire);
    case 'null': return null;
    case 'f64': case 'string': case 'bool': return x.value;
    default: throw Error('Unexpected fixture wire tag: '+x.tag);
  }
}
try {
  provider.listen(0,'127.0.0.1');
  await once(provider,'listening');
  const url = 'http://127.0.0.1:'+provider.address().port;
  const token = randomBytes(32).toString('hex');
  const backend={url,widgets:Object.fromEntries(ids.map((id,i)=>[id,{
    url:url+(i?'/income':'/holdings'),parameters:i?['symbol','period']:['symbol'],
    response:{kind:'rows',rowsPath:['results'],columns:(i?Object.keys(snapshot.rows[0]):['symbol','weight']).map(id=>({id,label:id})),
      provenance:{sourceKind:'backend',sourceWidgetId:id}}
  }]))};
  await writeFile(dir+'/backends.json',JSON.stringify({maxBytes:100000,maxRows:10,maxColumns:64,timeoutMs:5000,backends:{qa:backend}}),{mode:0o600});
  const config = {listen:'127.0.0.1:18080',catalog_path:dir+'/sources',
    catalog:{limits:{max_parse_bytes:8388608,max_upload_bytes:1048576,max_row_block_rows:10},backend_widgets:{qa:{[ids[0]]:['symbol'],income:['symbol','period']}}},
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
    try { ready=(await fetch(base+'/healthz')).status===401; } catch { /* Retry while the owned service starts. */ }
    if (!ready) await sleep(25);
  }
  assert(ready,'service startup');
  async function call(path,method,body,expectedStatus=200) {
    const res=await fetch(base+path,{method,signal:AbortSignal.timeout(30000),headers:{
      'X-Table-Gateway-Token':token,'X-Table-Principal':'v10-qa-owner','Content-Type':'application/json',
    },body:JSON.stringify(body)});
    const payload=await res.json();
    assert.equal(res.status,expectedStatus,path+' returned '+res.status+' '+JSON.stringify(payload.error??{}));
    return payload;
  }
  async function exercise(widgetId,sourceId,table,fields,verify){
    const session=await call('/sessions','POST',{sourceId,protocolVersion:1,widgetId,locale:'en-US',inputRevision:1});
    const revision={widgetId,input:1,model:1,output:1};
    async function command(request,handle=session){
      const response=await call('/sessions/'+handle.sessionId+'/commands','POST',{
        sessionId:handle.sessionId,sourceSnapshotId:handle.sourceSnapshotId,...(handle.resultId?{resultId:handle.resultId}:{}),
        wire:JSON.stringify({protocolVersion:1,sessionId:1,request:{...request,revision}})});
      const body=JSON.parse(response.wire).response;
      assert.equal(body.requestId,request.requestId);
      return [body,response];
    }
    const [schema]=await command({kind:'inputSchema',requestId:'schema'});
    for(const field of fields)assert(schema.columns.some(c=>c.id===field),'missing '+field);
    const [,applied]=await command({kind:'applyModel',requestId:'apply',selection:{kind:'none'},
      definition:{protocolVersion:1,locale:'en-US',definition:{table,search:''}},
      runtimeParams:[],reconcileMissing:false,provenAbsentIds:[]});
    assert(applied.resultId,'expected applied model');
    const [chart]=await command({kind:'chartData',requestId:'chart',fields},applied);
    assert.equal(chart.kind,'chartData');
    verify(chart);
    await call('/sessions/'+session.sessionId,'DELETE');
    await call('/sources/'+sourceId,'DELETE');
  }
  for(const [i,id] of ids.entries()){
    const params=i?{symbol:'HSBA.LSE',period:'annual'}:{symbol:'SPY'};
    const src=await call('/sources/backends','POST',{idempotencyKey:id,binding:{backendId:'qa',widgetId:id,params}});
    if(!i)await exercise(id,src.sourceId,{sorting:[{id:'weight',desc:true}]},['symbol','weight'],chart=>{
      assert.equal(chart.rows.length,0);assert.equal(chart.completeness.acquiredRowCount,0);
    });
    else await exercise(id,src.sourceId,{},['fiscal_year','fiscal_period','revenue'],chart=>{
      assert.equal(chart.rows.length,1);
      const row=chart.rows[0].values;
      assert.equal(fromWire(row.fiscal_year),'FY2026');assert.equal(fromWire(row.fiscal_period),'FY');
      assert.equal(fromWire(row.revenue),100);
      assert.equal(chart.provenance.metadata?.financialEvidence,undefined);
    });
  }
  // Uploaded snapshots preserve valid income evidence, but the service file API supplies no fiscal calendar.
  for(const valid of [true,false]){
    const file=structuredClone(snapshot);
    if(!valid)file.rows[0].fiscal_year=1981;
    const response=await fetch(base+'/sources/uploads',{method:'POST',signal:AbortSignal.timeout(30000),
      headers:{'X-Table-Gateway-Token':token,'X-Table-Principal':'v10-qa-owner','Idempotency-Key':'income-'+valid,
        'X-Upload-Filename':'income.json','Content-Type':'application/json'},body:JSON.stringify(file)});
    assert.equal(response.status,200,'upload');
    const {sourceId}=await response.json();
    if(!valid){
      const result=await call('/sessions','POST',{sourceId,protocolVersion:1,widgetId:'upload',locale:'en-US',inputRevision:1},400);
      assert.equal(result.error.code,'invalid_input');
      assert.equal(result.error.message,'table ingestion failed; source remains available for retry');
      await call('/sources/'+sourceId,'DELETE');
      continue;
    }
    await exercise('upload', sourceId,{},['fiscal_year','revenue'],chart=>{
      assert.equal(chart.rows.length,1);assert.equal(fromWire(chart.rows[0].values.fiscal_year),file.rows[0].fiscal_year);
      const evidence=chart.provenance.metadata?.financialEvidence;
      assert.deepEqual(fromWire(evidence),snapshot.chart_evidence);
    });
  }
  assertRequestMultiset(requests);
  console.log(JSON.stringify({status:'PASS_SERVICE_PARITY',sourceRevision,expectedHash,arch:process.arch,workerBudget,requests}));
} finally {
  if(service && service.exitCode===null && service.signalCode===null) {service.kill('SIGTERM');await stopped;}
  provider.closeAllConnections();
  if(provider.listening) await new Promise(resolve=>provider.close(resolve));
  await rm(dir,{recursive:true,force:true});
}
