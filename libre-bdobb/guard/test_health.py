# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import unittest
from unittest.mock import MagicMock

import health


class HealthTest(unittest.TestCase):
    def test_both_ports_use_the_configured_token_only_when_set(self):
        for env,expected in [({},None),({"LIBRE_GUARD_TOKEN":"qa-test"},"qa-test")]:
            opener=MagicMock()
            health.check(env,opener)
            requests=[call.args[0] for call in opener.call_args_list]
            self.assertEqual([r.full_url for r in requests],["http://127.0.0.1:7900/widgets.json","http://127.0.0.1:7950/widgets.json"])
            self.assertEqual([r.get_header("X-libre-token") for r in requests],[expected,expected])
