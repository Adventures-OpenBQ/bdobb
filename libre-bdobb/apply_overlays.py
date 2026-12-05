# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Apply reviewed, hash-bound Libre compatibility source overlays at image build time."""
from pathlib import Path, PurePosixPath
import hashlib,json,os,stat,sys,tempfile

def digest(data):return hashlib.sha256(data).hexdigest()

def apply_overlays(source_root, overlay_root, expected_commit=None):
    source_root=Path(source_root).resolve();overlay_root=Path(overlay_root).resolve()
    manifest=json.loads((overlay_root/'manifest.json').read_text())
    if expected_commit is not None and manifest.get('base_commit')!=expected_commit:
        raise ValueError('Libre overlays require the reviewed upstream commit; review them before repinning.')
    records=manifest.get('files');planned=[];seen=set();already=[]
    if not isinstance(records,list) or not records:raise ValueError('Missing overlay records.')
    for record in records:
        name=record.get('path');relative=PurePosixPath(name) if isinstance(name,str) else None
        if relative is None or relative.is_absolute() or str(relative)!=name or '..' in relative.parts or '\\' in name or name in seen:
            raise ValueError('Invalid or duplicate overlay path.')
        seen.add(name);target=source_root/name;payload=overlay_root/name
        if not target.resolve().is_relative_to(source_root) or not payload.resolve().is_relative_to(overlay_root):
            raise ValueError('Overlay path escapes its root.')
        data=payload.read_bytes()
        if digest(data)!=record.get('after'):raise ValueError('Overlay payload digest mismatch: '+name)
        if target.exists() and not target.is_file():raise ValueError('Overlay target is not a regular file: '+name)
        before=digest(target.read_bytes()) if target.exists() else None
        if before==record['after']:
            already.append(name);continue
        if before!=record.get('before'):raise ValueError('Unexpected upstream source: '+name)
        mode=stat.S_IMODE(target.stat().st_mode) if target.exists() else 0o644
        planned.append((target,data,mode))
    # Validate the entire set before writing any target. Each replacement is
    # atomic; an unsuccessful Docker build never produces a usable image layer.
    for target,data,mode in planned:
        target.parent.mkdir(parents=True,exist_ok=True)
        fd,name=tempfile.mkstemp(prefix='.libre-overlay-',dir=target.parent)
        try:
            with os.fdopen(fd,'wb') as stream:stream.write(data);os.fchmod(stream.fileno(),mode)
            os.replace(name,target)
        finally:
            if os.path.exists(name):os.unlink(name)
    return {'applied':[str(t.relative_to(source_root)) for t,_,_ in planned],'already_applied':already}

if __name__=='__main__':
    print(json.dumps(apply_overlays(sys.argv[1],sys.argv[2],sys.argv[3])))
