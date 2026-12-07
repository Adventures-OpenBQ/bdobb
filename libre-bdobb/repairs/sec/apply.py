"""Install the reviewed FINRA files atomically at image build."""
import hashlib
import json
import sysconfig
from pathlib import Path

root = Path(__file__).resolve().parent
site = Path(sysconfig.get_path("purelib"))
changes = []
for name, hashes in json.loads((root / "manifest.json").read_text()).items():
    dest = site / name
    data = (root / "files" / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != hashes["after"]:
        raise SystemExit(f"Unexpected overlay source: {name}")
    before = hashlib.sha256(dest.read_bytes()).hexdigest() if dest.exists() else None
    if before != hashes["before"]:
        raise SystemExit(f"Unexpected installed source: {name}")
    changes.append((dest, data))
for dest, data in changes:
    dest.write_bytes(data)
