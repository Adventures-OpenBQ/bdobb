"""Offline controls for upstream Libre views consuming normalized Yahoo metrics."""
import unittest
from unittest.mock import patch

import composite as C
from composite.equity import comps, lookup


class ConsumerTest(unittest.TestCase):
    def test_peers_and_snapshot_share_normalized_yield(self):
        data = {"symbol": "AAPL", "currency": "USD", "dividend_yield": 0.0032}
        comps._METRICS.clear()
        with patch.object(C, "api", return_value=[data]), patch.object(C, "_peers", return_value=[]), \
             patch.object(C, "_meta", return_value={}), patch.object(C, "_profiles", return_value={}), \
             patch.object(C, "_usd_rates", return_value={"USD": 1}):
            self.assertEqual(comps.comps()["results"][0]["div_yield"], 0.0032)

    def test_snapshot_percentage_text(self):
        data = {"symbol": "AAPL", "currency": "USD", "dividend_yield": 0.0032}
        with patch.object(C, "_first", return_value=data), patch.object(C, "_usd_rates", return_value={"USD": 1}), \
             patch.object(C, "cached_complete", side_effect=lambda key, ttl, run: run()), patch.object(lookup, "PREFETCH_ESTIMATES", False):
            self.assertIn("| Dividend yield | 0.32% |", lookup.snapshot()["content"])
