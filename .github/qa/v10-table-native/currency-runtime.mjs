/* global console, fetch, process, setTimeout */
// Actual compiled Linux table-service/contained worker, synthetic loopback data only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {once} from 'node:events';
const dir=await mkdtemp('/tmp/v6-table-');
const token=randomBytes(32).toString('hex');
const columns=[['eur','EUR',2],['jpy','JPY',0],['bhd','BHD',3]].map(([id,currency,decimalPlaces])=>({id,label:id.toUpperCase(),format:{formatterFn:'currency',decimalPlaces,currency}}));
const values={eur:1234.56,jpy:1235,bhd:1234.567};
const fixture=createServer((_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify([values]));});
fixture.listen(0,'127.0.0.1');await once(fixture,'listening');
const backend={maxBytes:100000,maxRows:10,maxColumns:10,timeoutMs:5000,backends:{qa:{widgets:{currency:{url:`http://127.0.0.1:${fixture.address().port}/table`,parameters:[],response:{kind:'rows',columns,provenance:{sourceWidgetId:'currency',sourceKind:'backend'},completeness:{kind:'complete',warnings:[]}}}}}}};
await writeFile(dir+'/backends.json',JSON.stringify(backend),{mode:0o600});
const config={listen:'127.0.0.1:18080',catalog_path:dir+'/sources',catalog:{limits:{max_parse_bytes:8388608,max_upload_bytes:1048576,max_row_block_rows:10},backend_widgets:{qa:{currency:[]}}},auth:{desktop_tokens:{},gateway_token:token},ingestion:{node:process.execPath,entry:'/app/server/table-ingest/dist/child.mjs',backend_config:dir+'/backends.json',max_concurrent_children:1,max_child_heap_mb:128},worker:{executable:'/app/bin/pivot-native-worker',memory_budget_bytes:536870912,max_frame_bytes:8392704,max_starting_workers:2},runtime:{compute_workers:1,max_admitted_jobs:2,max_http_requests:4}};
await writeFile(dir+'/settings.json',JSON.stringify(config),{mode:0o600});
const service=spawn('/app/bin/table-service',[],{env:{...process.env,TABLE_SERVICE_CONFIG:dir+'/settings.json'},stdio:['ignore','ignore','inherit']});
const base='http://127.0.0.1:18080';
async function call(path,method='GET',body,principal='qa-owner'){
 const response=await fetch(base+path,{method,headers:{'X-Table-Gateway-Token':token,'X-Table-Principal':principal,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 const value=await response.json();assert.equal(response.status,200,JSON.stringify({path,status:response.status,value}));return value;
}
try{
 let ready=false;
 for(let n=0;n<100;n++){try{const r=await fetch(base+'/healthz');if(r.status===401){ready=true;break;}}catch{ /* Readiness retry while the owned service starts. */ }await new Promise(r=>setTimeout(r,25));}
 assert(ready,'anonymous health endpoint should refuse after startup');
 await call('/healthz');
 const source=await call('/sources/backends','POST',{idempotencyKey:'v6-current-contract-owned',binding:{backendId:'qa',widgetId:'currency',params:{}}});
 const openBody={sourceId:source.sourceId,protocolVersion:1,widgetId:'currency',locale:'en-US',inputRevision:1};
 const foreign=await fetch(base+'/sessions',{method:'POST',headers:{'X-Table-Gateway-Token':token,'X-Table-Principal':'qa-other','Content-Type':'application/json'},body:JSON.stringify(openBody)});assert.equal(foreign.status,404);
 const opened=await call('/sessions','POST',openBody);
 let revision={widgetId:'currency',input:1,model:1,output:1};
 async function command(request,session=opened){return call(`/sessions/${session.sessionId}/commands`,'POST',{sessionId:session.sessionId,sourceSnapshotId:session.sourceSnapshotId,...(session.resultId?{resultId:session.resultId}:{}),wire:JSON.stringify({protocolVersion:1,sessionId:1,request:{...request,revision}})});}
 const schema=JSON.parse((await command({kind:'inputSchema',requestId:'schema'})).wire).response;
 assert.deepEqual(schema.columns.map(c=>c.format),columns.map(c=>c.format));
 const applied=await command({kind:'applyModel',requestId:'apply',definition:{protocolVersion:1,locale:'en-US',definition:{table:{},search:''}},selection:{kind:'none'},reconcileMissing:false,provenAbsentIds:[],runtimeParams:[]});
 const view=JSON.parse(applied.wire).response;
 assert.deepEqual(view.columns.map(c=>c.format),columns.map(c=>c.format));
 const rows=JSON.parse((await command({kind:'rows',requestId:'rows',request:{groupPath:[],offset:0,limit:10}},applied)).wire).response.rows;
 for(const [key,value] of Object.entries(values))assert.equal(rows[0].values[key].value,value);
 const exported=await call(`/sessions/${applied.sessionId}/exports`,'POST',{sessionId:applied.sessionId,sourceSnapshotId:applied.sourceSnapshotId,resultId:applied.resultId,wire:JSON.stringify({protocolVersion:1,sessionId:1,request:{kind:'presented',requestId:'export',revision,transferId:'v6-current-export',ignoreSelection:false}})});
 assert.deepEqual(JSON.parse(exported.batch.wire).response.columns.map(c=>c.format),columns.map(c=>c.format));
 // Source export for a native Excel PivotTable must retain input columns hidden in the presented view.
 revision={...revision,model:2,output:2};
 const hidden=await command({kind:'applyModel',requestId:'hide-column',definition:{protocolVersion:1,locale:'en-US',definition:{table:{hidden:['jpy']},search:''}},selection:{kind:'none'},reconcileMissing:false,provenAbsentIds:[],runtimeParams:[]},applied);
 const hiddenView=JSON.parse(hidden.wire).response;
 assert.equal(hiddenView.columns.length,2,'presented view must hide JPY');
 const sourceExport=await call(`/sessions/${hidden.sessionId}/exports`,'POST',{sessionId:hidden.sessionId,sourceSnapshotId:hidden.sourceSnapshotId,resultId:hidden.resultId,wire:JSON.stringify({protocolVersion:1,sessionId:1,request:{kind:'presented',requestId:'source-export',revision,transferId:'v6-source-export',source:true}})});
 const raw=JSON.parse(sourceExport.batch.wire).response;
 assert.deepEqual(raw.columns.map(c=>c.id),['eur','jpy','bhd']);
 assert.equal(raw.rows.length,1);for(const [key,value] of Object.entries(values))assert.equal(raw.rows[0].values[key].value,value);
 assert.equal(raw.final,true);
 await call(`/sessions/${hidden.sessionId}`,'DELETE');await call(`/sources/${source.sourceId}`,'DELETE');
 assert(['ed3e78e8ee26849b164cc6af09e77332c06bc203','9ce29e31612fd47fc1a8cf7ae6cd27c723789fcf'].includes(process.argv[2]));
const manifest=JSON.parse(await readFile('/app/source.json','utf8'));assert.equal(manifest.revision,process.argv[2]);
 console.log(JSON.stringify({status:'PASS',source:manifest.revision,anonymousRefused:true,foreignOwnerRefused:true,currencies:columns.map(c=>c.format),inputSchema:true,viewSchema:true,rawNumericValuesUnchanged:true,exportSchema:true,sourceExportRetainsHiddenInput:true,containedNativeWorker:true,personalCredentials:false}));
}finally{
 const done=once(service,'exit');service.kill('SIGTERM');await done;fixture.closeAllConnections();fixture.close();await rm(dir,{recursive:true,force:true});
}
