// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {chromium,webkit} from '<user-home>/.codex/worktrees/linked-benchmark-candidate/openbq-bdobb-v10-main-push/node_modules/@playwright/test/index.mjs';
import {runSample} from '<user-home>/.codex/worktrees/linked-benchmark-candidate/openbq-bdobb-v10-main-push/scripts/linked-cumulative-browser.mjs';
import {fixture,canonical,digest} from '<user-home>/.codex/worktrees/linked-benchmark-candidate/openbq-bdobb-v10-main-push/scripts/linked-cumulative-core.mjs';
import {verifyArtifact} from '<user-home>/.codex/worktrees/linked-benchmark-candidate/openbq-bdobb-v10-main-push/scripts/benchmark-linked-cumulative.mjs';
// Never overlap the shipping collector, including its shell's final exec.
while(execFileSync('ps',['-axo','command='],{encoding:'utf8'}).split('\n').some(c=>/^node scripts\/benchmark-linked-cumulative\.mjs(?:\s|$)/.test(c.trim())))await new Promise(r=>setTimeout(r,2000));
const expectedRefs={"baseline": "fc0b7136598bce5bf1926aaeaa291b2d77ab01ab", "candidate": "428d909337f1c35830e1bb8b64559f51a19dbdb9"};const scripts='<user-home>/.codex/worktrees/linked-benchmark-candidate/openbq-bdobb-v10-main-push/scripts';const harness={};for(const name of await readdir(scripts))if(/^linked-cumulative-.*\.mjs$/.test(name)&&!name.includes('.test.'))harness[name]=createHash('sha256').update(await readFile(scripts+'/'+name)).digest('hex');
const out='/tmp/linked-rust-webkit-retry-r1';await mkdir(out,{recursive:true});const records=[];
await writeFile(out+'/run.json',JSON.stringify({scope:'four diagnostic Rust replays, 32 cards, 2000 rows, 128 root categories, 25 formulas',harness,node:process.version,expectedRefs,order:['webkit:baseline'],retryOf:'/tmp/linked-rust-large-four',readinessTimeoutMs:60000,scriptHash:digest(await readFile('/tmp/linked-rust-webkit-retry-r1.mjs','utf8')),startedAt:new Date().toISOString()},null,2));
for(const [browserName,variants] of [['webkit',['baseline']]]){
 const browser=await ({chromium,webkit}[browserName]).launch();
 try{for(const variant of variants){
  const artifactOut='/tmp/linked-cumulative-qualified-artifacts/'+variant+'-rust-counts';const manifest=JSON.parse(await readFile(artifactOut+'/manifest.json','utf8'));const artifact={out:artifactOut,dist:artifactOut+'/dist',manifest};assert.equal(manifest.ref,expectedRefs[variant]);assert.equal(manifest.engine,'rust');assert.equal(manifest.mode,'counts');await verifyArtifact(artifact);
  console.log('START',browserName,variant);const r=await runSample({artifact,fixture:fixture({cards:32,rows:2000}),browser,browserName,mode:'counts',memory:true,onSnapshot:async s=>{await writeFile(out+'/'+browserName+'-'+variant+'-'+s.name.replace(/[^a-zA-Z0-9]/g,'_')+'.json.gz',gzipSync(JSON.stringify(canonical(s))));}});
  records.push({...r,browserName,variant,artifactHash:manifest.artifactHash,productionRef:manifest.ref});await writeFile(out+'/records.json',JSON.stringify(records,null,2));console.log('PASS',browserName,variant,r.workersAfterDispose,r.semanticHash);
 }}finally{await browser.close();}
 const prior=JSON.parse(await readFile('/tmp/linked-rust-large-four/records.json','utf8')).find(r=>r.browserName==='webkit'&&r.variant==='candidate');assert.equal(records[0].semanticHash,prior.semanticHash,'Retry differs from previous WebKit candidate');assert.equal(records[0].dataHash,prior.dataHash);assert.equal(records[0].browserVersion,prior.browserVersion);
}
for(const [name,hash] of Object.entries(harness))assert.equal(createHash('sha256').update(await readFile(scripts+'/'+name)).digest('hex'),hash,'Harness drift during Rust diagnostics');
await writeFile(out+'/complete.json',JSON.stringify({completedAt:new Date().toISOString(),replays:records.length,receiptHash:digest(records)},null,2));console.log('COMPLETE',out);
