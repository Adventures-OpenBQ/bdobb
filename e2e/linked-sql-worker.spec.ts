// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from '@playwright/test';
import type { SqlJob, SqlExecutor } from '../src/lib/linkedSql/executor';

declare global {
  interface Window {
    job(sql?: string): SqlJob;
    run(job: SqlJob, signal?: AbortSignal): ReturnType<SqlExecutor['run']>;
    inputBytes(job: SqlJob): number;
  }
}

test.beforeEach(async ({page}) => {
  await page.goto('/e2e/fixtures/linked-sql-worker.html');
});

test('offlineJoin', async ({page, context, baseURL}) => {
  test.setTimeout(60000);
  const externalRequests: string[] = [];
  context.on('request', r => {
    if (new URL(r.url()).origin !== baseURL || r.method() !== 'GET') externalRequests.push(r.url());
  });
  const {values, withoutB, afterTimeout, timedOut, elapsed, lineage, metadata} = await page.evaluate(async () => {
    const first = await window.run(window.job());
    const missing = window.job();
    missing.inputs.get('prices')!.flags.filtered[2] = missing.inputs.get('prices')!.flags.selected[2] = 0;
    const second = await window.run(missing);
    const start = performance.now();
    const timedOut = await window.run(window.job('SELECT sum(a.quantity*b.quantity) FROM ' +
      Array.from('abcdefghijklmnopqrstuvwxy', x => 'holdings '+x).join(' CROSS JOIN '))).catch(e => e.message);
    const elapsed = performance.now()-start;
    const third = await window.run(window.job());
    return {values:first.rows.map(r=>r.values.market_value), withoutB:second.rows.map(r=>r.values.market_value),
      afterTimeout:third.rows.map(r=>r.values.market_value), timedOut, elapsed,
      lineage:first.provenance.lineage, metadata:first.provenance.metadata};
  });
  expect(values).toEqual([20,30,28]);
  expect(withoutB).toEqual([20,30,null]);
  expect(externalRequests).toEqual([]);
  expect(afterTimeout).toEqual([20,30,28]);
  expect(timedOut).toBe('SQL_TIMEOUT');
  expect(elapsed).toBeGreaterThanOrEqual(9999);
  expect(elapsed).toBeLessThan(12000);
  expect(lineage?.map(l=>l.widgetId)).toEqual(['lots','quotes','profiles']);
  expect(metadata?.queryFingerprint).toMatch(/^[a-f0-9]{64}$/);
});

test('predicate views, presented grain, typed empty, policy and cancellation', async ({page}) => {
  const result = await page.evaluate(async () => {
    const ids = async (relation: string) => {
      const job = window.job('SELECT _row_id AS id FROM holdings'+relation+' ORDER BY _row_id');
      const flags = job.inputs.get('holdings')!.flags;
      flags.filtered[1] = flags.selected[1] = flags.selected[2] = 0;
      return (await window.run(job)).rows.map(r=>r.values.id);
    };
    const scopes = [];
    for (const suffix of ['.filtered',' WHERE _filtered=1','.selected',' WHERE _selected=1'])
      scopes.push(await ids(suffix));
    const job = window.job('SELECT sector FROM holdings.presented ORDER BY sector');
    const s = job.inputs.get('holdings')!;
    s.presented = structuredClone(job.inputs.get('companies')!.input);
    s.presented.provenance.presentation = {scope:'presented',revision:s.revision,rowCount:2};
    const sectors = (await window.run(job)).rows.map(r=>r.values.sector);
    const empty = await window.run(window.job('SELECT lot_id FROM holdings WHERE false'));
    const errors = [];
    for (const sql of ['SELECT *,symbol FROM holdings',"SELECT * FROM read_csv('https://example.invalid')",
      'SELECT * FROM holdings; SELECT 2','SELECT * FROM duckdb_settings()']) {
      errors.push(await window.run(window.job(sql)).catch(e=>e.message));
    }
    const controller = new AbortController();
    const pending = window.run(window.job(),controller.signal).catch(e=>e.message);
    setTimeout(()=>controller.abort(),5);
    return {scopes,sectors,empty,errors,abort:await pending};
  });
  expect(result.scopes).toEqual([['A1','B1'],['A1','B1'],['A1'],['A1']]);
  expect(result.sectors).toEqual(['Energy','Tech']);
  expect(result.empty.rows).toEqual([]);
  expect(result.empty.columns).toEqual([{id:'lot_id',label:'lot_id',dtype:'text'}]);
  expect(result.errors).toEqual(Array(4).fill('SQL_QUERY'));
  expect(result.abort).toBe('SQL_CANCELLED');
});

