# Copyright 2026 SecretoftheUniverse.com LLC. AGPL-3.0-only.
"""Owned native Linux package qualification producer; unreviewed binaries leave encrypted only."""
if not __debug__:
    raise RuntimeError('Optimized release runner prohibited')
from pathlib import Path
import argparse,hashlib,json,os,platform,re,shutil,signal,struct,subprocess,time,zipfile

def digest(path):
    h=hashlib.sha256()
    with Path(path).open('rb')as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()
def save(path,data):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(data,indent=2)+'\n')
def elf_arch(path):
    data=Path(path).read_bytes()[:64]
    if len(data)!=64 or data[:6]!=b'\x7fELF\x02\x01':raise RuntimeError('Expected little-endian ELF64')
    machine=struct.unpack_from('<H',data,18)[0]
    if machine not in(62,183):raise RuntimeError('Unenrolled ELF architecture')
    return 'x64'if machine==62 else'arm64'
def owner_check(root,expected):
    root=Path(root)
    if root.is_symlink()or not root.is_dir():raise RuntimeError('Owned root missing or linked')
    f=root/'OWNER.json'
    if f.is_symlink()or not f.is_file()or json.loads(f.read_bytes())!=expected:raise RuntimeError('Exact owner/source mismatch')
class Run:
    def __init__(self):
        e=os.environ;self.source=Path(e['GITHUB_WORKSPACE'])/'source';self.ops=Path(e['GITHUB_WORKSPACE'])/'ops';self.sha=e['REQUEST_SOURCE_SHA'];self.ref=e['REQUEST_SOURCE_REF'];self.arch=e['EXPECTED_ARCH'];self.run=e['GITHUB_RUN_ID'];self.attempt=e['GITHUB_RUN_ATTEMPT']
        if e['GITHUB_REPOSITORY']!='Adventures-OpenBQ/bdobb'or not re.fullmatch('[0-9a-f]{40}',self.sha)or not re.fullmatch(r'\d+',self.run)or not re.fullmatch(r'\d+',self.attempt)or self.arch not in['x64','arm64']:raise RuntimeError('Unenrolled source/run identity')
        self.temp=Path(e['RUNNER_TEMP']).resolve();self.root=self.temp/('bdobb-linux-'+self.run+'-'+self.attempt+'-'+self.arch);self.evidence=self.temp/'bdobb-linux-evidence';self.owner={'repo':e['GITHUB_REPOSITORY'],'run':self.run,'attempt':self.attempt,'source':self.sha,'arch':self.arch};self.log=None
    def own(self):owner_check(self.root,self.owner)
    def git(self,*args):return subprocess.check_output(['git','-C',str(self.source),*args],text=True).strip()
    def command(self,args,timeout=1800):
        print('RUN '+Path(str(args[0])).name+' '+str(args[1:3]),flush=True)
        with(self.root/'build.log').open('ab')as log:
            p=subprocess.Popen(list(map(str,args)),cwd=self.source,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
            try:
                code=p.wait(timeout=timeout)
                if code:raise RuntimeError('Build command failed: '+Path(str(args[0])).name)
            finally:
                self.stop_group(p)
    def group(self,pid):
        rows=subprocess.check_output(['ps','-eo','pid=,pgid=,uid=,stat='],text=True).splitlines();members=[r.split()for r in rows if len(r.split())==4 and r.split()[1]==str(pid)and not r.split()[3].startswith('Z')]
        if any(int(r[2])!=os.getuid()for r in members):raise RuntimeError('Owned process group ownership changed')
        return members
    def stop_group(self,p):
        p.poll()
        for sig,seconds in[(signal.SIGTERM,5),(signal.SIGKILL,5)]:
            if not self.group(p.pid):return
            os.killpg(p.pid,sig);until=time.monotonic()+seconds
            while self.group(p.pid)and time.monotonic()<until:time.sleep(.1)
        if self.group(p.pid):raise RuntimeError('Owned group teardown incomplete')
    def ui_processes(self):
        marker=('BDOBB_LINUX_QA_OWNER='+self.run+'-'+self.attempt+'-'+self.arch).encode();rows=[]
        for path in Path('/proc').iterdir():
            if not path.name.isdigit()or int(path.name)==os.getpid():continue
            try:
                if path.stat().st_uid!=os.getuid()or marker not in(path/'environ').read_bytes().split(b'\0'):continue
                comm=(path/'comm').read_text().strip()
                if comm in['bdobb','node','Xvfb','dbus-daemon','dbus-run-session','bwrap','xdg-dbus-proxy']or comm.startswith(('WebKit','at-spi')):rows.append(int(path.name))
            except(OSError,ProcessLookupError):continue
        return rows
    def stop_owned_ui(self):
        self.own()
        for sig in[signal.SIGTERM,signal.SIGKILL]:
            for pid in self.ui_processes():
                try:os.kill(pid,sig)
                except ProcessLookupError:pass
            until=time.monotonic()+5
            while self.ui_processes()and time.monotonic()<until:time.sleep(.1)
        if self.ui_processes():raise RuntimeError('Owned UI descendants remain')
    def preflight(self):
        allowed=['release/v'+str(x)for x in range(4,11)]+['main']
        if self.ref not in allowed or platform.system()!='Linux'or platform.machine()!=('x86_64'if self.arch=='x64'else'aarch64'):raise RuntimeError('Native enrolled Linux target required')
        if self.git('rev-parse','HEAD')!=self.sha or self.git('status','--porcelain'):raise RuntimeError('Source checkout mismatch or dirty')
        remote=self.git('ls-remote','origin','refs/heads/'+self.ref)
        if not remote or remote.split()[0]!=self.sha:raise RuntimeError('Public source branch drifted')
        free=shutil.disk_usage(self.temp).free;source_free=shutil.disk_usage(self.source).free
        save(self.evidence/'DISK-PREFLIGHT.json',{'source':self.sha,'arch':self.arch,'free_bytes':free,'source_free_bytes':source_free,'cold_required_bytes':40*1024**3})
        if min(free,source_free)<40*1024**3:raise RuntimeError('Cold native build requires 40 GiB free')
        if self.root.exists()or self.root.is_symlink():raise RuntimeError('Preserve preexisting owned root')
        self.root.mkdir();save(self.root/'OWNER.json',self.owner);(self.root/'scratch').mkdir();version=json.loads((self.source/'package.json').read_bytes())['version'];major=11 if self.ref=='main'else int(self.ref.removeprefix('release/v'))
        if version!=str(major)+'.0.0':raise RuntimeError('Wrong edition version')
        save(self.evidence/'PREFLIGHT.json',{'status':'EXACT_SOURCE_NATIVE_LINUX_PREFLIGHT_PASS','source':self.sha,'source_ref':self.ref,'source_tree':self.git('rev-parse','HEAD^{tree}'),'operations':os.environ['GITHUB_SHA'],'arch':self.arch,'version':version,'root':str(self.root),'free_bytes':free,'machine':platform.machine()})
        values={'CARGO_TARGET_DIR':str(self.root/'cargo'),'TMPDIR':str(self.root/'scratch'),'XDG_CONFIG_HOME':str(self.root/'profile/config'),'XDG_DATA_HOME':str(self.root/'profile/data'),'XDG_CACHE_HOME':str(self.root/'profile/cache'),'BDOBB_LINUX_QA_OWNER':self.run+'-'+self.attempt+'-'+self.arch,'APPIMAGE_EXTRACT_AND_RUN':'1'}
        with Path(os.environ['GITHUB_ENV']).open('a')as f:
            for key,value in values.items():f.write(key+'='+value+'\n')
    def build(self):
        self.own();pre=json.loads((self.evidence/'PREFLIGHT.json').read_bytes())
        if self.git('rev-parse','HEAD')!=self.sha or min(shutil.disk_usage(self.root).free,shutil.disk_usage(self.source).free)<30*1024**3:raise RuntimeError('Source or native reserve changed')
        host=subprocess.check_output(['rustc','-vV'],text=True);wanted='x86_64-unknown-linux-gnu'if self.arch=='x64'else'aarch64-unknown-linux-gnu'
        if 'host: '+wanted not in host:raise RuntimeError('Rust host is not native target')
        self.command(['pnpm','install','--frozen-lockfile'],600);pkg=json.loads((self.source/'package.json').read_bytes())
        if 'pivot:build'in pkg['scripts']:
            pins=json.loads((self.source/'scripts/pivot-toolchain.json').read_bytes())
            if pins['rust']!='1.98.1'or not re.fullmatch(r'0\.2\.\d+',pins['wasmBindgen']):raise RuntimeError('Unreviewed compiler contract')
            self.command(['cargo','+1.98.1','install','wasm-bindgen-cli','--version',pins['wasmBindgen'],'--locked','--root',self.root/'tools'],1800);os.environ['PIVOT_WASM_BINDGEN']=str(self.root/'tools/bin/wasm-bindgen');self.command(['pnpm','pivot:build'],1200);self.command(['pnpm','pivot:verify'],180)
        self.command(['pnpm','tauri','build','--bundles','deb,rpm,appimage'],5400);target=self.root/'cargo/release';binary=target/'bdobb'
        if elf_arch(binary)!=self.arch:raise RuntimeError('Compiled ELF target mismatch')
        packages=[]
        for directory,suffix in[('deb','.deb'),('rpm','.rpm'),('appimage','.AppImage')]:
            found=[x for x in(target/'bundle'/directory).iterdir()if x.is_file()and x.name.endswith(suffix)]
            if len(found)!=1 or pre['version']not in found[0].name:raise RuntimeError('Missing or ambiguous package '+directory)
            packages.append(found[0])
        deb,rpm,appimage=packages;deb_arch=subprocess.check_output(['dpkg-deb','--field',str(deb),'Architecture'],text=True).strip();rpm_arch=subprocess.check_output(['rpm','-qp','--qf','%{ARCH}',str(rpm)],text=True,stderr=subprocess.DEVNULL).strip()
        if deb_arch!=('amd64'if self.arch=='x64'else'arm64')or rpm_arch!=('x86_64'if self.arch=='x64'else'aarch64')or elf_arch(appimage)!=self.arch:raise RuntimeError('Native package architecture mismatch')
        unpacked=self.root/'installed-deb';self.command(['dpkg-deb','-x',deb,unpacked],120);installed=[f for f in unpacked.rglob('bdobb')if f.is_file()and not f.is_symlink()];assert len(installed)==1 and elf_arch(installed[0])==self.arch
        process=None;smoke={'status':'RUNNING','source':self.sha,'arch':self.arch,'installed_exe_sha256':digest(installed[0]),'seconds':30,'scope':'Actual installed DEB executable under isolated Xvfb, bounded native startup only; no desktop chart/provider/physical claim.'}
        try:
            with(self.root/'native-startup.log').open('wb')as log:
                process=subprocess.Popen(['dbus-run-session','--','xvfb-run','-a',str(installed[0])],cwd=self.root,stdout=log,stderr=subprocess.STDOUT,start_new_session=True);smoke['pid']=process.pid;time.sleep(30)
                if process.poll()is not None:raise RuntimeError('Installed native app exited during startup')
                main=[]
                for candidate in self.ui_processes():
                    try:
                        if Path('/proc/'+str(candidate)+'/exe').resolve()==installed[0].resolve():main.append(candidate)
                    except OSError:continue
                if len(main)!=1:raise RuntimeError('Actual installed app process is not alive')
                smoke['actual_app_pid']=main[0];smoke['status']='NATIVE_INSTALLED_STARTUP_PASS'
        finally:
            if process:self.stop_group(process)
            self.stop_owned_ui();smoke['owned_ui_descendants_closed']=True
            smoke['owned_group_closed']=not process or not self.group(process.pid);save(self.evidence/'NATIVE-SMOKE.json',smoke)
        delivery=self.root/'delivery';delivery.mkdir();shutil.copyfile(binary,delivery/'bdobb-native');shutil.copyfile(installed[0],delivery/'bdobb-installed-deb');[shutil.copyfile(f,delivery/f.name)for f in packages];shutil.copyfile(self.root/'build.log',delivery/'build.log');shutil.copyfile(self.root/'native-startup.log',delivery/'native-startup.log')
        proof={**pre,'status':'NATIVE_LINUX_PACKAGES_BUILT_STARTUP_PASS_PRIVACY_PENDING','native_exe_sha256':digest(binary),'packages':[{'name':f.name,'sha256':digest(f),'bytes':f.stat().st_size}for f in packages],'delivery_files':{f.name:{'sha256':digest(f),'bytes':f.stat().st_size}for f in delivery.iterdir()},'rust_host':host,'startup_receipt_sha256':digest(self.evidence/'NATIVE-SMOKE.json'),'mcp_bridge_feature':False,'defaults':'All release backend/auth/Rita/MCP VITE defaults cleared; native Polars macOS-only config not enabled.'};save(delivery/'BUILD-IDENTITY.json',proof);save(self.evidence/'BUILD-IDENTITY.json',proof)
    def package(self):
        self.own();delivery=self.root/'delivery'
        if not(delivery/'BUILD-IDENTITY.json').is_file():
            delivery=self.root/'failure-delivery';delivery.mkdir()
            for name in['build.log','native-startup.log']:
                if(self.root/name).is_file():shutil.copyfile(self.root/name,delivery/name)
            save(delivery/'DIAGNOSTIC-ONLY.json',{'status':'DIAGNOSTIC_ONLY_BUILD_NOT_QUALIFIED','source':self.sha,'arch':self.arch})
        else:
            proof=json.loads((delivery/'BUILD-IDENTITY.json').read_bytes());assert proof['source']==self.sha and proof['arch']==self.arch and len(proof['delivery_files'])==7
            for name,row in proof['delivery_files'].items():assert Path(name).name==name and digest(delivery/name)==row['sha256']
        raw=self.root/'delivery.zip'
        with zipfile.ZipFile(raw,'x',zipfile.ZIP_DEFLATED)as z:
            for f in sorted(delivery.iterdir()):assert f.is_file()and not f.is_symlink();z.write(f,f.name)
        cert=self.ops/'.github/qa/windows-current-release/recipient.pem';cipher=self.evidence/'delivery.cms';subprocess.run(['openssl','cms','-encrypt','-aes-256-gcm','-binary','-outform','DER','-in',str(raw),'-out',str(cipher),str(cert)],check=True)
        (self.evidence/'delivery.cms.sha256').write_text(digest(cipher)+'  delivery.cms\n');(self.evidence/'delivery.plaintext.sha256').write_text(digest(raw)+'  delivery.zip\n');save(self.evidence/'ENCRYPTION.json',{'status':'AUTHENTICATED_ENCRYPTION_COMPLETE','source':self.sha,'arch':self.arch,'plaintext_sha256':digest(raw),'ciphertext_sha256':digest(cipher),'public_recipient_sha256':digest(cert),'scope':'Only ciphertext/digests uploaded. Host complete recursive package/ELF/privacy admission required before public release.'})
    def cleanup(self):
        with Path(os.environ['GITHUB_ENV']).open('a')as f:f.write('TMPDIR='+str(self.temp)+'\n')
        result={'status':'VERIFIED','source':self.sha,'arch':self.arch,'removed':[],'held':[],'free_after':shutil.disk_usage(self.temp).free}
        if not self.root.exists():save(self.evidence/'STORAGE-CLOSEOUT.json',result);return
        self.own();active=[]
        for path in Path('/proc').iterdir():
            if not path.name.isdigit():continue
            try:
                if path.stat().st_uid!=os.getuid():continue
                env=(path/'environ').read_bytes().split(b'\0');comm=(path/'comm').read_text().strip()
                if ('BDOBB_LINUX_QA_OWNER='+self.run+'-'+self.attempt+'-'+self.arch).encode()in env and(comm in['cargo','rustc','cc','c++','clang','ld','ld.lld','node','bdobb','Xvfb']or comm.startswith('WebKit')):active.append({'pid':int(path.name),'comm':comm})
            except(OSError,ProcessLookupError):continue
        if active:result['held'].append({'reason':'Owned compiler/app still active; preserve caches/profile','processes':active})
        else:
            assert self.git('rev-parse','HEAD')==self.sha and shutil.rmtree.avoids_symlink_attacks
            targets=[self.root/'cargo',self.source/'crates/pivot-wasm/target']
            for target in targets:
                if not target.exists():continue
                if target.is_symlink():result['held'].append({'reason':'Linked target','path':str(target)});continue
                profiles=[target/'debug',target/'release']+[child/profile for child in target.iterdir()if child.is_dir()and not child.is_symlink()for profile in['debug','release']]
                for profile in profiles:
                    for leaf in['deps','incremental','build','.fingerprint']:
                        cache=profile/leaf
                        if not cache.exists():continue
                        if cache.is_symlink()or any(f.is_symlink()for f in cache.rglob('*')):result['held'].append({'reason':'Linked cache; preserve','path':str(cache)});continue
                        shutil.rmtree(cache);assert not cache.exists();result['removed'].append(str(cache))
            profile=self.root/'profile'
            if profile.exists():
                assert not profile.is_symlink()and shutil.rmtree.avoids_symlink_attacks;shutil.rmtree(profile);assert not profile.exists();result['removed'].append(str(profile))
            scratch=self.root/'scratch'
            if scratch.exists():
                assert not scratch.is_symlink()and shutil.rmtree.avoids_symlink_attacks;shutil.rmtree(scratch);assert not scratch.exists();result['removed'].append(str(scratch))
        delivery=self.root/'delivery';result['kept']={str(f.relative_to(self.root)):{'sha256':digest(f),'bytes':f.stat().st_size}for f in delivery.rglob('*')if f.is_file()}if delivery.exists()else{};result['free_after']=shutil.disk_usage(self.temp).free
        if result['held']:result['status']='INCOMPLETE'
        save(self.evidence/'STORAGE-CLOSEOUT.json',result)
        if result['held']:raise RuntimeError('Owned cleanup incomplete')
def main():
    a=argparse.ArgumentParser();a.add_argument('phase',choices=['preflight','build','package','cleanup']);args=a.parse_args();run=Run()
    def stop(*_):raise KeyboardInterrupt('Owned Linux phase interrupted')
    signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
    try:getattr(run,args.phase)()
    except BaseException as e:
        save(run.evidence/('FAILURE-'+args.phase+'.json'),{'status':'FAILED','phase':args.phase,'source':run.sha,'arch':run.arch,'error_type':type(e).__name__});raise
if __name__=='__main__':main()
