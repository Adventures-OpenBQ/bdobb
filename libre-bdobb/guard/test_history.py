# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
import unittest
from urllib.parse import parse_qs, urlsplit

from guard import Config, yahoo_history_route, label_yahoo_history, label_yahoo_table


class HistoryFallback(unittest.TestCase):
    query = "/api/v1/etf/historical?symbol=SPY&chart=true&provider=cboe"
    refusal = b'{"detail":"Cboe refused the request (HTTP 403)"}'

    def test_preserves_explicit_dates_and_never_forwards_provider_cache_option(self):
        route = yahoo_history_route(self.query + "&start_date=2020-01-01&use_cache=true", self.refusal)
        params = parse_qs(urlsplit(route).query)
        self.assertEqual(params["start_date"], ["2020-01-01"])
        self.assertNotIn("end_date", params)
        self.assertEqual(params["provider"], ["yfinance"])
        self.assertNotIn("use_cache", params)

    def test_only_daily_charts_and_explicit_refusal(self):
        for suffix in ("&interval=1m", "&adjustment=foo", "&symbol=MSFT"):
            self.assertIsNone(yahoo_history_route(self.query + suffix, self.refusal))
        self.assertIsNone(yahoo_history_route(self.query, b'{"detail":"unknown symbol"}'))
        self.assertIsNone(label_yahoo_history({"provider": "yfinance", "results": []}))

    def test_fallback_is_opt_in_and_labels_each_daily_table_row(self):
        self.assertFalse(Config({}).yahoo_history)
        self.assertTrue(Config({"LIBRE_BDOBB_YAHOO_HISTORY":"1"}).yahoo_history)
        row = dict(date="2026-12-04",open=3,high=5,low=2,close=4,volume=80)
        table = label_yahoo_table({"provider":"yfinance","results":[row]})
        self.assertEqual(table["results"],[dict(row,alternate_source="Yahoo Finance")])
        self.assertIsNone(label_yahoo_table({"provider":"yfinance","results":[dict(row,volume=None)]}))
        q = self.query.replace("&chart=true","")
        self.assertIsNotNone(yahoo_history_route(q,self.refusal))

    def test_price_arrays_follow_trace_dates(self):
        rows = [dict(date=day, open=price, high=price, low=price, close=price, volume=price * 10) for day, price in
                [("2026-12-01", 11), ("2026-12-02", 12)]]
        trace = dict(type="candlestick", x=["2026-12-02", "2026-12-01"], close={"bdata": "..."})
        volume = {"name": "Volume", "type": "bar", "x": trace["x"], "y": {"bdata": "..."}}
        data = {"provider": "yfinance", "results": rows, "chart": {"content": {"data": [trace, volume]}}}
        data["warnings"] = [{"message": "first"}, {"message": "first"}, {"message": "second"}]
        self.assertIs(label_yahoo_history(data), data)
        self.assertEqual(data["warnings"], [{"message": "first"}, {"message": "second"}])
        self.assertEqual(trace["close"], [12, 11])
        self.assertEqual(volume["y"], [120, 110])
        self.assertIn("Yahoo Finance fallback", trace["name"])
