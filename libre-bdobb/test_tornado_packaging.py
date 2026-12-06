# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import remove_tornado_test_key as cleanup


class PackagingTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name).resolve()
        self.key = self.site / "tornado/test/test.key"
        self.key.parent.mkdir(parents=True)
        fixture = b"synthetic packaging control"
        self.key.write_bytes(fixture)
        override = patch.object(cleanup, "EXPECTED_SHA256", hashlib.sha256(fixture).hexdigest())
        override.start()
        self.addCleanup(override.stop)

    def test_removes_only_reviewed_file(self):
        adjacent = self.key.with_suffix(".crt")
        adjacent.write_bytes(b"keep")
        cleanup.remove_fixture(self.site)
        self.assertFalse(self.key.exists())
        self.assertEqual(adjacent.read_bytes(), b"keep")

    def test_missing_fails_closed(self):
        self.key.unlink()
        with self.assertRaises(FileNotFoundError):
            cleanup.remove_fixture(self.site)

    def test_mismatch_is_preserved(self):
        self.key.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            cleanup.remove_fixture(self.site)
        self.assertEqual(self.key.read_bytes(), b"changed")

    def test_symlink_and_target_are_preserved(self):
        target = self.site / "target"
        self.key.rename(target)
        self.key.symlink_to(target)
        with self.assertRaises((OSError, ValueError)):
            cleanup.remove_fixture(self.site)
        self.assertTrue(self.key.is_symlink())
        self.assertTrue(target.exists())
