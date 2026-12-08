"""Close owned hosted-build storage even after a failed build; never delete whole targets."""
from pathlib import Path
import os,json,subprocess,hashlib,shutil,sys
if not __debug__:raise RuntimeError('Optimization prohibited')
h=lambda p:hashlib.file_digest(Path(p).open('rb'),'sha256').hexdigest()
def extra_cleanup(source,keep):
 source=Path(source).resolve();root=source/'crates/pivot-wasm/target';caches=[]
 for parent in [root,*root.parents]:
  if parent==source:break
  assert not parent.is_symlink()
 if root.exists():
  profiles=[root/'release',root/'debug']
  for child in root.iterdir():
   assert not child.is_symlink()
   if child.is_dir():profiles.extend([child/'release',child/'debug'])
  for profile in profiles:
   for name in ['deps','incremental','build','.fingerprint']:
    candidate=profile/name;assert not candidate.is_symlink()
    if candidate.exists():caches.append(candidate)
 for k in keep:assert Path(k['path']).is_file() and h(k['path'])==k['sha256']
 for p in caches:
  assert p.is_relative_to(root) and p.is_dir() and not p.is_symlink()
  for parent in [p,*p.parents]:
   if parent==source:break
   assert not parent.is_symlink()
  assert not any(Path(k['path'])==p or Path(k['path']).is_relative_to(p) for k in keep)
 for p in caches:shutil.rmtree(p);assert not p.exists()
 for k in keep:assert Path(k['path']).is_file() and h(k['path'])==k['sha256']
 return [str(p.relative_to(source)) for p in caches]
def main():
 C=Path.cwd().resolve();diag=C/'diagnostics';diag.mkdir(exist_ok=True);context_path=Path(os.environ['BDOBB_STORAGE_CONTEXT']);context=json.loads(context_path.read_text());assert Path(context['native']['path']).resolve()==C and context['native']['head']==os.environ['EXPECTED_SOURCE'];assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==os.environ['EXPECTED_SOURCE'];keep=[]
 for root in [C/'encrypted-stage',C/'src/lib/tableExecution/rust/generated']:
  if root.exists():keep.extend({'path':str(p.resolve()),'sha256':h(p)} for p in root.rglob('*') if p.is_file())
 bundle=C/'src-tauri/target'/os.environ['EXPECTED_TARGET']/'release/bundle'
 if bundle.exists():keep.extend({'path':str(p.resolve()),'sha256':h(p)} for p in bundle.rglob('*') if p.is_file() and p.name.endswith(('.exe','.msi','.rpm','.deb','.AppImage')))
 keep_file=Path(context['evidence'])/'KEEP.json';keep_file.write_text(json.dumps(keep,indent=2)+'\n');before=shutil.disk_usage(C).free;code=0 if os.environ.get('BUILD_JOB_STATUS')=='success' else 1;result={'status':'INCOMPLETE','source':os.environ['EXPECTED_SOURCE'],'target':os.environ['EXPECTED_TARGET'],'run_id':os.environ['GITHUB_RUN_ID'],'free_before_extra':before,'retained_encrypted_delivery':(C/'encrypted-stage/TRANSFER.json').exists()}
 try:
  preload=C/'harness/scripts/official-build/process-inspection.mjs';node=['node'];node_env=os.environ.copy()
  if sys.platform=='linux':node+=['--import',str(preload)];node_env['BDOBB_HOSTED_PROCESS_INSPECTION']='1';result['readonly_process_inspection_sha256']=h(preload)
  finished=subprocess.run([*node,'scripts/test-storage-cli.mjs','finish','--context',str(context_path),'--keep',str(keep_file),'--exit-code',str(code)],check=False,env=node_env)
  native=Path(context['evidence'])/'STORAGE-CLOSEOUT.json';n=json.loads(native.read_text());result['native_closeout_sha256']=h(native);result['native_closeout_status']=n['status'];result['held']=n.get('held',[]);shutil.copy2(native,diag/'NATIVE-STORAGE-CLOSEOUT.json');assert finished.returncode==0 and n['status']=='VERIFIED';result['extra_wasm_cache_paths_removed']=extra_cleanup(C,n['keep']);result['retained_hashes_verified_after_extra_cleanup']=len(n['keep'])
  # The hosted runner is dedicated to this job, and no later build step runs.
  busy=subprocess.check_output([*node,'--input-type=module','-e','import{nativeBusy}from"./scripts/test-storage.mjs";console.log(nativeBusy(process.cwd()))'],text=True,env=node_env).strip();assert busy=='false';result['owned_compilers_and_app_closed']=True;result['status']='VERIFIED'
 finally:
  result['free_after']=shutil.disk_usage(C).free;(diag/'STORAGE-CLOSEOUT.json').write_text(json.dumps(result,indent=2)+'\n')
 if result['status']!='VERIFIED':raise RuntimeError('Hosted native closeout incomplete')
if __name__=='__main__':main()
