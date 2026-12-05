# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
import datetime
import unittest
from urllib.parse import parse_qs, urlsplit

from guard import yahoo_history_route, label_yahoo_history


class HistoryFallback(unittest.TestCase):
    query = "/api/v1/etf/historical?symbol=SPY&chart=true&provider=cboe"
    refusal = b'{"detail":"Cboe refused the request (HTTP 403)"}'
    today = datetime.date(2026, 12, 4)

    def test_preserves_explicit_dates_and_never_forwards_provider_cache_option(self):
        route = yahoo_history_route(self.query + "&start_date=2020-01-01&use_cache=true", self.refusal, self.today)
        params = parse_qs(urlsplit(route).query)
        self.assertEqual(params["start_date"], ["2020-01-01"])
        self.assertEqual(params["end_date"], ["2026-12-03"])
        self.assertEqual(params["provider"], ["yfinance"])
        self.assertNotIn("use_cache", params)

    def test_only_daily_charts_and_explicit_refusal(self):
        for suffix in ("&interval=1m", "&adjustment=foo", "&symbol=MSFT"):
            self.assertIsNone(yahoo_history_route(self.query + suffix, self.refusal, self.today))
        self.assertIsNone(yahoo_history_route(self.query, b'{"detail":"unknown symbol"}', self.today))
        self.assertIsNone(label_yahoo_history({"provider": "yfinance", "results": []}))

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