test('row and preview boundaries', async ({page}) => {
  const result = await page.evaluate(async () => {
    const results = [];
    for (const n of [100,101,100000,100001]) {
      const job = window.job('SELECT a.quantity FROM '+Array.from('abcdefghijk',x=>'holdings '+x).join(' CROSS JOIN ')+' LIMIT '+n);
      job.preview = n<100000;
      results.push(await window.run(job).then(r=>[r.rows.length,r.completeness.totalRowCount,r.completeness.kind],e=>e.message));
    }
    return results;
  });
  expect(result).toEqual([[100,100,'complete'],[100,101,'sample'],[100000,100000,'complete'],'SQL_OUTPUT_ROWS']);
});

test('serialized Arrow boundaries', async ({page}) => {
  const result = await page.evaluate(async () => {
    const MiB = 1024*1024;
    const results = [];
    for (const extra of [0,8]) {
      const job = window.job('SELECT count(*) AS n FROM holdings');
      const rows = job.inputs.get('holdings')!.input.rows;
      rows[0].values.symbol = 'x'.repeat(32*MiB-window.inputBytes(job)+extra+1);
      results.push(window.inputBytes(job),await window.run(job).then(r=>r.rows[0].values.n,e=>e.message));
    }
    // DuckDB 1.4.3 IPC single UTF-8 column x: schema 120 + batch overhead 168.
    for (const extra of [0,8]) {
      const job = window.job('SELECT symbol AS x FROM holdings LIMIT 1');
      job.inputs.get('holdings')!.input.rows[0].values.symbol = 'x'.repeat(16*MiB-288+extra);
      results.push(await window.run(job).then(r=>String(r.rows[0].values.x).length,e=>e.message));
    }
    return results;
  });
  expect(result).toEqual([33554432,3n,33554440,'SQL_INPUT_BYTES',16776928,'SQL_OUTPUT_BYTES']);
});

test('128 MiB engine budget refuses an oversized hash table without spilling', async ({page}) => {
  const result = await page.evaluate(async ()=>{
    const join = async (letters:string) => {
      const keys = Array.from(letters,x=>x+'.lot_id AS '+x).join(',');
      const from = Array.from(letters,x=>'holdings '+x).join(' CROSS JOIN ');
      return window.run(window.job('SELECT count(*) AS n FROM (SELECT DISTINCT '+keys+' FROM '+from+') d'))
        .then(r=>r.rows[0].values.n,e=>e.message);
    };
    return [await join('abcdefghij'),await join('abcdefghijklmn'),await join('ab')];
  });
  expect(result).toEqual([59049n,'SQL_MEMORY',9n]);
});

test('credential-free Wasm bootstrap, no ambient channels after startup', async ({page,context,baseURL}) => {
  await context.addCookies([{name:'qa',value:'sql-worker',url:baseURL!}]);
  const credentials: (string|undefined)[] = [];
  await context.route('**/duckdb-eh.wasm*',async route=>{
    credentials.push(await route.request().headerValue('cookie') ?? undefined);
    await route.continue();
  });
  const worker = page.waitForEvent('worker');
  const result = page.evaluate(async()=>window.run(window.job()));
  const isolated = await worker;
  const channels = await isolated.evaluate(()=>new Promise(resolve=>{
    addEventListener('message',()=>resolve([typeof fetch,typeof XMLHttpRequest,typeof WebSocket,typeof Worker]),{once:true});
  }));
  expect(channels).toEqual(Array(4).fill('undefined'));
  await result;
  expect(credentials.length).toBeGreaterThan(0);
  expect(credentials.every(x=>x===undefined)).toBe(true);
});

test('reject mismatched presented proof and unproven masks',async ({page})=>{
  const result = await page.evaluate(async()=>{
    const job = window.job('SELECT * FROM holdings.presented');
    const s = job.inputs.get('holdings')!;
    s.presented = structuredClone(s.input);
    const missing = await window.run(job).then(()=>true,e=>e.message);
    delete s.presented;
    job.definition.sql='SELECT * FROM holdings';
    s.flags.selected = [0,0,0] as unknown as Uint8Array;
    return [missing,await window.run(job).then(()=>true,e=>e.message)];
  });
  expect(result).toEqual(['SQL_INPUT','SQL_INPUT']);
});

