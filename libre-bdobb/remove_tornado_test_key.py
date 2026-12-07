# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
"""Remove Tornado 6.6.1's public HTTPS test key from the dependency install layer."""
import hashlib
import os
from pathlib import Path
import stat
import sysconfig

EXPECTED_SHA256 = "2c95ec86909e3299af80778674140159a44c2b8c8422f31a82e81d40572f0c74"


def remove_fixture(site: Path) -> None:
    path = site / "tornado/test/test.key"
    if path.resolve(strict=True) != path:
        raise ValueError("Unexpected symlink in Tornado fixture path.")
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("Tornado fixture must be a regular file.")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != EXPECTED_SHA256:
            raise ValueError("Unreviewed Tornado fixture digest.")
        if not os.path.samestat(os.fstat(handle.fileno()), path.lstat()):
            raise ValueError("Tornado fixture changed during validation.")
        path.unlink()


if __name__ == "__main__":
    remove_fixture(Path(sysconfig.get_path("purelib")).resolve(strict=True))
