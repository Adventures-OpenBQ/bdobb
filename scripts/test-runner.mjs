#!/usr/bin/env node
// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync,mkdirSync,existsSync,readFileSync,createWriteStream,realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve,join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeStorage,freeBytes,nativeIdentity,writeJson } from './test-storage.mjs';

function parse(args) {
  const result={command:[]};let i=0;
  for(;i<args.length;i++) {
    if(args[i]==='--'){result.command=args.slice(i+1);break;}
    if(!['--evidence','--native-source','--keep'].includes(args[i])||!args[i+1])throw Error('Use test-runner.mjs [--evidence DIR] [--native-source REPO] [--keep JSON] -- COMMAND ARGS');
    result[args[i].slice(2)]=resolve(args[++i]);
  }
  if(!result.command.length)throw Error('Test command required');return result;
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function groupAlive(pid){try{process.kill(-pid,0);return true;}catch{return false;}}
async function stopGroup(pid){
  if(process.platform==='win32')return; // Native Windows builders additionally guard running compilers.
  if(!groupAlive(pid))return;process.kill(-pid,'SIGTERM');
  for(let i=0;i<40&&groupAlive(pid);i++)await delay(50);
  if(groupAlive(pid))process.kill(-pid,'SIGKILL');
  for(let i=0;i<40&&groupAlive(pid);i++)await delay(50);
  if(groupAlive(pid))throw Error('Owned subprocess group remains active');
}
async function run() {
  const args=parse(process.argv.slice(2));
  const inherited=process.env.BDOBB_TEST_CONTEXT;
  if(inherited) {
    const parent=JSON.parse(readFileSync(inherited,'utf8'));
    if(parent.run_id!==process.env.BDOBB_TEST_RUN_ID||!parent.nonce)throw Error('Invalid parent storage context');
    process.kill(parent.pid,0);
    const p=spawn(args.command[0],args.command.slice(1),{stdio:'inherit',shell:false});
    for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>p.kill(signal));
    return await new Promise((r,j)=>{p.on('error',j);p.on('exit',(code,signal)=>r(code??(signal==='SIGINT'?130:143)));});
  }
  if(args['native-source']&&(freeBytes(args['native-source'])<30*1024**3||freeBytes(realpathSync(tmpdir()))<30*1024**3))throw Error('Native build requires 30 GiB free on source and temporary volumes');
  const chosenEvidence=args.evidence||join(process.cwd(),'.test-runs',new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());
  if(existsSync(chosenEvidence))throw Error('Evidence directory already exists; preserve previous run');
  mkdirSync(chosenEvidence,{recursive:true});const evidence=realpathSync(chosenEvidence);
  const root=mkdtempSync(join(realpathSync(tmpdir()),'bdobb-test-run-'));const scratch=join(root,'scratch');mkdirSync(scratch);
  const context={schema_version:1,run_id:randomUUID(),nonce:randomUUID(),pid:process.pid,evidence,scratch,owner:join(root,'owner.json'),free_before:freeBytes(evidence),children_closed:false};
  if(args['native-source'])context.native=nativeIdentity(args['native-source']);
  if(args.keep)context.keep=JSON.parse(readFileSync(args.keep,'utf8'));
  writeJson(context.owner,context);writeJson(join(evidence,'RUNNING.json'),context);
  const env={...process.env,BDOBB_TEST_CONTEXT:context.owner,BDOBB_TEST_RUN_ID:context.run_id,BDOBB_TEST_EVIDENCE_DIR:evidence,TMPDIR:scratch,TMP:scratch,TEMP:scratch};
  if(!context.native&&!env.CARGO_TARGET_DIR)env.CARGO_TARGET_DIR=join(scratch,'cargo-target');
  const log=createWriteStream(join(evidence,'test.log'),{flags:'wx'});let child;let interrupted=0;let code=1;let shutdown;let shutdownError;
  const signal=s=>{if(interrupted)return;interrupted=s==='SIGINT'?130:143;if(child){if(process.platform==='win32')child.kill(s);else shutdown=stopGroup(child.pid).catch(error=>{shutdownError=error;});}};
  const sigint=()=>signal('SIGINT'),sigterm=()=>signal('SIGTERM');process.on('SIGINT',sigint);process.on('SIGTERM',sigterm);
  try {
    child=spawn(args.command[0],args.command.slice(1),{env,stdio:['ignore','pipe','pipe'],shell:false,detached:process.platform!=='win32'});
    for(const [stream,destination] of [[child.stdout,process.stdout],[child.stderr,process.stderr]])stream.on('data',bytes=>{log.write(bytes);destination.write(bytes);});
    code=await new Promise((r,j)=>{child.on('error',j);child.on('exit',(status,s)=>r(status??(s==='SIGINT'?130:143)));});
  } catch(error){log.write(String(error)+'\n');process.stderr.write(String(error)+'\n');code=1;}
  finally {
    try {if(shutdown)await shutdown;if(shutdownError)log.write(String(shutdownError)+'\n');else {if(child?.pid)await stopGroup(child.pid);context.children_closed=true;}}catch(error){log.write(String(error)+'\n');}
    await new Promise(r=>log.end(r));context.test_exit_code=interrupted||code;
    const receipt=closeStorage(context);process.off('SIGINT',sigint);process.off('SIGTERM',sigterm);
    if(receipt.status!=='VERIFIED') {process.stderr.write('Storage cleanup incomplete: '+join(evidence,'STORAGE-CLOSEOUT.json')+'\n');if(code===0)code=70;}
  }
  return interrupted||code;
}
try {process.exitCode=await run();}catch(error){process.stderr.write(String(error.message)+'\n');process.exitCode=70;}
