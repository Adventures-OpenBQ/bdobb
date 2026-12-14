"""Exact-source installer controls; no provider/network access."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("treasury_install", ROOT / "install.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
ENTRY = json.loads((ROOT / "manifest.json").read_text())["files"][0]

class Installer(unittest.TestCase):
    def test_exact_source_and_second_application_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            target = site / ENTRY["path"]
            target.parent.mkdir(parents=True)
            target.write_bytes((ROOT / "tests/original.py").read_bytes())
            module.apply(site)
            self.assertEqual(hashlib.sha256(target.read_bytes()).hexdigest(), ENTRY["after"])
            with self.assertRaises(ValueError): module.apply(site)

    def test_missing_mismatch_and_symlink_refused(self):
        for kind in ("missing", "mismatch", "symlink"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as directory:
                site = Path(directory)
                target = site / ENTRY["path"]
                target.parent.mkdir(parents=True)
                outside = site / "outside.py"
                outside.write_bytes((ROOT / "tests/original.py").read_bytes())
                if kind == "mismatch": target.write_bytes(b"unreviewed")
                if kind == "symlink": target.symlink_to(outside)
                before = outside.read_bytes()
                with self.assertRaises(ValueError): module.apply(site)
                self.assertEqual(outside.read_bytes(), before)
if __name__ == "__main__": unittest.main()
