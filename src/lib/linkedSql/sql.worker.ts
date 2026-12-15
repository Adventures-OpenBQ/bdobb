// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { createDuckDB, DEFAULT_RUNTIME, VoidLogger, type DuckDBConnection } from '@duckdb/duckdb-wasm/blocking';
import mainModule from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import { RecordBatchReader } from 'apache-arrow';
import { safeIdentifier, UnsupportedField } from './fields';
import { decodeResult } from './arrow';
import type { Prepared } from './prepare';
import { checkSql, assertOutputNames } from './policy';
import type { WidgetDataset } from '../widgetData/types';

class Failure extends Error {}
const MiB = 1024 * 1024;

function lock(c: DuckDBConnection) {
  c.query(`SET memory_limit='128MiB';
    SET temp_directory='';
    SET max_temp_directory_size='0B';
    SET autoload_known_extensions=false;
    SET autoinstall_known_extensions=false;
    SET enable_external_access=false;
    SET lock_configuration=true`);
  const actual = new Map(c.query('SELECT name,value FROM duckdb_settings()').toArray().map(r=>[r.name,r.value]));
  for (const [key,value] of Object.entries({
    memory_limit:'128.0 MiB', temp_directory:'', max_temp_directory_size:'0 bytes',
    autoload_known_extensions:'false', autoinstall_known_extensions:'false',
    allow_unsigned_extensions:'false', enable_external_access:'false', lock_configuration:'true',
  })) if (actual.get(key) !== value) throw new Failure('SQL_ISOLATION');
}

function stream(c: DuckDBConnection, sql: string, generation: number) {
  return c.useUnsafe((db, id) => {
    const chunks: Uint8Array[] = [];
    let bytes = 0, rows = 0;
    function* read() {
      let part = db.startPendingQuery(id, sql, true);
      while (!part) part = db.pollPendingQuery(id);
      while (part.length) {
        bytes += part.length;
        if (bytes > 16 * MiB) throw new Failure('SQL_OUTPUT_BYTES');
        chunks.push(part);
        yield part;
        do { part = db.fetchQueryResults(id); } while (!part);
      }
    }
    for (const batch of RecordBatchReader.from(read())) {
      rows += batch.numRows;
      if (rows > 100000) throw new Failure('SQL_OUTPUT_ROWS');
    }
    const ipc = new Uint8Array(bytes);
    let offset = 0;
    for (const part of chunks) {
      ipc.set(part,offset);
      offset += part.length;
    }
    return decodeResult(ipc,generation);
  });
}

