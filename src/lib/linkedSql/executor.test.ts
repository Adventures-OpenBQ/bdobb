// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, it, vi } from 'vitest';
import { createLocalExecutor } from './executor';
import { holdings } from './fixtures';

afterEach(()=>vi.unstubAllGlobals());

function execute(response?:unknown) {
  vi.stubGlobal('Worker',class {
    onmessage!: (event:{data:unknown})=>void;
    constructor(){queueMicrotask(()=>this.onmessage({data:response ?? {ready:true}}));}
    terminate(){}
  });
  const input=structuredClone(holdings);
  input.rows[0].values.quantity = {private:'private'};
  const flags={filtered:new Uint8Array(3),selected:new Uint8Array(3)};
  const revision={widgetId:'lots',input:1,model:1,output:1};
  return createLocalExecutor().run({
    definition:{version:1,sources:[{alias:'lots',sourceWidgetId:'lots'}],sql:'SELECT * FROM lots'},
    preview:true,generation:1,inputs:new Map([['lots',{input,flags,revision}]])
  },new AbortController().signal);
}

it('preserves input alias and field from Arrow validation', async()=>{
  await expect(execute()).rejects.toMatchObject({message:'SQL_FIELD',alias:'lots',field:'quantity'});
});
it('accepts only bounded output field diagnostics and known worker codes', async()=>{
  await expect(execute({error:'SQL_FIELD',field:'total'})).rejects.toMatchObject({message:'SQL_FIELD',alias:'result',field:'total'});
  for (const data of [{error:'SQL_FIELD',field:'/private/file'},{error:'SQL_FIELD',field:'a'.repeat(200)},{error:'raw engine error'}])
    await expect(execute(data)).rejects.toMatchObject({message:'SQL_QUERY'});
});

it('queues acquisition, cancels waiting work without reading and releases the next job on failure', async () => {
  const { runLocal } = await import('./executor');
  vi.stubGlobal('Worker',class {
    onmessage!: (event:{data:unknown})=>void;
    constructor(){ queueMicrotask(()=>this.onmessage({data:{ready:true}})); }
    terminate(){}
  });
  let rejectFirst!: (error: Error)=>void;
  const first = runLocal(() => new Promise((_,reject)=>{ rejectFirst=reject; }),new AbortController().signal);
  await vi.waitFor(()=>expect(rejectFirst).toBeDefined());
  const waiting = new AbortController();
  const load = vi.fn(async()=>{ throw new Error('snapshot unavailable'); });
  const skipped = runLocal(load,waiting.signal);
  const last = runLocal(load,new AbortController().signal);
  waiting.abort();
  await expect(skipped).rejects.toThrow('SQL_CANCELLED');
  expect(load).not.toHaveBeenCalled();
  rejectFirst(new Error('SQL_INPUT_BYTES'));
  await expect(first).rejects.toThrow('SQL_INPUT_BYTES');
  await expect(last).rejects.toThrow('snapshot unavailable');
  expect(load).toHaveBeenCalledTimes(1);
});
