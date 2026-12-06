# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
"""Omit two reviewed scraped records while retaining the other raw JSONL bytes in order."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sysconfig
import tempfile
import zipfile

ZIP_SHA = "8cf42ece815b3496382639d346981cb7771124b095f17780eff2a7ecc3063f76"
MEMBER_SHA = "d71248d43e79b57dde8c56b2bec5f99011a911512c4fca19d7a5cf401cb35438"
OMIT = {"46736d0f43f8442d48f00ed288ee42f38d37b5340a3771fc27cb4fb167416d23", "6f8a8d60a6b5c0712e19b518b59002184d3776b27d52be52285d55cefe5be4ee"}
RETAIN_SHA = "3ada483fa40b4439a1dd369a761e3216b179fad9099bc5dc6f8854a21a569869"
RETAIN_COUNT = 326131
MEMBER = "user_agents.jl"


def filter_archive(path: Path) -> None:
    if path.resolve(strict=True) != path or not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("Expected a regular corpus file.")
    mode = stat.S_IMODE(path.stat().st_mode)
    with path.open("rb") as original:
        if hashlib.file_digest(original,"sha256").hexdigest() != ZIP_SHA:
            raise ValueError("Unreviewed user-agent archive.")
        original.seek(0)
        with zipfile.ZipFile(original) as source:
            if source.namelist() != [MEMBER]:
                raise ValueError("Unexpected members in user-agent archive.")
            fd, name = tempfile.mkstemp(dir=path.parent, prefix=".user-agents-")
            os.close(fd)
            temporary = Path(name)
            try:
                input_hash = hashlib.sha256()
                retained_hash = hashlib.sha256()
                count = 0
                seen = set()
                # Fixed ZIP timestamp, platform, permissions, compression and empty extra fields.
                info = zipfile.ZipInfo(MEMBER, date_time=(1980,1,1,0,0,0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                with zipfile.ZipFile(temporary,"w") as target, source.open(MEMBER) as src, target.open(info,"w") as dst:
                    for line in src:
                        input_hash.update(line)
                        row = json.loads(line)
                        if not isinstance(row,dict) or not isinstance(row.get("user_agent"),str):
                            raise ValueError("Invalid user-agent record.")
                        identity = hashlib.sha256(line).hexdigest()
                        if identity in OMIT:
                            if identity in seen:
                                raise ValueError("Duplicate reviewed record.")
                            seen.add(identity)
                            continue
                        dst.write(line)
                        retained_hash.update(line)
                        count += 1
                if (input_hash.hexdigest() != MEMBER_SHA or seen != OMIT or
                        count != RETAIN_COUNT or retained_hash.hexdigest() != RETAIN_SHA):
                    raise ValueError("User-agent records differ from reviewed input.")
                with zipfile.ZipFile(temporary) as check, check.open(MEMBER) as member:
                    if hashlib.file_digest(member,"sha256").hexdigest() != RETAIN_SHA:
                        raise ValueError("Repacked corpus failed verification.")
                temporary.chmod(mode)
                os.replace(temporary,path)
            finally:
                temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    site = Path(sysconfig.get_path("purelib")).resolve(strict=True)
    filter_archive(site / "random_user_agent/data/user_agents.zip")