test('abort dequeues a pending job immediately and navigation disposes the active worker', async ({page})=>{
  // Fault injection: the script response can arrive after the old 100ms lifetime.
  await page.route('**/sql.worker.ts*', async route => {
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.continue();
  });
  const workers: string[] = [];
  page.on('worker',w=>workers.push(w.url()));
  const started = page.waitForEvent('worker');
  const pendingCodes = page.evaluate(async()=>{
    const controller = new AbortController();
    const first = window.run(window.job('SELECT sum(a.quantity) FROM '+
      Array.from('abcdefghijklmnopqrstuvwxy',x=>'holdings '+x).join(' CROSS JOIN '))).catch(e=>e.message);
    const second = window.run(window.job(),controller.signal).catch(e=>e.message);
    // Navigation must dispose an observed active worker, not a constructor
    // terminated before its delayed script can attach to browser instrumentation.
    await new Promise<void>(resolve => addEventListener('qa-sql-worker-observed', () => resolve(), {once:true}));
    controller.abort();
    const cancelled = await Promise.race([second,new Promise(resolve=>setTimeout(()=>resolve('still queued'),50))]);
    dispatchEvent(new Event('pagehide'));
    return [cancelled,await first];
  });
  const worker = await started;
  const closed = worker.waitForEvent('close');
  await page.evaluate(() => dispatchEvent(new Event('qa-sql-worker-observed')));
  const codes = await pendingCodes;
  await closed;
  expect(codes).toEqual(['SQL_CANCELLED','SQL_CANCELLED']);
  expect(workers.length).toBe(1);
});

test('worker runs with existing script CSP and nullable inputs', async ({page,context})=>{
  let applied = false;
  await context.route('**/sql.worker.ts*',async route=>{
    const response = await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),
      'Content-Security-Policy':"script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"}});
    applied = true;
  });
  const result = await page.evaluate(async()=>{
    const job = window.job();
    job.inputs.get('prices')!.input.rows[2].values.close = null;
    return (await window.run(job)).rows.map(r=>r.values.market_value);
  });
  expect(applied).toBe(true);
  expect(result).toEqual([20,30,null]);
});

test('oversized cells and cumulative batches stop before transfer', async ({page}) => {
  const result = await page.evaluate(async()=>{
    let messages = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, transfer) {
      messages++;
      post.call(this,message,Array.isArray(transfer) ? {transfer} : transfer);
    };
    const one = window.job();
    const rows = one.inputs.get('holdings')!.input.rows;
    rows[0].values.lot_id = '東'.repeat(12*1024*1024);
    Object.defineProperty(rows[1].values,'lot_id',{enumerable:true,get(){throw Error('read past oversized cell');}});
    const oversized = await window.run(one).catch(e=>e.message);
    const many = window.job();
    const s = many.inputs.get('holdings')!;
    const symbol = 'x'.repeat(16384);
    s.input.rows = Array.from({length:3072},(_,i)=>({id:String(i),values:{symbol}}));
    s.flags.filtered = s.flags.selected = new Uint8Array(3072);
    const cumulative = await window.run(many).catch(e=>e.message);
    return {oversized,cumulative,messages};
  });
  expect(result).toEqual({oversized:'SQL_INPUT_BYTES',cumulative:'SQL_INPUT_BYTES',messages:0});
});

test('batched input preserves types and deduplicates diamond ancestry by revision', async ({page})=>{
  const result = await page.evaluate(async()=>{
    const job = window.job('SELECT count(*) AS n,max(quantity) AS q FROM holdings.selected');
    const common = {widgetId:'shared',resultRevision:1,outputRevision:2};
    for (const s of job.inputs.values()) s.input.provenance.lineage!.push(common,common,{...common,outputRevision:3});
    const s = job.inputs.get('holdings')!;
    s.input.rows = Array.from({length:3000},(_,i)=>({id:String(i),values:{quantity:i===2999?9007199254740993n:null}}));
    s.flags.filtered = s.flags.selected = new Uint8Array(3000).fill(1);
    const r = await window.run(job);
    return {lineage:r.provenance.lineage!.map(l=>[l.widgetId,l.outputRevision]), values:r.rows[0].values};
  });
  expect(result).toEqual({lineage:[['lots',1],['shared',2],['shared',3],['quotes',1],['profiles',1]],
    values:{n:3000n,q:9007199254740993n}});
});

test('Check SQL binds names but skips data-dependent expressions and result rows', async ({page}) => {
  const actual = await page.evaluate(async () => {
    const check = async (sql:string) => {
      const job = window.job(sql);
      job.preview = 'check';
      try {
        const result = await window.run(job);
        return [result.columns.map(c => c.id), result.rows.length];
      } catch (error) { return (error as Error).message; }
    };
    const badCast = 'SELECT CAST(symbol AS INTEGER) AS n FROM holdings';
    return [
      await check(badCast),
      await window.run(window.job(badCast)).then(()=> 'unexpected', e=>e.message),
      await check('SELECT missing_column FROM holdings'),
      await check('SELECT * FROM holdings h JOIN prices p ON h.symbol = p.symbol'),
      await check('SELECT a.symbol FROM holdings a'),
    ];
  });
  expect(actual).toEqual([[['n'],0],'SQL_QUERY','SQL_BIND','SQL_DUPLICATE',[['symbol'],0]]);
});
