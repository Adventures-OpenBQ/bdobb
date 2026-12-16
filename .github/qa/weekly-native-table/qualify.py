# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
"""Native AMD64 current table HTTP qualification; bounded logs only, no image upload."""
if not __debug__:raise RuntimeError('Optimized qualification prohibited')
from pathlib import Path
import hashlib,json,os,platform,subprocess,sys,signal,time,shutil
root=Path.cwd();line=sys.argv[1]
inputs={'v9':('3bc11a7ccdef7e360afc436c1bed48e5444e5e8c','27ad1e26741aab88641a15f4af76825e10f9c573','5932102a0ba12ef05fcd214398082790d81df5642f26fbc8b9d7a29075802134','19d292de9eda17dba7ced9dc3881d0616730001d'),'v10':('b09d28f88edfa0b95629290cec0fa56059e829c0','89295771c3ea4bc9966e650934ec1c6b84118a07','357ff12e0c6407260814b446ea31d4fb77a2d8aeecc6dec3f588554aee25b342','2f25520ac8ee8e6e58938f2fd4dada000ab60861'),'main':('2675c6f1b9d00a6e3a6ae3b98c080c1d4707aee1', 'bb2f6e034605d97762643c797224113211598edd', '9fc1f280c9561d214dd6818524edd9e36a151b2138dbd5fac4dc383079719c73', '98baa18f05a59d0f2b830d5e05c0b681fa2d693d')};S,T,A,B=inputs[line];assert platform.system()=='Linux'and platform.machine()=='x86_64'
H=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();out=root/'qualification-diagnostics';out.mkdir();ctx=root/'table-context';manifest=json.loads((ctx/'.table-source.json').read_bytes());assert manifest['revision']==S and manifest['tree']==T and manifest['sourceArchiveSha256']==A;assert subprocess.check_output(['git','-C','backend','rev-parse','HEAD'],text=True).strip()==B;original=ctx/'deploy/table-service/Dockerfile';assert H(original)=='e3a9e2cd0cd5d96d8be057f2084f14566180b5f89f09ff913b6ffaa3784a2fe4';suffix=root/'.github/qa/weekly-native-table/http-qa-suffix.dockerfile';dockerfile=out/'Dockerfile';dockerfile.write_bytes(original.read_bytes()+suffix.read_bytes());(out/'source.json').write_bytes((ctx/'.table-source.json').read_bytes())
source_root=root/'input-source'
assert subprocess.check_output(['git','-C',str(source_root),'rev-parse','HEAD'],text=True).strip()==S
assert subprocess.check_output(['git','-C',str(source_root),'rev-parse',S+'^{tree}'],text=True).strip()==T
assert hashlib.sha256(subprocess.check_output(['git','-C',str(source_root),'archive','--format=tar',S])).hexdigest()==A
expected={}
for row in subprocess.check_output(['git','-C',str(source_root),'ls-tree','-rz',S]).split(b'\0'):
 if not row:continue
 meta,path=row.split(b'\t');mode,kind,oid=meta.decode().split();assert kind=='blob';expected[path.decode()]=(int(mode,8)&0o111,oid)
actual={}
for p in ctx.rglob('*'):
 assert not p.is_symlink()
 if not p.is_file():continue
 n=str(p.relative_to(ctx))
 if n=='.table-source.json':continue
 b=p.read_bytes();actual[n]=(p.stat().st_mode&0o111,hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest())
assert actual==expected
daemon=json.loads(subprocess.check_output(['docker','info','--format','{"os":{{json .OSType}},"architecture":{{json .Architecture}}}']));assert daemon['os']=='linux'and daemon['architecture']in['x86_64','amd64'];(out/'native-platform.json').write_text(json.dumps({'host':platform.machine(),'os':platform.system(),'daemon':daemon},indent=2)+'\n');name='bdobb-weekly-'+line+'-'+os.environ['GITHUB_RUN_ID'];label='com.bdobb.qa.operation='+name;image=name+':qa';procs=[];code=1;docker_root=Path(subprocess.check_output(['docker','info','--format','{{.DockerRootDir}}'],text=True).strip());free_before={'host':shutil.disk_usage(root).free,'daemon':shutil.disk_usage(docker_root).free};assert min(free_before.values())>=30*1024**3
assert not subprocess.check_output(['docker','ps','-aq','--filter','label='+label],text=True).strip()
def interrupted(*_):raise KeyboardInterrupt('Owned QA interrupted')
signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
def run(n,args,timeout=3000):
 with (out/(n+'.log')).open('w')as log:
  old=signal.pthread_sigmask(signal.SIG_BLOCK,{signal.SIGTERM,signal.SIGINT})
  try:p=subprocess.Popen(args,stdout=log,stderr=subprocess.STDOUT,start_new_session=True);procs.append(p)
  finally:signal.pthread_sigmask(signal.SIG_SETMASK,old)
  deadline=time.monotonic()+timeout
  while p.poll()is None:
   if time.monotonic()>deadline or min(shutil.disk_usage(root).free,shutil.disk_usage(docker_root).free)<30*1024**3:raise RuntimeError('QA deadline/diskfloor')
   time.sleep(1)
  if p.returncode:raise RuntimeError('Inspect '+n+'.log')
 return (out/(n+'.log')).read_text()
