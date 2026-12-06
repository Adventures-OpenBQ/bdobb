"""Keep exact public Deribit settlement shutdown errors visible to callers."""
import hashlib
import json
from pathlib import Path,PurePosixPath
from sysconfig import get_path

def apply(site):
    root=Path(__file__).resolve().parent
    files=json.loads((root/'manifest.json').read_text())['files']
    writes=[]
    for entry in files:
        relative=PurePosixPath(entry['path'])
        if relative.is_absolute() or '..' in relative.parts or str(relative)!=entry['path']:
            raise ValueError('Unexpected provider target path')
        target=site/entry['path']
        if target.is_symlink() or not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest()!=entry['before']:
            raise ValueError('Unexpected original Deribit provider source')
        updated=(root/'files'/entry['source']).read_bytes()
        if hashlib.sha256(updated).hexdigest()!=entry['after']:
            raise ValueError('Unexpected corrected Deribit provider source')
        writes.append((target,updated))
    for target,updated in writes:target.write_bytes(updated)

if __name__=='__main__':apply(Path(get_path('purelib')))
