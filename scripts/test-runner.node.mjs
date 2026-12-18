// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve,sep,dirname } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeOwnedProcesses } from './test-owned-process.mjs';
const runner = resolve('scripts/test-runner.mjs');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const cleanEnv=()=>{const env={...process.env};for(const key of ['BDOBB_TEST_CONTEXT','BDOBB_TEST_RUN_ID','BDOBB_TEST_EVIDENCE_DIR'])delete env[key];return env;};
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bdobb-storage-test-')));
  const owned={};t.after(async()=>{await owned.stop?.();rmSync(root,{recursive:true,force:true});});
  const evidence = join(root, 'evidence');
  const child = join(root, 'child.mjs');
  writeFileSync(child, `import {writeFileSync,mkdirSync} from 'node:fs';import {join} from 'node:path';
    mkdirSync(process.env.TMPDIR,{recursive:true});writeFileSync(join(process.env.TMPDIR,'discard.log'),'temporary');
    writeFileSync(join(process.env.BDOBB_TEST_EVIDENCE_DIR,'qualified.exe'),'qualified');
    console.log('required test evidence');process.exit(Number(process.argv[2]||0));`);
  return Object.assign(owned,{root,evidence,child});
}
function run(f, code = 0, extra = []) {
  return spawnSync(process.execPath, [runner, '--evidence', f.evidence, ...extra, '--', process.execPath, f.child, String(code)], { encoding:'utf8',env:cleanEnv() });
}
for (const code of [0, 7]) test(`teardown deletes owned scratch and retains evidence after exit ${code}`, (t) => {
  const f=fixture(t); const r=run(f,code);
  assert.equal(r.status,code,r.stderr);
  const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));
  assert.equal(receipt.status,'VERIFIED'); assert.equal(receipt.test_exit_code,code);
  assert.equal(existsSync(receipt.scratch_root),false);assert.equal(existsSync(resolve(receipt.scratch_root,'..')),false);
  assert.equal(readFileSync(join(f.evidence,'qualified.exe'),'utf8'),'qualified');
  assert.match(readFileSync(join(f.evidence,'test.log'),'utf8'),/required test evidence/);
  assert.equal(receipt.keep.find(x=>x.path===join(f.evidence,'qualified.exe')).sha256,hash('qualified'));
});
test('SIGTERM stops the owned child and still closes storage',{skip:process.platform==='win32'},async(t)=>{
  const f=fixture(t);writeFileSync(f.child,`import {writeFileSync} from 'node:fs';writeFileSync(process.env.TMPDIR+'/ready','ready');setInterval(()=>{},100);`);
  const p=spawn(process.execPath,[runner,'--evidence',f.evidence,'--',process.execPath,f.child],{stdio:'ignore',env:cleanEnv()});
  const deadline=Date.now()+10000;
  while(!existsSync(join(f.evidence,'RUNNING.json'))){assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,20));}
  await new Promise(r=>setTimeout(r,150));p.kill('SIGTERM');
  const code=await new Promise(r=>p.on('exit',r));assert.equal(code,143);
  const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));
  assert.equal(receipt.status,'VERIFIED');assert.equal(existsSync(receipt.scratch_root),false);
});
test('refuses reuse of an evidence directory before launching anything',t=>{
  const f=fixture(t);mkdirSync(f.evidence);writeFileSync(join(f.evidence,'qualified.exe'),'original');
  const r=run(f);assert.notEqual(r.status,0);assert.equal(readFileSync(join(f.evidence,'qualified.exe'),'utf8'),'original');
});

