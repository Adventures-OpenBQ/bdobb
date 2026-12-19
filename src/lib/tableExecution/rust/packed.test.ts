// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// @vitest-environment node
// SPDX-License-Identifier: AGPL-3.0-only
import {readFileSync} from 'node:fs';
import {beforeAll, expect,it,vi} from 'vitest';
import {loadRustRuntime,type WasmModule} from './runtime';
import {input,revision} from '../fixtures';
import type {ExecutionRequest} from '../types';
import {packRows} from './packed';
import {encodeTransport} from './protocol';
import type {WidgetDataset} from '../../widgetData/types';
let wasm:WasmModule;
beforeAll(async()=>{
 const module=await import('./generated/pivot_wasm');
 await module.default({module_or_path:readFileSync(new URL('./generated/pivot_wasm_bg.wasm',import.meta.url))});
 wasm=module;
});
const dataset={...input,columns:[input.columns[0]],rows:[0,-0,1.25,Infinity,-Infinity,NaN,undefined,null,true,false,'a\0é🚀',''].map((revenue,i)=>({id:'row🚀'+i,values:{revenue}}))};
function register(data:WidgetDataset):ExecutionRequest{return {kind:'registerInput',input:data,inputRevision:1,requestId:'r',revision};}
async function execute(data:WidgetDataset,packed:boolean,limited=false){
 const spy=vi.fn(wasm.register_packed!);
 const runtime=await loadRustRuntime(async()=>({...wasm,register_packed:spy}),packed);
 const h=runtime.open_session({protocolVersion:1,locale:'en-US',limits:limited?{maxRows:100}:undefined});
 try{
 const reg=runtime.dispatch(h,register(data));
 expect(reg?.kind).toBe('registered');
 const view=runtime.dispatch(h,{kind:'applyModel',definition:{table:{},search:''},selection:{kind:'none'},revision,requestId:'a'});
 expect(view?.kind).toBe('viewReady');
 const rows=runtime.dispatch(h,{kind:'rows',request:{groupPath:[],offset:0,limit:100},revision,requestId:'b'});
 expect(rows?.kind).toBe('rows');
 return {rows,calls:spy.mock.calls.length};
 }finally{runtime.close_session(h);}
}
it('round trips scalar rows through the actual compiled module identically to JSON',async()=>{
 const baseline=await execute(dataset,false),packed=await execute(dataset,true);
 expect(packed.calls).toBe(1);
 expect(packed.rows).toStrictEqual(baseline.rows);
 expect((await execute(dataset,true,true)).calls).toBe(0);
});
it('declines sparse, nested and annotated rows and rejects shared values',()=>{
 for(const row of [{id:'a',values:{}},{id:'a',values:{revenue:[1]}},{...dataset.rows[0],cellErrors:{}}]){
 expect(packRows({...dataset,rows:[row]})).toBeUndefined();
 }
 const row=dataset.rows[0];
 expect(()=>encodeTransport(register({...dataset,rows:[row,{...row,id:'other'}]}),'en-US',1,packRows)).toThrow(/shared/);
});

it('preserves a committed session on truncated or misrouted binary input',async()=>{
 const runtime=await loadRustRuntime(async()=>wasm,true);
 const h=runtime.open_session({protocolVersion:1,locale:'en-US'});
 try {
  const request=register(dataset);
  expect(runtime.dispatch(h,request)?.kind).toBe('registered');
  const payload=encodeTransport(request,'en-US',h,packRows);
  const bytes=payload.bytes!;
  expect(()=>wasm.register_packed!(h,payload.header,bytes.subarray(0,-1))).toThrow();
  expect(()=>wasm.register_packed!(h+1,payload.header,bytes)).toThrow();
  const ready=runtime.dispatch(h,{kind:'applyModel',definition:{table:{},search:''},selection:{kind:'none'},revision,requestId:'a'});
  expect(ready?.kind).toBe('viewReady');
  const response=runtime.dispatch(h,{kind:'rows',request:{groupPath:[],offset:0,limit:100},revision,requestId:'b'});
  expect(response?.kind==='rows'&&response.rows.map(r=>r.id)).toStrictEqual(dataset.rows.map(r=>r.id));
 }finally{runtime.close_session(h);}
});

it('refuses expanded keys without JSON fallback or losing the previous session', async () => {
  const dispatch = vi.fn(wasm.dispatch);
  const runtime = await loadRustRuntime(async () => ({ ...wasm, dispatch }), true);
  const h = runtime.open_session({ protocolVersion: 1, locale: 'en-US' });
  try {
    expect(runtime.dispatch(h, register(dataset))?.kind).toBe('registered');
    const key = 'x'.repeat(16384);
    const oversized = { ...dataset, columns: [{ id: key, label: 'long' }],
      rows: Array.from({ length: 2049 }, (_, i) => ({ id: String(i), values: { [key]: i } })) };
    expect(runtime.dispatch(h, register(oversized))).toMatchObject({ kind: 'error', error: { code: 'RESOURCE_LIMIT' } });
    expect(dispatch).not.toHaveBeenCalled();
    const schema = runtime.dispatch(h, { kind: 'inputSchema', revision, requestId: 'schema' });
    expect(schema).toMatchObject({ kind: 'inputSchema', columns: dataset.columns });
  } finally { runtime.close_session(h); }
});