async function run(c: DuckDBConnection, {definition, inputs, generation, preview, lineage}: Prepared): Promise<WidgetDataset> {
  const {sql,presentedAliases} = checkSql(definition);
  if (inputs.size !== definition.sources.length) throw new Failure('SQL_INPUT');
  let bytes = 0;
  function insert(batches:Uint8Array[], name:string, schema='main') {
    if (!batches.length) throw new Failure('SQL_INPUT');
    for (const [i,batch] of batches.entries()) {
      bytes += batch.byteLength;
      if (bytes > 32 * MiB) throw new Failure('SQL_INPUT_BYTES');
      c.insertArrowFromIPCStream(batch,{name,schema,create:i===0});
    }
  }
  for (const binding of definition.sources) {
    const {alias} = binding;
    const s = inputs.get(alias);
    if (!s || !('sourceWidgetId' in binding) || binding.sourceWidgetId !== s.widgetId ||
        !!s.presented !== presentedAliases.includes(alias)) throw new Failure('SQL_INPUT');
    insert(s.base,alias);
    c.query(`CREATE SCHEMA "${alias}";
      CREATE VIEW "${alias}".filtered AS SELECT * FROM main."${alias}" WHERE _filtered=1;
      CREATE VIEW "${alias}".selected AS SELECT * FROM main."${alias}" WHERE _selected=1`);
    if (s.presented) insert(s.presented,'presented',alias);
  }
  let description: {name:string; type:string}[];
  try {
    description = c.query('DESCRIBE '+sql).toArray().map(r=>({name:r.column_name, type:r.column_type}));
  } catch (error) {
    // Never forward DuckDB messages, which can quote SQL or private values.
    if (preview === 'check' && error instanceof Error && /Binder Error/i.test(error.message))
      throw new Failure('SQL_BIND');
    throw error;
  }
  try { assertOutputNames(description.map(c=>c.name)); }
  catch (error) {
    if (preview === 'check') throw new Failure('SQL_DUPLICATE');
    throw error;
  }
  // A check has no result rows and cannot qualify as a complete applied dataset.
  if (preview === 'check') return {
    rows: [], columns: description.map(({name, type}) => ({id:name, label:name, metadata:{duckdbType:type}})),
    resultRevision:generation, outputRevision:generation,
    provenance:{sourceWidgetId:'sql:'+generation, sourceKind:'sql', lineage},
    freshness:{availability:'available', stale:false},
    completeness:{kind:'unknown', warnings:[]},
  };
  const {rows,columns} = stream(c,sql,generation);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([definition.sources,sql])));
  const queryFingerprint = Array.from(new Uint8Array(hash), x=>x.toString(16).padStart(2,'0')).join('');
  const shown = preview ? rows.slice(0,100) : rows;
  return {
    rows:shown, columns, resultRevision:generation, outputRevision:generation,
    provenance:{sourceWidgetId:'sql:'+generation, sourceKind:'sql', lineage, metadata:{queryFingerprint}},
    freshness:{availability:'available',stale:false,lastSuccessAt:Date.now()},
    completeness:{kind:shown.length === rows.length ? 'complete' : 'sample',
      acquiredRowCount:shown.length, totalRowCount:rows.length,totalRowCountKind:'exact',warnings:[]},
  };
}

async function bootstrap() {
  const asset = new URL(mainModule,location.href);
  if (asset.origin !== location.origin || asset.origin === 'null') throw new Failure('SQL_ISOLATION');
  const fetchAsset = self.fetch.bind(self);
  self.fetch = async input => {
    const request = new Request(input);
    if (request.url !== asset.href || request.method !== 'GET') throw new Failure('SQL_ISOLATION');
    // Only this pinned, same-origin GET can use the private web session.
    // The worker disables fetch before accepting its first message.
    const credentials = import.meta.env.PROD && import.meta.env.MODE === 'browser' ? 'same-origin' : 'omit';
    return fetchAsset(asset.href,{credentials,redirect:'error',mode:'same-origin'});
  };
  // Require exception handling. The MVP build masks memory-limit failures.
  if (!('Exception' in WebAssembly)) throw new Failure('SQL_ISOLATION');
  const bundle = {mainModule, mainWorker:''};
  const db = await createDuckDB({mvp:bundle, eh:bundle},new VoidLogger(),DEFAULT_RUNTIME);
  await db.instantiate();
  for (const key of ['fetch','XMLHttpRequest','WebSocket','EventSource','WebTransport','Worker','SharedWorker','importScripts'])
    Object.defineProperty(self,key,{value:undefined,configurable:false,writable:false});
  // The embedded bindings can log raw engine errors independently of VoidLogger.
  Object.defineProperty(self,'console',{value:new Proxy({}, {get:()=>()=>{}})});
  db.open({maximumThreads:1, allowUnsignedExtensions:false, query:{
    castBigIntToDouble:false,castDecimalToDouble:false,castTimestampToDate:false,
  }});
  const c = db.connect();
  lock(c);
  self.onmessage = async ({data}) => {
    self.onmessage = null;
    try { self.postMessage({result:await run(c,data)}); }
    catch (e) {
      if (e instanceof UnsupportedField && safeIdentifier(e.field))
        return self.postMessage({error:'SQL_FIELD',field:e.field});
      const memory = e instanceof Error && /out of memory/i.test(e.message);
      self.postMessage({error:e instanceof Failure ? e.message : memory ? 'SQL_MEMORY' : 'SQL_QUERY'});
    }
    finally { c.close(); }
  };
  self.postMessage({ready:true});
}
void bootstrap().catch(()=>self.postMessage({error:'SQL_ISOLATION'}));
