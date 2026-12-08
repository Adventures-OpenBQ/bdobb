import unittest
import etf_holdings as holdings


class HoldingsTest(unittest.TestCase):
    def test_linked_symbols_choose_provider(self):
        self.assertEqual(holdings.route("SPY", "false"), "/api/v1/etf/nport_disclosure?provider=sec&symbol=SPY&use_cache=false")
        self.assertEqual(holdings.route("XIU", "true"), "/api/v1/etf/holdings?provider=tmx&symbol=XIU&use_cache=true")

    def test_filed_weight_and_period(self):
        doc = {"provider":"sec", "extra":{"results_metadata":{"period_ending":"2026-09-30"}},
               "results":[{"name":"A company","weight":0.08,"balance":100,"units":"NS","value":42,"cusip":"123"},
                          {"name":"Cash","weight":0.01,"balance":27,"units":"PA"}]}
        one, two = holdings.project(doc, "SPY")["results"]
        self.assertEqual((one["name"], one["weight"], one["as_of"], one["source"], one["shares"], one["market_value"]),
                         ("A company", .08, "2026-09-30", "SEC N-PORT", 100, 42))
        self.assertIsNone(two["shares"])
        self.assertNotIn("symbol", one)
        del doc["extra"]
        with self.assertRaises(ValueError):
            holdings.project(doc, "SPY")

    def test_tmx_retains_provider_values(self):
        doc = {"provider":"tmx", "results":[{"symbol":"RY","weight":.1}]}
        self.assertEqual(holdings.project(doc,"XIU")["results"], [{"symbol":"RY","weight":.1,"source":"TMX"}])
        with self.assertRaises(ValueError):
            holdings.project(doc,"SPY")
