// Dedicated hosted-runner read-only fallback; package/source gates remain unchanged.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import assert from 'node:assert/strict';
const original=fs.readlinkSync;
export function identity(pid,io={stat:fs.statSync,read:fs.readFileSync,uid:()=>process.getuid()}){
 assert.match(pid,/^[1-9][0-9]*$/);const dir='/proc/'+pid;const uid=io.stat(dir).uid;assert.equal(uid,io.uid());const text=io.read(dir+'/stat','utf8');const end=text.lastIndexOf(')');assert(end>0);assert.equal(text.slice(0,text.indexOf(' ')),pid);const fields=text.slice(end+2).split(' ');assert.match(fields[19],/^[0-9]+$/);return {uid,start:fields[19]};
}
export function privileged(path,error,io={identity,run:execFileSync,readlink:original,audit:row=>process.stderr.write(JSON.stringify(row)+'\n')}){
 assert(['EACCES','EPERM'].includes(error.code));const match=typeof path==='string'&&path.match(/^\/proc\/([1-9][0-9]*)\/exe$/);assert(match);const pid=match[1],before=io.identity(pid);const result=io.run('/usr/bin/sudo',['-n','/usr/bin/readlink','--',path],{encoding:'utf8',timeout:5000,maxBuffer:16384,stdio:['ignore','pipe','pipe']});assert(typeof result==='string'&&result.endsWith('\n'));const exe=result.slice(0,-1);assert(exe.startsWith('/')&&!Array.from(exe).some(c=>c.codePointAt(0)<32||c.codePointAt(0)===127));assert.deepEqual(io.identity(pid),before);io.audit({event:'privileged_readonly_process_identity',pid,start:before.start,uid:before.uid,executable:exe});return exe;
}
export function activate(){
 assert.equal(process.platform,'linux');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 fs.readlinkSync=function(path,...args){try{return original(path,...args);}catch(error){if(args.length||!['EACCES','EPERM'].includes(error.code)||typeof path!=='string'||!/^\/proc\/[1-9][0-9]*\/exe$/.test(path))throw error;return privileged(path,error);}};syncBuiltinESMExports();
}
if(process.env.BDOBB_HOSTED_PROCESS_INSPECTION==='1')activate();
