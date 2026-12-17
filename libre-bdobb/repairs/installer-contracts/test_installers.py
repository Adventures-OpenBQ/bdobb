"""Apply real installers to frozen public source; never import provider models."""
# Copyright 2026 Adventures in OpenBQ. SPDX-License-Identifier: AGPL-3.0-only
import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent
CASES = json.loads((ROOT / "manifest.json").read_text())["installers"]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(case):
    source = ROOT.parent / case["module"]
    spec = importlib.util.spec_from_file_location("installer_under_test", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def seed(site, case):
    for entry in case["files"]:
        data = (ROOT / "fixtures" / entry["fixture"]).read_bytes()
        if digest(data) != entry["before"]:
            raise AssertionError("Changed original fixture: " + entry["fixture"])
        target = site / entry["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def snapshot(site):
    return {str(p.relative_to(site)): ("link", str(p.readlink())) if p.is_symlink()
            else ("file", p.read_bytes()) for p in site.rglob("*") if p.is_file() or p.is_symlink()}


class InstallerContracts(unittest.TestCase):
    def test_exact_source_and_independent_postimages(self):
        self.assertEqual(len(CASES), 5)
        self.assertEqual(sum(len(c["files"]) for c in CASES), 7)
        for case in CASES:
            with self.subTest(module=case["module"]), tempfile.TemporaryDirectory() as directory:
                site = Path(directory)
                seed(site, case)
                load(case).apply(site)
                for entry in case["files"]:
                    result = (site / entry["path"]).read_bytes()
                    self.assertEqual(digest(result), entry["after"])
                    ast.parse(result)

    def test_second_application_refuses_without_changes(self):
        for case in CASES:
            with self.subTest(module=case["module"]), tempfile.TemporaryDirectory() as directory:
                site = Path(directory)
                seed(site, case)
                module = load(case)
                module.apply(site)
                before = snapshot(site)
                with self.assertRaises((ValueError, OSError)):
                    module.apply(site)
                self.assertEqual(snapshot(site), before)

    def test_each_missing_changed_or_linked_input_refuses_without_writes(self):
        for case in CASES:
            for entry in case["files"]:
                for kind in ("missing", "changed", "symlink"):
                    with self.subTest(module=case["module"], path=entry["path"], kind=kind), \
                            tempfile.TemporaryDirectory() as directory:
                        site = Path(directory)
                        seed(site, case)
                        target = site / entry["path"]
                        if kind == "missing":
                            target.unlink()
                        elif kind == "changed":
                            target.write_bytes(target.read_bytes() + b"\n# changed fixture\n")
                        else:
                            outside = site / "unrelated-original.py"
                            outside.write_bytes(target.read_bytes())
                            target.unlink()
                            target.symlink_to(outside)
                        before = snapshot(site)
                        with self.assertRaises((ValueError, OSError)):
                            load(case).apply(site)
                        self.assertEqual(snapshot(site), before)


if __name__ == "__main__":
    unittest.main()