try:
 run('build',['docker','build','--platform','linux/amd64','--progress','plain','--label',label,'--build-arg','BDOBB_SOURCE_REVISION='+S,'--build-arg','BDOBB_SOURCE_TREE='+T,'--target','heading-http-qa','--iidfile',str(out/'image.id'),'-f',str(dockerfile),'-t',image,str(ctx)])
 iid=(out/'image.id').read_text().strip();info=json.loads(subprocess.check_output(['docker','image','inspect','--format','{"os":{{json .Os}},"architecture":{{json .Architecture}},"user":{{json .Config.User}},"owner":{{json (index .Config.Labels "com.bdobb.qa.operation")}}}',iid]));assert info=={'os':'linux','architecture':'amd64','user':'10001:10001','owner':name}
 log=run('http-runtime',['docker','run','--rm','--name',name,'--label',label,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--cpus','2','--pids-limit','128','--tmpfs','/tmp:rw,nosuid,nodev,size=67108864,mode=1777','--entrypoint','sh',iid,'-c','id; uname -m; sha256sum /runtime/server/table-ingest/dist/child.mjs /target/release/pivot-native-worker /target/release/table-service; /qa/http-tests --test-threads=1 && /qa/temporal-tests --test-threads=1'],180)
 assert 'uid=10001'in log and '\nx86_64\n'in log and 'test result: ok. 14 passed; 0 failed'in log and 'heading_reads_preserve_group_identity_without_values_or_selection ... ok'in log
 assert line=='main'and 'retained_execution_import_filters_outside_page_one_and_exports_exactly ... ok'in log and 'test result: ok. 1 passed; 0 failed'in log and '30134410c8342a2a30c0c792f2d8aa3fe7c9324492e6009fedba2787b9c623f6'in log
 result={'status':'NATIVE_LINUX_AMD64_MAIN_HTTP14_TEMPORAL1_PASS','source':S,'tree':T,'backend':B,'image':iid,'daemon':daemon,'host':platform.machine(),'http_tests_passed':14,'temporal_tests_passed':1,'network':'none','memory_bytes':536870912,'uid':'10001:10001','no_host_ports':True,'no_provider_keys':True,'archive_uploaded':False,'run_id':os.environ['GITHUB_RUN_ID'],'workflow_sha':os.environ['GITHUB_SHA'],'files_sha256':{str(p.relative_to(root)):H(p)for p in[out/'http-runtime.log',out/'build.log',out/'native-platform.json',out/'source.json',dockerfile,suffix,Path(__file__)]}};code=0
finally:
 signal.signal(signal.SIGTERM,signal.SIG_IGN);signal.signal(signal.SIGINT,signal.SIG_IGN);errors=[]
 for p in procs:
  try:
   def members():
    p.poll();rows=[r.split()for r in subprocess.check_output(['ps','-axo','pid=,pgid=,uid=,stat='],text=True).splitlines()];group=[r for r in rows if len(r)==4 and r[1]==str(p.pid)and not r[3].startswith('Z')];assert all(r[2]==str(os.getuid())for r in group);return group
   if members():
    os.killpg(p.pid,signal.SIGTERM);end=time.monotonic()+10
    while members()and time.monotonic()<end:time.sleep(.05)
    if members():os.killpg(p.pid,signal.SIGKILL)
    if p.poll()is None:p.wait(timeout=10)
    end=time.monotonic()+5
    while members()and time.monotonic()<end:time.sleep(.05)
    if members():raise RuntimeError('Owned descendant remains')
  except BaseException as e:errors.append(type(e).__name__)
 q=subprocess.run(['docker','container','inspect','--format','{{index .Config.Labels "com.bdobb.qa.operation"}}',name],capture_output=True,text=True)
 if q.returncode==0:
  if q.stdout.strip()!=name:errors.append('Owner changed')
  elif subprocess.run(['docker','rm','-f',name],capture_output=True).returncode:errors.append('Owned removal failed')
 elif 'No such'not in q.stderr:errors.append('Absence unverified')
 q=subprocess.run(['docker','ps','-aq','--filter','label='+label],capture_output=True,text=True)
 if q.returncode or q.stdout.strip():errors.append('Owned resources remain')
 (out/'CLEANUP.json').write_text(json.dumps({'status':'VERIFIED'if not errors else'INCOMPLETE','errors':errors,'image_retained_for_runner_lifetime':True,'no_image_archive_created':True,'free_before':free_before,'free_after':{'host':shutil.disk_usage(root).free,'daemon':shutil.disk_usage(docker_root).free}},indent=2)+'\n')
 if errors:raise RuntimeError('Owned QA cleanup incomplete')
if code:raise SystemExit(code)
result['cleanup_sha256']=H(out/'CLEANUP.json');(out/'RESULT.json').write_text(json.dumps(result,indent=2)+'\n')
