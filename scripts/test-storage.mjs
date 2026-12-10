// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync, linkSync, unlinkSync, rmSync, rmdirSync, realpathSync, statSync, statfsSync,readlinkSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute, basename, sep } from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const digest = p => createHash('sha256').update(readFileSync(p)).digest('hex');
export const freeBytes = p => { const s=statfsSync(p); return Number(s.bavail)*Number(s.bsize); };
export function writeJson(path,value) {
  noLinks(dirname(path));const tmp=path+'.tmp-'+randomUUID();
  writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  try{linkSync(tmp,path);}finally{unlinkSync(tmp);}
}
// Compare canonical filesystem names (including Windows 8.3 and macOS case
// aliases), then reject only an actual parent segment, not a literal ..name.
const canonical=p=>{
  const full=resolve(p);if(existsSync(full))return realpathSync.native(full);
  const parent=dirname(full);return parent===full?full:join(canonical(parent),basename(full));
};
const inside=(root,p)=>{const r=relative(canonical(root),canonical(p));return r!==''&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r);};
function noLinks(path) {
  let p=resolve(path);
  while(true){ if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink/reparse path refused: '+p);const parent=dirname(p);if(parent===p)break;p=parent; }
}
function files(root,skip=new Set(),skipLinks=false) {
  const out=[];
  if(!existsSync(root))return out;
  for(const entry of readdirSync(root,{withFileTypes:true})) {
    const p=join(root,entry.name);if(skip.has(p))continue;
    if(entry.isSymbolicLink()){if(skipLinks)continue;throw Error('Symlink in retained tree: '+p);}
    if(entry.isDirectory())out.push(...files(p,skip,skipLinks));else if(entry.isFile())out.push(p);else throw Error('Special file refused: '+p);
  }
  return out;
}

function bundleLinks(root,skip,appRoot=null) {
  if(!existsSync(root))return [];const out=[];
  for(const entry of readdirSync(root,{withFileTypes:true})) {
    const path=join(root,entry.name);if(skip.has(path))continue;
    if(entry.isSymbolicLink()) {
      if(!appRoot)continue;
      const resolved=realpathSync(path);if(resolved!==appRoot&&!inside(appRoot,resolved))throw Error('External app bundle link refused: '+path);
      out.push({path,target:readlinkSync(path),resolved});
    } else if(entry.isDirectory())out.push(...bundleLinks(path,skip,entry.name.endsWith('.app')?path:appRoot));
  }
  return out;
}

export function nativeIdentity(source) {
  source=resolve(source);noLinks(source);
  const marker=join(source,'QA-SOURCE-OWNED.txt');
  if(existsSync(marker)&&existsSync(join(dirname(source),'OWNED.txt'))) {
    noLinks(marker);const head=readFileSync(marker,'utf8').trim();
    if(!/^[0-9a-f]{40}$/.test(head)||!basename(source).endsWith(head.slice(0,8)))throw Error('Exported QA source owner mismatch');
    return {path:source,head,exported:true,preexisting_caches:nativeCaches(source)};
  }
  const top=execFileSync('git',['rev-parse','--show-toplevel'],{cwd:source,encoding:'utf8'}).trim();
  // Git expands Windows 8.3 names while Node may preserve them. Compare the
  // actual directory identity, never a lexical prefix or a truncated inode.
  const gitRoot=statSync(top,{bigint:true}),candidate=statSync(source,{bigint:true});
  if(!gitRoot.isDirectory()||!candidate.isDirectory()||gitRoot.ino===0n||gitRoot.dev!==candidate.dev||gitRoot.ino!==candidate.ino)throw Error('Native source must be an exact Git root');
  return {path:source,head:execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim(),preexisting_caches:nativeCaches(source)};
}
export function nativeCaches(source) {
  const target=join(source,'src-tauri','target');if(!existsSync(target))return [];
  noLinks(target);const profiles=[join(target,'debug'),join(target,'release')];
  for(const e of readdirSync(target,{withFileTypes:true}))if(e.isDirectory()&&!e.isSymbolicLink())for(const p of ['debug','release'])profiles.push(join(target,e.name,p));
  return [...new Set(profiles.flatMap(p=>['deps','incremental','build','.fingerprint'].map(n=>join(p,n))))].filter(existsSync);
}
export function compilerBusy() {
  if(process.platform==='win32') {
    const raw=execFileSync('tasklist',['/FO','CSV','/NH'],{encoding:'utf8'});
    return /"(?:cargo|rustc|cl|link|xcodebuild)\.exe"/i.test(raw);
  }
  return execFileSync('ps',['-ww','-axo','comm'],{encoding:'utf8'}).split('\n').some(s=>['cargo','rustc','xcodebuild','clang','swiftc'].includes(basename(s.trim())));
}
export function nativeBusy(source) {
  if(compilerBusy())return true;
  if(process.platform==='win32') {
    const rows=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"@(Get-CimInstance Win32_Process | Select-Object ExecutablePath) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true})||'[]');
    return rows.some(x=>x.ExecutablePath&&inside(resolve(source),resolve(x.ExecutablePath)));
  }
  if(process.platform==='linux') {
    // Linux ps comm contains only a basename. Read executable identity for our
    // own UID; vanished/zombie PIDs have no executable and are not active apps.
    return readdirSync('/proc').filter(p=>/^\d+$/.test(p)).sort((a,b)=>(a===String(process.pid)?-1:b===String(process.pid)?1:0)).some(pid=>{
      try {
        if(statSync('/proc/'+pid).uid!==process.getuid())return false;
        const exe=readlinkSync('/proc/'+pid+'/exe');return isAbsolute(exe)&&inside(source,exe);
      } catch(error){
        if(['ENOENT','ESRCH'].includes(error.code))return false;
        if(['EACCES','EPERM'].includes(error.code)&&/^\/proc\/\d+(?:\/exe)?$/.test(error.path||''))error.nativeProcessVisibility={status:'INCOMPLETE',platform:'linux',code:error.code,path:error.path,syscall:error.syscall};
        throw error;
      }
    });
  }
  return execFileSync('ps',['-ww','-axo','comm='],{encoding:'utf8'}).split('\n').some(x=>isAbsolute(x.trim())&&inside(source,x.trim()));
}
const nativeOutput = (path,root) => basename(path).toLowerCase()==='bdobb'||/\.(exe|dmg|ipa|msi|deb|rpm|AppImage|app\.tar\.gz)(\.sha256)?$/i.test(path)||basename(path)==='SHA256SUMS'||relative(root,path).split(/[\\/]/).some(part=>part.toLowerCase().endsWith('.app'));
export function assertNativeOutputsAbsent(source,keep=[]) {
  const roots=[join(source,'src-tauri','target'),join(source,'src-tauri','gen','apple','build')];
  const caches=new Set(nativeCaches(source));
  if(caches.size)throw Error('Pre-existing native caches are unregistered; retain or reconcile them before rebuilding');
  for(const item of keep)if(roots.some(root=>item.path===root||inside(root,item.path)))throw Error('Protected native output must be retained outside the build tree before rebuilding: '+item.path);
  const visit=(path,root)=>{
    if(caches.has(path))return;
    noLinks(path);
    for(const entry of readdirSync(path,{withFileTypes:true})) {
      const file=join(path,entry.name);if(caches.has(file))continue;
      if(entry.isSymbolicLink()||nativeOutput(file,root))throw Error('Existing native output must be retained before rebuilding: '+file);
      if(entry.isDirectory())visit(file,root);
    }
  };
  for(const root of roots)if(existsSync(root))visit(root,root);
}
export function closeStorage(context) {
  const receipt={schema_version:1,status:'INCOMPLETE',run_id:context.run_id,test_exit_code:context.test_exit_code,scratch_root:context.scratch,removed:[],held:[],keep:[],free_before:context.free_before,closed_at:new Date().toISOString(),keep_links:[],process_tree:context.process_tree};
  const original=join(context.evidence,'STORAGE-CLOSEOUT.json');
  const output=existsSync(original)?join(context.evidence,'STORAGE-CLOSEOUT-RETRY-'+randomUUID()+'.json'):original;
  receipt.receipt_path=output;
  try {
    noLinks(context.owner);const owner=JSON.parse(readFileSync(context.owner,'utf8'));
    if(owner.run_id!==context.run_id||owner.nonce!==context.nonce||owner.scratch!==context.scratch||owner.evidence!==context.evidence||JSON.stringify(owner.native)!==JSON.stringify(context.native)||JSON.stringify(owner.control_files)!==JSON.stringify(context.control_files)||!inside(dirname(context.owner),context.scratch))throw Error('Run ownership mismatch');
    if(context.children_closed!==true)throw Error('Owned children not confirmed stopped');
    const ownedRoot=dirname(context.owner);
    const controls=context.control_files||[];if(controls.some(n=>!['windows-cancel','windows-process-tree.json'].includes(n)))throw Error('Unrecognized control file');
    for(const name of controls){const path=join(ownedRoot,name);if(existsSync(path)){noLinks(path);if(!lstatSync(path).isFile())throw Error('Control file is not regular');}}
    if(readdirSync(ownedRoot).some(n=>n!=='owner.json'&&n!=='scratch'&&!controls.includes(n)))throw Error('Unregistered files in owned run root');
    const caches=context.native?nativeCaches(context.native.path):[];
    if(context.native&&nativeIdentity(context.native.path).head!==context.native.head)throw Error('Native source changed during run');
    if(context.native&&nativeBusy(context.native.path))throw Error('Active compiler/app: preserve native caches');
    const keep=[...files(context.evidence),...(context.keep||[]).map(x=>x.path)];
    if(context.native) {
      for(const root of [join(context.native.path,'src-tauri','target'),join(context.native.path,'src-tauri','gen','apple','build')]) {
        // Only binaries/packages outside disposable compiler caches are qualification inputs.
        for(const p of files(root,new Set(caches),true))if(nativeOutput(p,root))keep.push(p);
        receipt.keep_links.push(...bundleLinks(root,new Set(caches)));
      }
    }
    for(const p of [...new Set(keep)]) {
      noLinks(p);if(!lstatSync(p).isFile())throw Error('Retained path is not a file: '+p);
      const expected=(context.keep||[]).find(x=>x.path===p)?.sha256;
      const h=digest(p);if(expected&&h!==expected)throw Error('Retained digest mismatch: '+p);
      receipt.keep.push({path:p,sha256:h});
    }
    if(context.native) {
      const prior=context.native.preexisting_caches;
      const held=caches.filter(p=>!Array.isArray(prior)||prior.includes(p));
      for(const p of held)receipt.held.push({path:p,reason:'Pre-existing native cache is not registered as disposable'});
      if(held.length)throw Error('Preserved unregistered pre-existing native cache');
    }
    const disposable=[context.scratch,...caches];
    // Validate the ENTIRE deletion set before removing anything.
    for(const p of disposable) {
      noLinks(p);
      // rmSync unlinks nested symlinks/junctions; never traverse their destinations.
      files(p,new Set(),true);
      if(receipt.keep.some(k=>k.path===p||inside(p,k.path)))throw Error('Retained artifact overlaps deletion: '+p);
      if(p!==context.scratch&&!inside(join(context.native.path,'src-tauri','target'),p))throw Error('Cache outside owned native target');
    }
    for(const p of disposable) { if(existsSync(p))rmSync(p,{recursive:true,force:false});if(existsSync(p))throw Error('Removal not complete: '+p);receipt.removed.push(p); }
    for(const k of receipt.keep)if(!existsSync(k.path)||digest(k.path)!==k.sha256)throw Error('Retained artifact changed during cleanup: '+k.path);
    for(const link of receipt.keep_links)if(!lstatSync(link.path).isSymbolicLink()||readlinkSync(link.path)!==link.target||realpathSync(link.path)!==link.resolved)throw Error('Retained bundle link changed: '+link.path);
    for(const name of controls){const path=join(ownedRoot,name);if(existsSync(path))unlinkSync(path);}
    unlinkSync(context.owner);
    try{rmdirSync(ownedRoot);}catch(error){writeJson(context.owner,owner);throw error;}
    receipt.removed.push(ownedRoot);receipt.status='VERIFIED';
  } catch(error) {if(error.nativeProcessVisibility)receipt.native_process_visibility=error.nativeProcessVisibility;receipt.held.push({reason:String(error.message)});}
  receipt.free_after=freeBytes(context.evidence);writeJson(output,receipt);return receipt;
}