// These are real filesystem controls, not mocks of the removal operations.
import { symlinkSync,chmodSync,linkSync } from 'node:fs';
import { closeStorage,nativeIdentity,freeBytes,nativeBusy,compilerBusy } from './test-storage.mjs';
function contextFixture(t) {
  const f=fixture(t);mkdirSync(f.evidence);
  const owned=join(f.root,'owned');mkdirSync(owned);const scratch=join(owned,'scratch');mkdirSync(scratch);
  const owner=join(owned,'owner.json');const context={run_id:'test-run',nonce:'owned-nonce',owner,evidence:f.evidence,scratch,children_closed:true,test_exit_code:0,free_before:1};
  writeFileSync(owner,JSON.stringify(context));return {f,context};
}
test('protected evidence inside a disposable ancestor prevents all deletion',t=>{
  const {context}=contextFixture(t);const protectedFile=join(context.scratch,'qualified.exe');writeFileSync(protectedFile,'qualified');
  context.keep=[{path:protectedFile,sha256:hash('qualified')}];
  const r=closeStorage(context);assert.equal(r.status,'INCOMPLETE');assert.equal(readFileSync(protectedFile,'utf8'),'qualified');assert.deepEqual(r.removed,[]);
});
test('a mismatched protected digest prevents deletion',t=>{
  const {f,context}=contextFixture(t);const protectedFile=join(f.evidence,'release.exe');writeFileSync(protectedFile,'changed');
  context.keep=[{path:protectedFile,sha256:hash('expected')}];
  const r=closeStorage(context);assert.equal(r.status,'INCOMPLETE');assert.equal(existsSync(context.scratch),true);assert.deepEqual(r.removed,[]);
});
test('owned scratch symlink is unlinked without following its outside destination',t=>{
  const {f,context}=contextFixture(t);const outside=join(f.root,'personal');mkdirSync(outside);writeFileSync(join(outside,'keep'),'personal');
  symlinkSync(outside,join(context.scratch,'escape'),'dir');const r=closeStorage(context);
  assert.equal(r.status,'VERIFIED');assert.equal(readFileSync(join(outside,'keep'),'utf8'),'personal');assert.equal(existsSync(context.scratch),false);
});
test('unconfirmed process teardown prevents cleanup',t=>{
  const {context}=contextFixture(t);context.children_closed=false;
  const r=closeStorage(context);assert.equal(r.status,'INCOMPLETE');assert.equal(existsSync(context.scratch),true);
});
test('wrong owner prevents cleanup',t=>{
  const {context}=contextFixture(t);context.nonce='wrong';
  const r=closeStorage(context);assert.equal(r.status,'INCOMPLETE');assert.equal(existsSync(context.scratch),true);
});

