# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import hashlib
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import filter_user_agent_records as corpus


def sha(data):
    return hashlib.sha256(data).hexdigest()


class CorpusTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve() / "corpus.zip"
        self.a = b'{"user_agent":"retain A"}\r\n'
        self.b = b'{ "user_agent" : "retain B" }\n'
        self.x = b'{"user_agent":"omit X"}\n'
        self.y = b'{"user_agent":"omit Y"}\n'
        self.rows = [self.x, self.a, self.y, self.b]

    def arrange(self, rows):
        with zipfile.ZipFile(self.path, "w") as z:
            z.writestr("user_agents.jl", b"".join(rows))
        return patch.multiple(corpus, ZIP_SHA=sha(self.path.read_bytes()), MEMBER_SHA=sha(b"".join(rows)),
                              OMIT={sha(self.x),sha(self.y)}, RETAIN_SHA=sha(self.a+self.b), RETAIN_COUNT=2)

    def test_exact_remaining_bytes_order_and_deterministic_output(self):
        outputs = []
        for _ in range(2):
            with self.arrange(self.rows):
                corpus.filter_archive(self.path)
            outputs.append(self.path.read_bytes())
            with zipfile.ZipFile(self.path) as z:
                self.assertEqual(z.namelist(),["user_agents.jl"])
                self.assertEqual(z.read("user_agents.jl"),self.a+self.b)
                self.assertEqual(z.getinfo("user_agents.jl").extra,b"")
        self.assertEqual(*outputs)

    def test_missing_or_duplicate_omission_fails_atomically(self):
        for rows in ([self.a,self.b,self.x], self.rows+[self.x]):
            with self.subTest(), self.arrange(rows):
                before=self.path.read_bytes()
                with self.assertRaises(ValueError): corpus.filter_archive(self.path)
                self.assertEqual(before,self.path.read_bytes())

    def test_unknown_archive_and_missing_archive_fail_closed(self):
        with self.arrange(self.rows):
            self.path.write_bytes(b"changed")
            with self.assertRaises(ValueError): corpus.filter_archive(self.path)
            self.assertEqual(self.path.read_bytes(),b"changed")
            self.path.unlink()
            with self.assertRaises(FileNotFoundError): corpus.filter_archive(self.path)

    def test_changed_survivor_or_invalid_json_is_rejected(self):
        for rows in ([self.x,self.b,self.y,self.a],[self.x,b'bad\n',self.y,self.b]):
            with self.subTest(),self.arrange(rows):
                before=self.path.read_bytes()
                with self.assertRaises(ValueError): corpus.filter_archive(self.path)
                self.assertEqual(before,self.path.read_bytes())
