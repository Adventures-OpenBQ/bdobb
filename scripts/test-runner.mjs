#!/usr/bin/env node
// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync,mkdirSync,existsSync,readFileSync,createWriteStream,realpathSync,writeFileSync,lstatSync } from 'node:fs';
import { tmpdir,homedir } from 'node:os';
import { resolve,join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeOwnedProcesses } from './test-owned-process.mjs';
import { closeStorage,freeBytes,nativeIdentity,writeJson,assertNativeOutputsAbsent } from './test-storage.mjs';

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
async function stopGroup(pid,firstSignal="SIGTERM"){
  if(process.platform==='win32')throw Error('Windows closeout requires a verified Job Object receipt');
  if(!groupAlive(pid))return;process.kill(-pid,firstSignal);
  for(let i=0;i<40&&groupAlive(pid);i++)await delay(50);
  if(groupAlive(pid))process.kill(-pid,'SIGKILL');
  for(let i=0;i<40&&groupAlive(pid);i++)await delay(50);
  if(groupAlive(pid))throw Error('Owned subprocess group remains active');
}
function verifiedWindowsProof(context,child,code,root,evidence) {
  const file=join(root,'windows-process-tree.json');if(lstatSync(file).isSymbolicLink())throw Error('Windows proof is a link');
  const proof=JSON.parse(readFileSync(file,'utf8'));
  if(proof.run_id!==context.run_id||proof.nonce!==context.nonce||proof.guardian_pid!==child.pid||proof.active_processes!==0||!Number.isInteger(proof.child_pid)||proof.child_pid<1||!Number.isInteger(proof.total_processes)||proof.total_processes<1||proof.exit_code!==code||!['command_exited','cancelled'].includes(proof.reason))throw Error('Windows process tree proof mismatch');
  delete proof.nonce;writeJson(join(evidence,'windows-process-tree.json'),proof);return proof;
}
async function waitForChildClose(closed) {
  if(!closed)return;let timer;
  try {await Promise.race([closed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Owned output pipes did not close')),10000);})]);}
  finally {clearTimeout(timer);}
}

async function run() {
  const args=parse(process.argv.slice(2));
  const nativeTarget=args['native-source']?join(args['native-source'],'src-tauri','target'):null;
  const nativeEnv={};
  if(nativeTarget) {
    for(const key of ['CARGO_TARGET_DIR','CARGO_BUILD_TARGET_DIR','CARGO_BUILD_BUILD_DIR']) {
      if(process.env[key]&&resolve(process.env[key])!==nativeTarget)throw Error('Native storage requires the default src-tauri/target; external '+key+' is not owned');
      nativeEnv[key]=nativeTarget;
    }
    const separator=args.command.indexOf('--');
    if(args.command.some(a=>/^--(?:target-dir|build-dir|profile)(?:=|$)/.test(a))||(separator>=0&&args.command.slice(separator+1).some(a=>/^--config(?:=|$)/.test(a))))throw Error('Native storage refuses Cargo target/profile/config overrides outside the owned layout');
  }
  const inherited=process.env.BDOBB_TEST_CONTEXT;
  if(inherited) {
    const parent=JSON.parse(readFileSync(inherited,'utf8'));
    if(parent.run_id!==process.env.BDOBB_TEST_RUN_ID||!parent.nonce)throw Error('Invalid parent storage context');
    process.kill(parent.pid,0);
    if(args['native-source']) {
      const native=nativeIdentity(args['native-source']);
      if(!parent.native||realpathSync(parent.native.path)!==realpathSync(native.path)||parent.native.head!==native.head)throw Error('Native build requires a matching outer native storage context');
    }
    const p=spawn(args.command[0],args.command.slice(1),{stdio:'inherit',shell:false,env:{...process.env,...nativeEnv}});
    for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>p.kill(signal));
    return await new Promise((r,j)=>{p.on('error',j);p.on('exit',(code,signal)=>r(code??(signal==='SIGINT'?130:143)));});
  }
  if(args['native-source']&&(freeBytes(args['native-source'])<30*1024**3||freeBytes(realpathSync(tmpdir()))<30*1024**3))throw Error('Native build requires 30 GiB free on source and temporary volumes');
  const native=args['native-source']?nativeIdentity(args['native-source']):null;
  const keep=args.keep?JSON.parse(readFileSync(args.keep,'utf8')):undefined;
  if(native)assertNativeOutputsAbsent(native.path,keep);
  const evidenceRoot=args['native-source']?resolve(process.env.BDOBB_BUILD_EVIDENCE_ROOT||join(homedir(),'.bdobb-build-runs')):join(process.cwd(),'.test-runs');
  const chosenEvidence=args.evidence||join(evidenceRoot,new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());
  if(existsSync(chosenEvidence))throw Error('Evidence directory already exists; preserve previous run');
  mkdirSync(chosenEvidence,{recursive:true});const evidence=realpathSync(chosenEvidence);
  const root=mkdtempSync(join(realpathSync(tmpdir()),'bdobb-test-run-'));const scratch=join(root,'scratch');mkdirSync(scratch);
  const context={schema_version:1,run_id:randomUUID(),nonce:randomUUID(),pid:process.pid,evidence,scratch,owner:join(root,'owner.json'),free_before:freeBytes(evidence),children_closed:false};
  if(native)context.native=native;
  if(process.platform==='win32')context.control_files=['windows-cancel','windows-process-tree.json'];
  if(keep)context.keep=keep;
  writeJson(context.owner,context);writeJson(join(evidence,'RUNNING.json'),context);
  const env={...process.env,...nativeEnv,BDOBB_TEST_CONTEXT:context.owner,BDOBB_TEST_RUN_ID:context.run_id,BDOBB_TEST_EVIDENCE_DIR:evidence,TMPDIR:scratch,TMP:scratch,TEMP:scratch};
  if(!context.native&&!env.CARGO_TARGET_DIR)env.CARGO_TARGET_DIR=join(scratch,'cargo-target');
  const log=createWriteStream(join(evidence,'test.log'),{flags:'wx'});let child;let childClosed;let treeClosed=false;let interrupted=0;let code=1;let shutdown;let shutdownError;let cancelTimer;
  let ownedShutdown;
  const stopOwned=(firstSignal='SIGTERM')=>ownedShutdown??=(async()=>{
    try {context.detached_processes=await closeOwnedProcesses(context,stopGroup);writeJson(join(evidence,'POSIX-PROCESS-GROUP-CLOSEOUT.json'),context.detached_processes);}
    finally {if(child?.pid)await stopGroup(child.pid,firstSignal);}
  })();
  const signal=s=>{if(interrupted)return;interrupted=s==='SIGINT'?130:143;if(child){if(process.platform==='win32'){try{writeFileSync(join(root,'windows-cancel'),String(interrupted),{flag:'wx',mode:0o600});}catch(error){shutdownError=error;}cancelTimer=setTimeout(()=>{shutdownError=Error('Windows guardian did not finish cancellation');child.kill('SIGKILL');},12000);}else shutdown=stopOwned(s).catch(error=>{shutdownError=error;});}};
  const sigint=()=>signal('SIGINT'),sigterm=()=>signal('SIGTERM');process.on('SIGINT',sigint);process.on('SIGTERM',sigterm);
  try {
    if(process.platform==='win32') {
      child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',readFileSync(new URL('./windows-test-job.ps1',import.meta.url),'utf8')],{env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});
      child.stdin.on('error',()=>{ /* Exit status and the OS Job Object proof decide closeout. */ });
      child.stdin.end(JSON.stringify({command:args.command,parent_pid:process.pid,cancel:join(root,'windows-cancel'),proof:join(root,'windows-process-tree.json'),run_id:context.run_id,nonce:context.nonce}));
    } else child=spawn(args.command[0],args.command.slice(1),{env,stdio:['ignore','pipe','pipe'],shell:false,detached:true});
    childClosed=new Promise(resolve=>child.once('close',resolve));
    for(const [stream,destination] of [[child.stdout,process.stdout],[child.stderr,process.stderr]])stream.on('data',bytes=>{log.write(bytes);destination.write(bytes);});
    code=await new Promise((r,j)=>{child.on('error',j);child.on('exit',(status,s)=>r(status??(s==='SIGINT'?130:143)));});
  } catch(error){log.write(String(error)+'\n');process.stderr.write(String(error)+'\n');code=1;}
  finally {
    if(cancelTimer)clearTimeout(cancelTimer);
    try {
      if(shutdown)await shutdown;
      if(shutdownError)log.write(String(shutdownError)+'\n');
      else {
        if(process.platform==='win32') {
          context.process_tree=verifiedWindowsProof(context,child,code,root,evidence);
        } else if(child?.pid)await stopOwned();
        treeClosed=true;
      }
    }catch(error){log.write(String(error)+'\n');}
    try {await waitForChildClose(childClosed);context.children_closed=treeClosed;}catch(error){child?.stdout?.destroy();child?.stderr?.destroy();log.write(String(error)+'\n');}
    await new Promise(r=>log.end(r));context.test_exit_code=interrupted||code;
    const receipt=closeStorage(context);process.off('SIGINT',sigint);process.off('SIGTERM',sigterm);
    if(receipt.status!=='VERIFIED') {process.stderr.write('Storage cleanup incomplete: '+join(evidence,'STORAGE-CLOSEOUT.json')+'\n');if(code===0)code=70;}
  }
  return interrupted||code;
}
try {process.exitCode=await run();}catch(error){process.stderr.write(String(error.message)+'\n');process.exitCode=70;}
