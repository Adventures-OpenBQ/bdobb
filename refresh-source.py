# Copyright 2026 SecretoftheUniverse.com LLC.
# SPDX-License-Identifier: AGPL-3.0-only
"""Rebind source-offer.json and SOURCE-MANIFEST.json to the staged tree.

    python3 -B refresh-source.py [BASE_COMMIT]

Commit the source change first (BASE_COMMIT defaults to HEAD), stage any other edit that
belongs in the offer (SOURCE_README.md), run this, then commit the two files it rewrites.
CI's source-records job fails until they match. Publishing the archive the offer links
to is a separate step.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
import source_bundle as sb

root = Path(__file__).resolve().parent
base = sys.argv[1] if len(sys.argv) > 1 else subprocess.check_output(
    ['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
with tempfile.TemporaryDirectory() as tmp:
    # The index, not the working tree: untracked and ignored files are not source.
    subprocess.run(['git', 'checkout-index', '-a', f'--prefix={tmp}/'], cwd=root, check=True)
    offer = json.loads(Path(tmp, 'source-offer.json').read_text())
    dependencies = json.loads(Path(tmp, 'SOURCE-MANIFEST.json').read_text())['thirdPartySources']
    source = sb.tree_identity(tmp)
    name = f"bdobb-{offer['release']}-agpl-{source[:12]}-source.tar.gz"
    offer.update(baseCommit=base, sourceId=source, archiveFilename=name, archiveUrl=(
        f"https://github.com/Adventures-OpenBQ/bdobb/releases/download/agpl-{offer['release']}-{source[:12]}/{name}"))
    Path(tmp, 'source-offer.json').write_text(json.dumps(offer, indent=2) + '\n')
    manifest = sb.make_manifest(tmp, offer, dependencies)
    Path(tmp, 'SOURCE-MANIFEST.json').write_text(json.dumps(manifest, indent=2) + '\n')
    sb.verify_tree(tmp)
    for generated in sb.GENERATED:
        shutil.copyfile(Path(tmp, generated), root / generated)
print('Rebound', offer['release'], source, 'to', base)
