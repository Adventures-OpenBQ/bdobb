#!/usr/bin/env node
// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync,mkdirSync,existsSync,readFileSync,realpathSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { nativeIdentity,freeBytes,writeJson,closeStorage } from './test-storage.mjs';
const [action,...argv]=process.argv.slice(2);const args={};
for(let i=0;i<argv.length;i+=2){if(!['--source','--evidence','--context','--keep','--exit-code'].includes(argv[i])||argv[i+1]===undefined)throw Error('Invalid closeout arguments');args[argv[i].slice(2)]=argv[i+1];}
try {
 if(action==='begin') {
  const native=nativeIdentity(resolve(args.source));const chosen=resolve(args.evidence);
  if(existsSync(chosen))throw Error('Preserve existing storage evidence');
  if(freeBytes(native.path)<30*1024**3||freeBytes(realpathSync(tmpdir()))<30*1024**3)throw Error('Native build requires 30 GiB free on source and temporary volumes');
  mkdirSync(chosen,{recursive:true});const evidence=realpathSync(chosen);
  const root=mkdtempSync(join(realpathSync(tmpdir()),'bdobb-native-storage-'));const scratch=join(root,'scratch');mkdirSync(scratch);
  const context={schema_version:1,run_id:randomUUID(),nonce:randomUUID(),pid:process.pid,native,evidence,scratch,owner:join(root,'owner.json'),free_before:freeBytes(evidence)};
  writeJson(context.owner,context);writeJson(join(evidence,'RUNNING.json'),context);console.log(join(evidence,'RUNNING.json'));
 }else if(action==='finish') {
  const file=resolve(args.context),context=JSON.parse(readFileSync(file,'utf8'));
  if(file!==join(context.evidence,'RUNNING.json'))throw Error('Unexpected context path');
  context.children_closed=true;context.test_exit_code=Number(args['exit-code']);
  if(!Number.isInteger(context.test_exit_code))throw Error('Test exit code required');
  if(args.keep)context.keep=JSON.parse(readFileSync(resolve(args.keep),'utf8'));
  const receipt=closeStorage(context);console.log(JSON.stringify({status:receipt.status,receipt:receipt.receipt_path}));
  process.exitCode=receipt.status==='VERIFIED'?0:70;
 }else throw Error('Expected begin or finish');
}catch(error){console.error(error.message);process.exitCode=70;}
