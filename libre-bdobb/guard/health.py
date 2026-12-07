# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
"""Check both local discovery endpoints under the configured guard authentication."""
import os
from urllib.request import Request, urlopen


def check(env=os.environ, opener=urlopen):
    token = env.get("LIBRE_GUARD_TOKEN", "").strip()
    headers = {"X-Libre-Token": token} if token else {}
    for setting, default in (("LIBRE_GUARD_DATA_PORT",7900), ("LIBRE_GUARD_VIEWS_PORT",7950)):
        port = int(env.get(setting, default))
        req = Request(f"http://127.0.0.1:{port}/widgets.json", headers=headers)
        with opener(req, timeout=8) as response:
            response.read(1)


if __name__ == "__main__":
    check()