function nativeFixture(t) {
  const f=fixture(t);writeFileSync(join(f.root,'.gitignore'),'src-tauri/target/\n');
  spawnSync('git',['init','-q'],{cwd:f.root});spawnSync('git',['add','.'],{cwd:f.root});
  const r=spawnSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture'],{cwd:f.root});assert.equal(r.status,0);
  writeFileSync(f.child,`import {mkdirSync,writeFileSync} from 'node:fs';import {join} from 'node:path';
    const base=join(process.argv[2],'src-tauri/target/debug');mkdirSync(join(base,'deps'),{recursive:true});
    writeFileSync(join(base,'deps','unneeded.o'),'compiler cache');writeFileSync(join(base,'bdobb.exe'),'qualified native');`);
  return f;
}
// These synthetic files are a few bytes, not a native compilation. When the
// runner lacks the real build reserve, test the filesystem engine directly;
// separately prove that the production native-launch guard still refuses it.
function runNativeFixture(f) {
  if(freeBytes(f.root)>=30*1024**3&&freeBytes(tmpdir())>=30*1024**3)return spawnSync(process.execPath,[runner,'--evidence',f.evidence,'--native-source',f.root,'--',process.execPath,f.child,f.root],{encoding:'utf8',env:cleanEnv()});
  const root=join(f.root,'synthetic-storage');mkdirSync(root);const scratch=join(root,'scratch');mkdirSync(scratch);mkdirSync(f.evidence);
  const context={run_id:'synthetic-native-files',nonce:'owned-synthetic-files',pid:process.pid,owner:join(root,'owner.json'),scratch,evidence:f.evidence,native:nativeIdentity(f.root),free_before:freeBytes(f.root)};
  writeFileSync(context.owner,JSON.stringify(context));writeFileSync(join(f.evidence,'RUNNING.json'),JSON.stringify(context));
  const result=spawnSync(process.execPath,[f.child,f.root],{encoding:'utf8',env:cleanEnv()});assert.equal(result.status,0,result.stderr);
  writeFileSync(join(f.evidence,'test.log'),result.stdout+result.stderr);context.children_closed=true;context.test_exit_code=0;
  const receipt=closeStorage(context);return {status:receipt.status==='VERIFIED'?0:70,stderr:JSON.stringify(receipt.held)};
}
function assertVisibilityHold(t,visibility) {
 assert.equal(process.platform,'linux');assert.equal(visibility.status,'INCOMPLETE');assert.ok(['EACCES','EPERM'].includes(visibility.code));assert.match(visibility.path,/^\/proc\/\d+(?:\/exe)?$/);assert.ok(['readlink','stat'].includes(visibility.syscall));
 t.diagnostic('Native source cleanup remains INCOMPLETE because process inspection is denied; preservation is asserted, not cleanup success.');
}
function retainedOnSafetyHold(t,f,result,expected) {
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));
 if(receipt.held.some(item=>item.reason==='Active compiler/app: preserve native caches')) {
  assert.equal(result.status,70);assert.equal(receipt.status,'INCOMPLETE');assert.deepEqual(receipt.removed,[]);
  for(const [path,text] of expected)assert.equal(readFileSync(path,'utf8'),text);
  t.skip('Actual active-compiler safety hold: retained bytes verified; native deletion was not exercised.');
  return true;
 }
 if(!receipt.native_process_visibility)return false;
 assertVisibilityHold(t,receipt.native_process_visibility);assert.equal(result.status,70);assert.equal(receipt.status,'INCOMPLETE');assert.deepEqual(receipt.removed,[]);
 for(const [path,text] of expected)assert.equal(readFileSync(path,'utf8'),text);
 return true;
}
test('native teardown preserves executable and closes or explicitly holds cache',t=>{
  const f=nativeFixture(t);const r=runNativeFixture(f);
  if(retainedOnSafetyHold(t,f,r,[[join(f.root,'src-tauri/target/debug/bdobb.exe'),'qualified native'],[join(f.root,'src-tauri/target/debug/deps/unneeded.o'),'compiler cache']]))return;
  assert.equal(r.status,0,r.stderr);assert.equal(existsSync(join(f.root,'src-tauri/target/debug/deps')),false);
  assert.equal(readFileSync(join(f.root,'src-tauri/target/debug/bdobb.exe'),'utf8'),'qualified native');
  const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));assert.equal(receipt.status,'VERIFIED');
  assert.ok(receipt.keep.some(k=>k.path===join(f.root,'src-tauri','target','debug','bdobb.exe')));
});
test('a hostile receipt temp symlink cannot overwrite an outside file',t=>{
  const {f,context}=contextFixture(t);const outside=join(f.root,'personal-note');writeFileSync(outside,'personal');
  symlinkSync(outside,join(f.evidence,'STORAGE-CLOSEOUT.json.tmp'));
  const receipt=closeStorage(context);assert.equal(receipt.status,'INCOMPLETE');assert.equal(readFileSync(outside,'utf8'),'personal');
});

