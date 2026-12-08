"""Read-only elevated identity control against a uniquely owned actual executable."""
from pathlib import Path
import os,subprocess,shutil,json,tempfile,hashlib
if not __debug__:raise RuntimeError('Optimization prohibited')
assert os.environ['GITHUB_ACTIONS']=='true' and os.environ['RUNNER_ENVIRONMENT']=='github-hosted';C=Path.cwd();exe=C/'.hosted-process-identity-control';assert not exe.exists();shutil.copyfile('/usr/bin/sleep',exe);exe.chmod(0o700);p=None
try:
 p=subprocess.Popen([str(exe),'30']);module=C/'harness/scripts/official-build/process-inspection.mjs'
 code="import{privileged}from"+json.dumps(module.as_uri())+";const p=process.argv[1];const exe=privileged('/proc/'+p+'/exe',{code:'EACCES'});if(exe!==process.argv[2])throw Error('Actual owned executable identity mismatch');console.log('READONLY_ACTUAL_EXECUTABLE_CONTROL_PASS');"
 subprocess.run(['node','--input-type=module','-e',code,str(p.pid),str(exe)],check=True);assert p.poll() is None
finally:
 try:
  if p is not None:
   if p.poll() is None:p.terminate()
   try:p.wait(timeout=10)
   except subprocess.TimeoutExpired:p.kill();p.wait(timeout=10)
 finally:
  if (p is None or p.poll() is not None) and exe.exists():exe.unlink()
assert not exe.exists();print('OWNED_PROCESS_CONTROL_CLEANED')
