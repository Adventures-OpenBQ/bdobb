"""Seal raw runner packages for owner-held decryption and offline qualification."""
from pathlib import Path
import hashlib,json,subprocess,tarfile,tempfile,os,platform,shutil,sys
if not __debug__:raise RuntimeError('Optimization prohibited')
C=Path.cwd();S=os.environ['EXPECTED_SOURCE'];T=os.environ['EXPECTED_TARGET'];V=os.environ['EXPECTED_VERSION'];assert len(S)==40 and all(c in '0123456789abcdef' for c in S)
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==S
subprocess.run(['git','diff','--exit-code','HEAD','--'],check=True,stdout=subprocess.DEVNULL)
subprocess.run(['git','diff','--cached','--exit-code','HEAD','--'],check=True,stdout=subprocess.DEVNULL)
assert json.loads((C/'package.json').read_text())['version']==V
assert T in ['x86_64-pc-windows-msvc','x86_64-unknown-linux-gnu','aarch64-unknown-linux-gnu']
B=C/'src-tauri/target'/T/'release/bundle';extensions=['.exe','.msi'] if 'windows' in T else ['.deb','.rpm','.AppImage'];files=[]
for ext in extensions:
 matches=[p for p in B.rglob('*') if p.is_file() and p.name.endswith(ext)];assert len(matches)==1,(ext,len(matches));files.extend(matches)
assert len({p.name for p in files})==len(files)
h=lambda p:hashlib.file_digest(p.open('rb'),'sha256').hexdigest();out=C/'encrypted-stage';out.mkdir();cert=C/'harness/scripts/official-build/delivery-certificate.pem';assert cert.is_file()
locks=subprocess.check_output(['git','ls-files','pnpm-lock.yaml','*Cargo.lock'],text=True).splitlines()
lock_hashes={p:h(C/p) for p in locks}
native=C/'src-tauri/target'/T/'release'/('bdobb.exe' if 'windows' in T else 'bdobb');assert native.is_file()
from elf_identity import identity as elf_identity
receipt={'native_executable_sha256':h(native),'native_elf_identity':elf_identity(native.read_bytes()) if 'linux' in T else None,'lock_sha256':lock_hashes,'source':S,'target':T,'version':V,'runner_os':platform.system(),'runner_arch':platform.machine(),'run_id':os.environ['GITHUB_RUN_ID'],'run_attempt':os.environ['GITHUB_RUN_ATTEMPT'],'packages':{p.name:{'sha256':h(p),'bytes':p.stat().st_size} for p in files},'raw_privacy':'NOT_YET_QUALIFIED_ENCRYPTED_TRANSFER_ONLY','smoke_evidence':'Successful native startup step in the bound dedicated Actions run; native executable digest recorded above'}
with tempfile.TemporaryDirectory(prefix='bdobb-installer-transfer-',dir=os.environ['RUNNER_TEMP']) as td:
 archive=Path(td)/'packages.tar';r=Path(td)/'BUILD.json';r.write_text(json.dumps(receipt,indent=2)+'\n')
 with tarfile.open(archive,'w') as tar:
  for p in files:tar.add(p,arcname=p.name,recursive=False)
  tar.add(r,arcname='BUILD.json',recursive=False)
 rawsha=h(archive);cipher=out/'packages.cms';openssl=shutil.which('openssl')
 if not openssl and platform.system()=='Windows':openssl=r'C:\Program Files\Git\usr\bin\openssl.exe'
 subprocess.run([openssl,'cms','-encrypt','-binary','-aes-256-cbc','-in',str(archive),'-outform','DER','-out',str(cipher),str(cert)],check=True)
 transfer={'source':S,'target':T,'version':V,'run_id':receipt['run_id'],'run_attempt':receipt['run_attempt'],'plaintext_sha256':rawsha,'ciphertext_sha256':h(cipher),'recipient_certificate_sha256':h(cert),'packages':receipt['packages'],'privacy_status':'ENCRYPTED_ONLY_PENDING_LOCAL_RECURSIVE_SCAN'}
 (out/'TRANSFER.json').write_text(json.dumps(transfer,indent=2)+'\n')
# Every build is an ephemeral hosted runner; no scratch/raw archive upload.