test('cancellation escalates an owned child that ignores SIGTERM',{skip:process.platform==='win32'},async(t)=>{
 const f=fixture(t);writeFileSync(f.child,`import {writeFileSync} from 'node:fs';process.on('SIGTERM',()=>{});writeFileSync(process.env.BDOBB_TEST_EVIDENCE_DIR+'/child-pid',String(process.pid));setInterval(()=>{},100);`);
 const p=spawn(process.execPath,[runner,'--evidence',f.evidence,'--',process.execPath,f.child],{stdio:'ignore',env:cleanEnv()});
 let ownedPid;t.after(()=>{if(ownedPid){try{process.kill(-ownedPid,'SIGKILL');}catch{ /* process already stopped */ }}try{p.kill('SIGKILL');}catch{ /* process already stopped */ }});
 const deadline=Date.now()+10000;while(!existsSync(join(f.evidence,'child-pid'))){assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,20));}
 ownedPid=Number(readFileSync(join(f.evidence,'child-pid')));const exited=new Promise(r=>p.once('exit',(code)=>r(code)));p.kill('SIGTERM');
 const code=await Promise.race([exited,new Promise(r=>setTimeout(()=>r('timeout'),6000))]);assert.equal(code,143);
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));assert.equal(receipt.status,'VERIFIED');assert.equal(existsSync(receipt.scratch_root),false);
});
test('unregistered pre-existing native deps and qualified executable are held',t=>{
 const f=nativeFixture(t);const prior=join(f.root,'src-tauri/target/release/deps');mkdirSync(prior,{recursive:true});writeFileSync(join(prior,'qualified-test.exe'),'retained qualified test');
 const r=runNativeFixture(f);
 assert.equal(r.status,70,r.stderr);assert.equal(readFileSync(join(prior,'qualified-test.exe'),'utf8'),'retained qualified test');
 if(retainedOnSafetyHold(t,f,r,[[join(prior,'qualified-test.exe'),'retained qualified test']]))return;
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));assert.equal(receipt.status,'INCOMPLETE');assert.deepEqual(receipt.removed,[]);
 assert.ok(receipt.held.some(x=>/pre-existing/i.test(x.reason)));
});
test('native closeout hashes the app bundle or explicitly holds its artifacts',t=>{
 const f=nativeFixture(t);writeFileSync(f.child,`import{mkdirSync,writeFileSync}from'node:fs';import{join}from'node:path';const app=join(process.argv[2],'src-tauri/target/debug/BDOBB.app/Contents');for(const n of ['MacOS','Resources','_CodeSignature'])mkdirSync(join(app,n),{recursive:true});writeFileSync(join(app,'MacOS/bdobb'),'binary');writeFileSync(join(app,'Resources/icon.icns'),'qualified icon');writeFileSync(join(app,'_CodeSignature/CodeResources'),'signature');`);
 const r=runNativeFixture(f);const contents=join(f.root,'src-tauri/target/debug/BDOBB.app/Contents');if(retainedOnSafetyHold(t,f,r,[[join(contents,'MacOS/bdobb'),'binary'],[join(contents,'Resources/icon.icns'),'qualified icon'],[join(contents,'_CodeSignature/CodeResources'),'signature']]))return;assert.equal(r.status,0,r.stderr);
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));for(const suffix of ['MacOS/bdobb','Resources/icon.icns','_CodeSignature/CodeResources'])assert.ok(receipt.keep.some(x=>x.path.endsWith(suffix.split('/').join(sep))),suffix);
});


test('Windows descendants are gone before scratch is marked closed',{skip:process.platform!=='win32'},async(t)=>{
 const f=fixture(t);let grandchild;
 f.stop=async()=>{if(grandchild){try{process.kill(grandchild,0);spawnSync('taskkill',['/PID',String(grandchild),'/T','/F'],{windowsHide:true});}catch{ /* process already stopped */ }}};
 const grandchildCode="require('node:fs').writeFileSync(process.env.BDOBB_TEST_EVIDENCE_DIR+'/grandchild-pid',String(process.pid));setInterval(()=>{},100);";
 writeFileSync(f.child,`import{spawn}from'node:child_process';import{existsSync}from'node:fs';const code=${JSON.stringify(grandchildCode)};spawn(process.execPath,['-e',code,'bdobb-owned-descendant',process.argv[2]],{stdio:'ignore',windowsHide:true,detached:true});while(!existsSync(process.env.BDOBB_TEST_EVIDENCE_DIR+'/grandchild-pid'))await new Promise(r=>setTimeout(r,20));process.exit(0);`);
 const r=spawnSync(process.execPath,[runner,'--evidence',f.evidence,'--',process.execPath,f.child,f.root],{encoding:'utf8',env:cleanEnv(),windowsHide:true,timeout:20000});
 grandchild=Number(readFileSync(join(f.evidence,'grandchild-pid')));assert.equal(r.status,0,r.stderr);
 let alive=false;try{process.kill(grandchild,0);alive=true;}catch{ /* process already stopped */ }assert.equal(alive,false,'Owned grandchild must be absent before VERIFIED');
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));assert.equal(receipt.status,'VERIFIED');assert.equal(receipt.process_tree.active_processes,0);assert.ok(receipt.process_tree.total_processes>=2,'The actual descendant was enrolled in the OS job');
});

