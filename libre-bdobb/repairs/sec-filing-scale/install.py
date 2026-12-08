"""Install reviewed SEC filing selection from OpenBB PR 7899 against pinned inputs."""
import hashlib
import json
from pathlib import Path
from sysconfig import get_path


def install(site):
    repair = Path(__file__).resolve().parent
    writes = []
    for entry in json.loads((repair / "manifest.json").read_text())["files"]:
        target = site / entry["path"]
        if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != entry["before"]:
            raise ValueError(f"Unexpected installed source for {entry['path']}")
        updated = (repair / "files" / entry["source"]).read_bytes()
        if hashlib.sha256(updated).hexdigest() != entry["after"]:
            raise ValueError(f"Unexpected replacement source for {entry['path']}")
        writes.append((target, updated))
    for target, updated in writes:
        target.write_bytes(updated)


if __name__ == "__main__":
    install(Path(get_path("purelib")))
