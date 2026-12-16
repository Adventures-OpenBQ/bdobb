// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Cooperative registration of managed POSIX fixture servers in detached groups.
import {lstatSync,readFileSync,writeFileSync,openSync,closeSync,fstatSync,constants} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const name='posix-owned-processes.jsonl';
const closingName='POSIX-CLOSING.json';
function identity(pid) {
 let text;
 try {text=execFileSync('ps',['-ww','-p',String(pid),'-o','pgid=,uid=,lstart=,comm='],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim();}
 catch(error){if(error.status===1&&!String(error.stdout??'').trim()&&!String(error.stderr??'').trim())return null;throw error;}
 const match=/^(\d+)\s+(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/.exec(text);
 if(!match)throw Error('Managed process identity unavailable');
 return {pid,pgid:Number(match[1]),uid:Number(match[2]),started:match[3].replace(/\s+/g,' '),command:match[4]};
}
function validFile(stat) {if(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid())throw Error('Managed registration must be a single-link owned regular file');}
function regular(path) {
 try {validFile(lstatSync(path));return true;}
 catch(error){if(error.code==='ENOENT')return false;throw error;}
}
function readRegular(path) {
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try {validFile(fstatSync(fd));return readFileSync(fd,'utf8');}finally{closeSync(fd);}
}
function appendRegular(path,text) {
 const fd=openSync(path,constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|constants.O_NOFOLLOW,0o600);
 try {validFile(fstatSync(fd));writeFileSync(fd,text);}finally{closeSync(fd);}
}
function groupActive(pgid) {
 const text=execFileSync('ps',['-ww','-axo','pgid=,stat='],{encoding:'utf8'});
 return text.split('\n').some(line=>{const [group,state]=line.trim().split(/\s+/);return Number(group)===pgid&&state&&!state.startsWith('Z');});
}
export function registerOwnedProcess() {
 if(process.platform==='win32'||!process.env.BDOBB_TEST_CONTEXT)return;
 const owner=process.env.BDOBB_TEST_CONTEXT;regular(owner);const context=JSON.parse(readRegular(owner));
 if(context.run_id!==process.env.BDOBB_TEST_RUN_ID||context.evidence!==process.env.BDOBB_TEST_EVIDENCE_DIR||!context.nonce||context.pid===process.pid)throw Error('Managed process context mismatch');
 const closing=join(context.evidence,closingName);if(regular(closing))throw Error('Test run is closing; fixture startup refused');
 process.kill(context.pid,0);const row=identity(process.pid);if(!row||row.uid!==process.getuid()||row.pgid===context.pid)throw Error('Managed group ownership mismatch');
 const file=join(context.evidence,name);regular(file);appendRegular(file,JSON.stringify({run_id:context.run_id,nonce:context.nonce,...row})+'\n');
 // If teardown raced the append, either it captured this record or startup aborts.
 if(regular(closing))throw Error('Test run is closing; fixture startup refused');
}
export async function closeOwnedProcesses(context,stopGroup) {
 const closing=join(context.evidence,closingName);regular(closing);
 if(regular(closing)){const marker=JSON.parse(readRegular(closing));if(marker.run_id!==context.run_id||marker.nonce!==context.nonce)throw Error('Closing marker ownership mismatch');}
 else writeFileSync(closing,JSON.stringify({run_id:context.run_id,nonce:context.nonce})+'\n',{flag:'wx',mode:0o600});
 const file=join(context.evidence,name);if(!regular(file))return {kind:'registered-posix-groups',groups:[],closed:true};regular(file);
 const rows=readRegular(file).trim().split('\n').map(JSON.parse);const groups=[];
 for(const row of rows) {
  if(row.run_id!==context.run_id||row.nonce!==context.nonce||row.uid!==process.getuid()||!Number.isInteger(row.pid)||row.pid<1||!Number.isInteger(row.pgid)||row.pgid<1||row.pid===context.pid||row.pgid===context.pid)throw Error('Managed registration ownership mismatch');
  const current=identity(row.pid);
  if(current) {
   if(JSON.stringify(current)!==JSON.stringify({pid:row.pid,pgid:row.pgid,uid:row.uid,started:row.started,command:row.command}))throw Error('Managed process identity changed');
   await stopGroup(row.pgid);
  }
  if(groupActive(row.pgid))throw Error('Managed group remains active or its owner is unavailable');
  groups.push({pid:row.pid,pgid:row.pgid,started:row.started,closed:true});
 }
 return {kind:'registered-posix-groups',groups,closed:true};
}