test('package test entrypoints supervise their commands and forward appended arguments',{skip:process.platform==='win32'},t=>{
 const scripts=JSON.parse(readFileSync('package.json','utf8')).scripts;
 for(const name of ['pivot:test','table-ingest:test']) {
  if(!scripts[name])continue;
  const f=fixture(t), bin=join(f.root,'bin'), mods=join(f.root,'node_modules/vitest');mkdirSync(bin);mkdirSync(mods,{recursive:true});mkdirSync(join(f.root,'scripts'));
  for(const file of ['test-runner.mjs','test-storage.mjs','test-owned-process.mjs'])writeFileSync(join(f.root,'scripts',file),readFileSync(join('scripts',file)));
  const observation=join(f.root,'observations.jsonl');
  const stub=`import{appendFileSync}from'node:fs';appendFileSync(${JSON.stringify(observation)},JSON.stringify({context:process.env.BDOBB_TEST_CONTEXT,args:process.argv.slice(2)})+'\\n');`;
  for(const cmd of ['cargo','vitest']){const file=join(bin,cmd);writeFileSync(file,'#!'+process.execPath+'\n'+stub);chmodSync(file,0o700);}
  writeFileSync(join(mods,'vititest-unused.txt'),'fixture');writeFileSync(join(mods,'vitest.mjs'),stub);
  writeFileSync(join(f.root,'package.json'),JSON.stringify({private:true,type:'module',scripts:{[name]:scripts[name]}}));
  const result=spawnSync('pnpm',['run',name,'--reporter=json'],{cwd:f.root,encoding:'utf8',env:{...cleanEnv(),PATH:bin+':'+process.env.PATH},timeout:15000});
  assert.equal(result.status,0,result.stdout+result.stderr);const rows=readFileSync(observation,'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.every(x=>x.context),name+' must supervise every command');assert.ok(rows.at(-1).args.includes('--reporter=json'),name+' must forward the caller argument');
 }
});

test('final output is drained after command exit before the log is sealed',{skip:process.platform==='win32'},t=>{
 const f=fixture(t), payload='X'.repeat(1024*1024)+'END\n';let tailPid;
 f.stop=()=>{if(tailPid){try{process.kill(-tailPid,'SIGKILL');}catch{ /* controlled writer already exited */ }}};
 const tailCode="setTimeout(()=>{process.stdout.write('X'.repeat(1024*1024)+'END'+String.fromCharCode(10),()=>process.exit(0));},150);";
 writeFileSync(f.child,`import{spawn}from'node:child_process';import{writeFileSync}from'node:fs';const p=spawn(process.execPath,['-e',${JSON.stringify(tailCode)}],{detached:true,stdio:['ignore',1,2]});p.unref();writeFileSync(process.env.BDOBB_TEST_EVIDENCE_DIR+'/tail-pid',String(p.pid));process.stdout.write('BEGIN\\n',()=>process.exit(0));`);
 const r=spawnSync(process.execPath,[runner,'--evidence',f.evidence,'--',process.execPath,f.child],{encoding:'utf8',env:cleanEnv(),timeout:15000,maxBuffer:8*1024**2});
 tailPid=Number(readFileSync(join(f.evidence,'tail-pid')));assert.equal(r.status,0,r.stderr);
 const actual=readFileSync(join(f.evidence,'test.log'),'utf8');assert.equal(actual.length,('BEGIN\n'+payload).length,'All final bytes must be retained');assert.equal(hash(actual),hash('BEGIN\n'+payload));
 assert.equal(JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json'))).status,'VERIFIED');
});


test('native launch preserves the 30 GiB reserve on a low-space host',t=>{
 if(freeBytes(tmpdir())>=30*1024**3){t.skip('Actual temporary volume has the native reserve');return;}
 const f=nativeFixture(t);const r=spawnSync(process.execPath,[runner,'--evidence',f.evidence,'--native-source',f.root,'--',process.execPath,f.child,f.root],{encoding:'utf8',env:cleanEnv()});
 assert.equal(r.status,70);assert.match(r.stderr,/30 GiB/);assert.equal(existsSync(f.evidence),false);assert.equal(existsSync(join(f.root,'src-tauri/target/debug/bdobb.exe')),false);
});

// Git uses forward slashes and may preserve different drive/directory casing.
test('Windows Git root identity accepts casing but refuses a nested source',{skip:process.platform!=='win32'},t=>{
 const f=nativeFixture(t);const identity=nativeIdentity(f.root.toUpperCase());
 assert.match(identity.head,/^[0-9a-f]{40}$/);
 const nested=join(f.root,'nested');mkdirSync(nested);
 assert.throws(()=>nativeIdentity(nested),/exact Git root/);
});

test('protected filesystem aliases prevent every deletion',t=>{
 const {context}=contextFixture(t);const file=join(context.scratch,'qualified-fixture.exe');writeFileSync(file,'qualified fixture');
 const alias=[realpathSync.native(file),file.toUpperCase()].find(p=>p!==file&&existsSync(p));
 if(!alias){t.skip('Actual filesystem supplies no differing native/case alias');return;}
 context.keep=[{path:alias,sha256:hash(readFileSync(file))}];
 const result=closeStorage(context);assert.equal(result.status,'INCOMPLETE');assert.equal(existsSync(file),true,'Protected alias must survive');assert.equal(result.removed.length,0);assert.match(result.held[0].reason,/overlaps deletion/);assert.equal(hash(readFileSync(file)),context.keep[0].sha256);
});
test('protected dot-prefixed child is inside its disposable parent',t=>{
 const {context}=contextFixture(t);const file=join(context.scratch,'..qualified-fixture.exe');writeFileSync(file,'qualified fixture');context.keep=[{path:file,sha256:hash(readFileSync(file))}];
 const result=closeStorage(context);assert.equal(result.status,'INCOMPLETE');assert.equal(existsSync(file),true,'A literal ..prefix is a child, not a parent traversal');assert.equal(result.removed.length,0);assert.match(result.held[0].reason,/overlaps deletion/);
});

test('a real parent traversal cannot move owned cleanup to a sibling',t=>{
 const {context}=contextFixture(t);const outside=resolve(context.scratch,'../../outside-scratch');mkdirSync(outside);const file=join(outside,'protected.exe');writeFileSync(file,'outside fixture');context.scratch=outside;writeFileSync(context.owner,JSON.stringify(context));
 const result=closeStorage(context);assert.equal(result.status,'INCOMPLETE');assert.equal(existsSync(file),true);assert.equal(result.removed.length,0);assert.match(result.held[0].reason,/ownership mismatch/i);
});

test('the running tool executable is busy and unavailable observations fail closed',{skip:compilerBusy()?'Host compiler already makes all native trees busy':false},t=>{
 const f=fixture(t),source=dirname(process.execPath);assert.equal(nativeBusy(source),true,'The actual running tool executable must be detected');
 const alias=source.toUpperCase();if(existsSync(alias))assert.equal(nativeBusy(alias),true,'A filesystem alias identifies the same live executable');
 try{assert.equal(nativeBusy(f.root),false,'An empty owned source has no live executable');}catch(error){if(!error.nativeProcessVisibility)throw error;assertVisibilityHold(t,error.nativeProcessVisibility);}
});

for (const sig of ['SIGTERM','SIGINT']) test(`registered detached fixture groups close on ${sig}`,{skip:process.platform==='win32'},async t=>{
 const f=fixture(t),pidFile=join(f.evidence,'detached.pid'),ready=join(f.evidence,'detached.ready');let childPid;
 f.stop=()=>{if(!childPid)return;try{const args=spawnSync('ps',['-p',String(childPid),'-o','args='],{encoding:'utf8'}).stdout;if(args.includes(f.root)&&args.includes('bdobb-owned-detached-control'))process.kill(-childPid,'SIGKILL');}catch{/* Already closed. */}};
 const module=new URL('../scripts/test-owned-process.mjs',import.meta.url).href;
 const code=`import{registerOwnedProcess}from${JSON.stringify(module)};import{writeFileSync}from'node:fs';registerOwnedProcess();writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setInterval(()=>{},100);`;
 writeFileSync(f.child,`import{spawn}from'node:child_process';import{existsSync,writeFileSync}from'node:fs';const p=spawn(process.execPath,['--input-type=module','-e',${JSON.stringify(code)},'bdobb-owned-detached-control',${JSON.stringify(f.root)}],{detached:true,stdio:'ignore'});p.unref();while(!existsSync(${JSON.stringify(pidFile)}))await new Promise(r=>setTimeout(r,10));writeFileSync(${JSON.stringify(ready)},'ready');setInterval(()=>{},100);`);
 const p=spawn(process.execPath,[runner,'--evidence',f.evidence,'--',process.execPath,f.child],{stdio:'ignore',env:cleanEnv()});
 const deadline=Date.now()+10000;while(!existsSync(ready)){assert.ok(Date.now()<deadline,'Detached fixture registered');await new Promise(r=>setTimeout(r,20));}
 childPid=Number(readFileSync(pidFile,'utf8'));const ended=new Promise(r=>p.once('exit',r));p.kill(sig);const codeResult=await ended;assert.equal(codeResult,sig==='SIGTERM'?143:130);
 const state=spawnSync('ps',['-p',String(childPid),'-o','stat='],{encoding:'utf8'}).stdout.trim();assert.ok(!state||state.startsWith('Z'),'Detached registered fixture must not survive its test runner');
 const receipt=JSON.parse(readFileSync(join(f.evidence,'STORAGE-CLOSEOUT.json')));assert.equal(receipt.status,'VERIFIED');assert.equal(existsSync(receipt.scratch_root),false);
});

for(const change of ['nonce','identity','self'])test(`detached registration ${change} mismatch never signals its recorded group`,{skip:process.platform==='win32'},async t=>{
 const f=fixture(t);mkdirSync(f.evidence);const context={run_id:'owned-test',nonce:'owned-nonce',pid:process.pid,evidence:f.evidence};
 const child=spawn(process.execPath,['-e','setInterval(()=>{},100)','bdobb-owned-registration-negative',f.root],{detached:true,stdio:'ignore'});
 f.stop=async()=>{if(child.exitCode===null){const ended=new Promise(r=>child.once('close',r));child.kill('SIGKILL');await ended;}};
 const record={run_id:context.run_id,nonce:change==='nonce'?'wrong':context.nonce,pid:change==='self'?process.pid:child.pid,pgid:child.pid,uid:process.getuid(),started:'invalid',command:'invalid'};
 writeFileSync(join(f.evidence,'posix-owned-processes.jsonl'),JSON.stringify(record)+'\n');let signals=0;
 await assert.rejects(()=>closeOwnedProcesses(context,async()=>{signals++;}),change==='identity'?/identity changed/:/ownership mismatch/);assert.equal(signals,0);assert.equal(child.exitCode,null,'No unverified process is stopped');
});

test('a fixture refuses to start after its owned run begins closing',{skip:process.platform==='win32'},t=>{
 const f=fixture(t);mkdirSync(f.evidence);const context={run_id:'late-fixture',nonce:'owned-late-nonce',pid:process.pid,evidence:f.evidence};const owner=join(f.root,'owner.json');writeFileSync(owner,JSON.stringify(context));writeFileSync(join(f.evidence,'POSIX-CLOSING.json'),JSON.stringify(context));
 const module=new URL('../scripts/test-owned-process.mjs',import.meta.url).href,started=join(f.evidence,'service-started');
 const code=`import{registerOwnedProcess}from${JSON.stringify(module)};import{writeFileSync}from'node:fs';registerOwnedProcess();writeFileSync(${JSON.stringify(started)},'started');`;
 const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',env:{...cleanEnv(),BDOBB_TEST_CONTEXT:owner,BDOBB_TEST_RUN_ID:context.run_id,BDOBB_TEST_EVIDENCE_DIR:f.evidence}});assert.notEqual(r.status,0);assert.match(r.stderr,/fixture startup refused/);assert.equal(existsSync(started),false);
});

for(const kind of ['dangling','symlink','hardlink'])test(`managed registration preserves outside ${kind} targets`,{skip:process.platform==='win32'},t=>{
 const f=fixture(t);mkdirSync(f.evidence);const context={run_id:'link-preservation',nonce:'owned-link-nonce',pid:process.pid,evidence:f.evidence};const owner=join(f.root,'owner.json');writeFileSync(owner,JSON.stringify(context));
 const outside=join(f.root,'outside-qualified-sentinel'),file=join(f.evidence,'posix-owned-processes.jsonl');
 if(kind!=='dangling')writeFileSync(outside,'qualified sentinel');
 if(kind==='hardlink')linkSync(outside,file);else symlinkSync(outside,file);
 const module=new URL('../scripts/test-owned-process.mjs',import.meta.url).href;const code=`import{registerOwnedProcess}from${JSON.stringify(module)};registerOwnedProcess();`;
 const r=spawnSync(process.execPath,['--input-type=module','-e',code],{detached:true,encoding:'utf8',env:{...cleanEnv(),BDOBB_TEST_CONTEXT:owner,BDOBB_TEST_RUN_ID:context.run_id,BDOBB_TEST_EVIDENCE_DIR:f.evidence}});
 assert.notEqual(r.status,0,'An alias must be refused before registration writes');
 if(kind==='dangling')assert.equal(existsSync(outside),false,'Outside destination must not be created');else assert.equal(readFileSync(outside,'utf8'),'qualified sentinel');
});
