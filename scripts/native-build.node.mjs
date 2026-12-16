// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync, chmodSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { freeBytes,compilerBusy } from './test-storage.mjs';
const nativeSkip=process.platform==='win32'?'Unix package-command controls':freeBytes(tmpdir())<30*1024**3?'Actual native reserve unavailable':compilerBusy()?'Actual host compiler active: positive cleanup controls require idle host':false;
const scripts=JSON.parse(readFileSync('package.json','utf8')).scripts;
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
function fixture(t) {
 const root=realpathSync(mkdtempSync(join(tmpdir(),'bdobb-native-command-'))),source=join(root,'source'),evidence=join(root,'evidence');mkdirSync(source);
 const env={...process.env,BDOBB_BUILD_EVIDENCE_ROOT:evidence};
 for(const k of ['BDOBB_TEST_CONTEXT','BDOBB_TEST_RUN_ID','BDOBB_TEST_EVIDENCE_DIR','CARGO_TARGET_DIR','CARGO_BUILD_TARGET_DIR','CARGO_BUILD_BUILD_DIR'])delete env[k];
 for(const d of ['scripts','bin','node_modules/@tauri-apps/cli'])mkdirSync(join(source,d),{recursive:true});
 for(const f of ['test-runner.mjs','test-owned-process.mjs','test-storage.mjs','windows-test-job.ps1'])writeFileSync(join(source,'scripts',f),readFileSync(resolve('scripts',f)));
 writeFileSync(join(source,'.gitignore'),'src-tauri/target/\n.test-runs/\n');
 writeFileSync(join(source,'package.json'),JSON.stringify({private:true,type:'module',scripts:{release:scripts.release,'tauri:build':scripts['tauri:build']}}));
 // Replace only heavyweight compilation/signing. Actual pnpm scripts and the
 // production supervisor/storage engine execute against a real Git checkout.
 const cli=`import{mkdirSync,writeFileSync}from'node:fs';import{join,resolve}from'node:path';
 const repo=process.cwd();mkdirSync('src-tauri',{recursive:true});process.chdir('src-tauri');const base=join(resolve(process.env.CARGO_TARGET_DIR||'target'),'release');for(const d of ['deps','incremental','build','.fingerprint']){mkdirSync(join(base,d),{recursive:true});writeFileSync(join(base,d,'discard.o'),'cache');}
 const names=['bdobb','BDOBB.exe','BDOBB.dmg','BDOBB.ipa','BDOBB.msi','BDOBB.deb','BDOBB.rpm','BDOBB.AppImage','BDOBB.app.tar.gz','BDOBB.dmg.sha256','SHA256SUMS','BDOBB.app/Contents/Resources/icon.icns'];
 for(const n of names){const p=join(base,n);mkdirSync(p.slice(0,p.lastIndexOf('/')),{recursive:true});writeFileSync(p,'protected '+n);}
 if(process.env.BDOBB_TEST_EVIDENCE_DIR)writeFileSync(join(process.env.BDOBB_TEST_EVIDENCE_DIR,'required.log'),'required build output');
 writeFileSync(join(repo,'observation.json'),JSON.stringify({args:process.argv.slice(2),context:process.env.BDOBB_TEST_CONTEXT,pid:process.pid}));
 if(process.argv.includes('--wait')){process.on('SIGTERM',()=>{});setInterval(()=>{},50);}else process.exit(process.argv.includes('--fail')?7:0);`;
 writeFileSync(join(source,'node_modules/@tauri-apps/cli/tauri.js'),cli);
 writeFileSync(join(source,'bin/tauri'),'#!'+process.execPath+'\n'+cli);chmodSync(join(source,'bin/tauri'),0o700);
 env.PATH=join(source,'bin')+':'+process.env.PATH;
 writeFileSync(join(source,'scripts/release.sh'),'#!/bin/bash\nset -e\npnpm tauri:build "$@"\n# Nested build must not delete caches before release signing/verification.\ntest -d src-tauri/target/release/deps\nprintf "release post-build checks\\n" > "$BDOBB_TEST_EVIDENCE_DIR/release.log"\n');
 for(const a of [['init','-q'],['add','.'],['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture']]){const r=spawnSync('git',a,{cwd:source,encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
 t.after(()=>rmSync(root,{recursive:true,force:true}));return {root,source,evidence,env};
}
function receipt(f) {assert.ok(existsSync(f.evidence),'Native evidence must be outside source');const runs=readdirSync(f.evidence);assert.equal(runs.length,1,'One outer owner for nested builds');return {dir:join(f.evidence,runs[0]),value:JSON.parse(readFileSync(join(f.evidence,runs[0],'STORAGE-CLOSEOUT.json'),'utf8'))};}
function visibility(r) {
 if(!r.native_process_visibility)return false;
 const v=r.native_process_visibility;assert.equal(process.platform,'linux');assert.equal(r.status,'INCOMPLETE');assert.deepEqual(r.removed,[]);assert.equal(v.status,'INCOMPLETE');assert.ok(['EACCES','EPERM'].includes(v.code));assert.match(v.path,/^\/proc\/\d+(?:\/exe)?$/);assert.ok(['readlink','stat'].includes(v.syscall));return true;
}
function verify(t,f,code) {
 const {dir,value:r}=receipt(f);const held=visibility(r);if(held)t.diagnostic('Actual Linux process inspection refused: asserted preservation, not cleanup success.');else assert.equal(r.status,'VERIFIED',JSON.stringify(r.held));assert.equal(r.test_exit_code,code);assert.equal(existsSync(r.scratch_root),held);
 for(const d of ['deps','incremental','build','.fingerprint'])assert.equal(existsSync(join(f.source,'src-tauri/target/release',d)),held,d+(held?' preserved':' removed'));
 for(const name of ['bdobb','BDOBB.exe','BDOBB.dmg','BDOBB.ipa','BDOBB.msi','BDOBB.deb','BDOBB.rpm','BDOBB.AppImage','BDOBB.app.tar.gz','BDOBB.dmg.sha256','SHA256SUMS','BDOBB.app/Contents/Resources/icon.icns']) {
  const p=join(f.source,'src-tauri/target/release',name);assert.equal(readFileSync(p,'utf8'),'protected '+name);if(!held)assert.equal(r.keep.find(k=>k.path===p)?.sha256,hash(p),'Hash-bound '+name);
 }
 assert.equal(readFileSync(join(dir,'required.log'),'utf8'),'required build output');if(!held)assert.ok(r.keep.some(k=>k.path===join(dir,'test.log')));assert.equal(existsSync(join(f.source,'.test-runs')),false);return {dir,held};
}
for(const command of ['tauri:build','release'])for(const code of [0,7])test(`${command} closes generated caches and protects every package after exit ${code}`,{skip:nativeSkip},t=>{
 const f=fixture(t),args=code?['--fail']:['--label','two words'];const p=spawnSync('pnpm',['run',command,...args],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});
 const {dir,held}=verify(t,f,code);assert.equal(p.status,held&&code===0?70:code,p.stdout+p.stderr);const o=JSON.parse(readFileSync(join(f.source,'observation.json')));assert.ok(o.context);assert.ok(o.args.includes(args.at(-1)),'Caller args forwarded');
 if(command==='release'&&!code)assert.equal(readFileSync(join(dir,'release.log'),'utf8'),'release post-build checks\n');
});
for(const command of ['tauri:build','release'])for(const signal of ['SIGINT','SIGTERM'])test(`${command} stops its tree and retains evidence after ${signal}`,{skip:nativeSkip},async t=>{
 const f=fixture(t),p=spawn('pnpm',['run',command,'--wait'],{cwd:f.source,env:f.env,detached:true,stdio:'ignore'});const closed=new Promise(r=>p.once('exit',r));let child;
 t.after(()=>{try{process.kill(-p.pid,'SIGKILL');}catch{ /* Already stopped. */ }if(child){try{process.kill(child,'SIGKILL');}catch{ /* Already stopped. */ }}});
 const deadline=Date.now()+20000;while(!existsSync(join(f.source,'observation.json'))){assert.ok(Date.now()<deadline,'CLI ready');await new Promise(r=>setTimeout(r,25));}
 child=JSON.parse(readFileSync(join(f.source,'observation.json'))).pid;process.kill(-p.pid,signal);
 while(!existsSync(f.evidence)||!readdirSync(f.evidence).some(n=>existsSync(join(f.evidence,n,'STORAGE-CLOSEOUT.json')))){assert.ok(Date.now()<deadline,'Interrupted closeout');await new Promise(r=>setTimeout(r,30));}
 await closed;verify(t,f,signal==='SIGINT'?130:143);assert.throws(()=>process.kill(child,0),{code:'ESRCH'});
});
test('native package build refuses unregistered caches before compilation',{skip:nativeSkip},t=>{
 const f=fixture(t),cache=join(f.source,'src-tauri/target/release/deps');mkdirSync(cache,{recursive:true});const qualified=join(cache,'qualified-test.exe');writeFileSync(qualified,'qualified previous build');const before=hash(qualified);
 const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);
 assert.match(p.stderr,/Pre-existing native caches/);assert.equal(hash(qualified),before);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});
test('an external cargo target is refused before a native package command starts',{skip:process.platform==='win32'},t=>{
 const f=fixture(t);const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:{...f.env,CARGO_TARGET_DIR:join(f.root,'personal-target')},encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.match(p.stderr,/external CARGO_TARGET_DIR/);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});
test('a native command cannot silently inherit a non-native cleanup owner',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),outer=join(f.root,'outer');
 const p=spawnSync(process.execPath,['scripts/test-runner.mjs','--evidence',outer,'--','pnpm','run','tauri:build'],{cwd:f.source,env:{...f.env,CARGO_TARGET_DIR:join(f.source,'src-tauri/target')},encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.match(p.stderr,/matching outer native storage context/);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(JSON.parse(readFileSync(join(outer,'STORAGE-CLOSEOUT.json'))).status,'VERIFIED');
});

test('a relative default Cargo target is normalized before Tauri changes directory',{skip:nativeSkip},t=>{
 const f=fixture(t);const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:{...f.env,CARGO_TARGET_DIR:'src-tauri/target'},encoding:'utf8',timeout:30000});const {held}=verify(t,f,0);assert.equal(p.status,held?70:0,p.stdout+p.stderr);assert.equal(existsSync(join(f.source,'src-tauri/src-tauri/target')),false);
});
for(const args of [['--','--target-dir','elsewhere'],['--','--target-dir=elsewhere'],['--','--profile','custom'],['--','--config','build.target-dir="elsewhere"'],['--','--config=build.build-dir="elsewhere"']])test('rejects unowned Cargo layout '+args.join(' '),{skip:process.platform==='win32'},t=>{
 const f=fixture(t);const p=spawnSync('pnpm',['run','tauri:build',...args],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});
test('an actual host compiler causes preservation rather than deletion',{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3||!compilerBusy()},t=>{
 const f=fixture(t);const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});const {value:r}=receipt(f);
 if(r.status==='VERIFIED'){assert.equal(compilerBusy(),false,'A VERIFIED receipt must not bypass an active host compiler');t.skip('The independently active compiler finished before closeout');return;}
 assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(r.status,'INCOMPLETE');assert.ok(r.held.some(x=>x.reason==='Active compiler/app: preserve native caches'));assert.deepEqual(r.removed,[]);
 assert.equal(readFileSync(join(f.source,'src-tauri/target/release/deps/discard.o'),'utf8'),'cache');assert.equal(readFileSync(join(f.source,'src-tauri/target/release/BDOBB.exe'),'utf8'),'protected BDOBB.exe');
});
for(const command of ['tauri:build','release'])test(`${command} refuses to overwrite an existing potentially qualified output`,{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3},t=>{
 const f=fixture(t),file=join(f.source,'src-tauri/target/release/BDOBB.exe');mkdirSync(join(f.source,'src-tauri/target/release'),{recursive:true});writeFileSync(file,'qualified original binary');const before=hash(file);
 const p=spawnSync('pnpm',['run',command],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(hash(file),before);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});

test('an existing app output link cannot redirect the build into protected files',{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3},t=>{
 const f=fixture(t),target=join(f.source,'src-tauri/target/release'),outside=join(f.root,'retained-app'),icon=join(outside,'Contents/Resources/icon.icns');mkdirSync(join(outside,'Contents/Resources'),{recursive:true});writeFileSync(icon,'original app resource');mkdirSync(target,{recursive:true});symlinkSync(outside,join(target,'BDOBB.app'));const before=hash(icon);
 const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(hash(icon),before);assert.equal(existsSync(join(f.source,'observation.json')),false);
});
test('explicitly protected native evidence is checked before compilation',{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3},t=>{
 const f=fixture(t),file=join(f.source,'src-tauri/target/release/qualified-evidence.txt');mkdirSync(join(f.source,'src-tauri/target/release'),{recursive:true});writeFileSync(file,'qualified evidence');const before=hash(file),manifest=join(f.root,'keep.json');writeFileSync(manifest,JSON.stringify([{path:file,sha256:before}]));
 const p=spawnSync(process.execPath,['scripts/test-runner.mjs','--native-source',f.source,'--keep',manifest,'--','pnpm','run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(hash(file),before);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});

test('a preexisting cache link cannot redirect compilation outside the owned tree',{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3},t=>{
 const f=fixture(t),target=join(f.source,'src-tauri/target/release'),outside=join(f.root,'protected-cache');mkdirSync(outside);mkdirSync(target,{recursive:true});const file=join(outside,'discard.o');writeFileSync(file,'retained compiler output');symlinkSync(outside,join(target,'deps'));const before=hash(file);
 const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(hash(file),before);assert.equal(existsSync(join(f.source,'observation.json')),false);
});

test('a file link inside an unregistered cache cannot overwrite retained bytes',{skip:process.platform==='win32'||freeBytes(tmpdir())<30*1024**3},t=>{
 const f=fixture(t),cache=join(f.source,'src-tauri/target/release/deps'),file=join(f.root,'qualified-object');mkdirSync(cache,{recursive:true});writeFileSync(file,'qualified original object');symlinkSync(file,join(cache,'discard.o'));const before=hash(file);
 const p=spawnSync('pnpm',['run','tauri:build'],{cwd:f.source,env:f.env,encoding:'utf8',timeout:30000});assert.equal(p.status,70,p.stdout+p.stderr);assert.equal(hash(file),before);assert.equal(existsSync(join(f.source,'observation.json')),false);assert.equal(existsSync(f.evidence),false);
});
