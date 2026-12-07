import unittest

import eodhd_quote as quotes


class SnapshotTest(unittest.TestCase):
    def test_discovery_attributes_the_snapshot_to_eodhd(self):
        widget={"type":"table","endpoint":quotes.SOURCE_ROUTE,"source":["Cboe"],"data":{"table":{}}}
        quotes.bind_widget({"equity_price_quote_cboe_obb":widget})
        self.assertEqual(widget["source"],["EODHD"])

    def test_snapshot_preserves_market_time_and_attribution(self):
        row = quotes.quote_row("SPY", {"code": "SPY.US", "timestamp": 1733518800,
                                       "close": 604.1, "previousClose": 603.4, "volume": 22000})
        self.assertEqual(row["last_price"], 604.1)
        self.assertEqual(row["last_timestamp"], "2024-12-06T21:00:00Z")
        self.assertEqual(row["source"], "EODHD")
        self.assertEqual(row["delay"], "15–20 min")
        self.assertEqual(row["as_of"], "2024-12-06 21:00:00 UTC")
        self.assertEqual(row["prev_close"], 603.4)
        self.assertNotIn("bid", row)

    def test_refuses_wrong_symbol_or_unusable_market_data(self):
        for delta in ({"code": "QQQ.US"}, {"timestamp": 0}, {"close": "NA"}, {"close": float("nan")}):
            with self.subTest(delta=delta), self.assertRaises(ValueError):
                quotes.quote_row("SPY", {"code": "SPY.US", "close": 610, "timestamp": 1733518800, **delta})

    def test_preserves_original_widget_identity_and_places_attribution_first(self):
        widget = {"type": "table", "endpoint": "/api/v1/equity/price/quote", "data": {"table": {"columnsDefs": [{"field": "symbol"}, {"field": "bid"}]}}}
        quotes.bind_widget({"equity_price_quote_cboe_obb": widget})
        self.assertEqual(widget["endpoint"], "/openbb/eodhd-quote")
        self.assertFalse(widget["data"]["table"]["showAll"])
        self.assertGreaterEqual(widget["data"]["table"]["columnsDefs"][4]["width"], 200)
        self.assertEqual([c["field"] for c in widget["data"]["table"]["columnsDefs"]][:5],
                         ["symbol", "last_price", "source", "delay", "as_of"])

    def test_original_parameters_use_alternate_without_contacting_cboe(self):
        from http.client import HTTPConnection
        from unittest.mock import patch
        import json
        import guard

        cfg = guard.Config({"LIBRE_EODHD_QUOTE_SECRET_FILE": "/run/secrets/quote"})
        cfg.routes = {0: cfg.data_port}
        server, = guard.serve(cfg, "127.0.0.1")
        try:
            def get(path):
                conn = HTTPConnection("127.0.0.1", server.server_port, timeout=3)
                try:
                    conn.request("GET", path)
                    reply = conn.getresponse()
                    return reply.status, reply.read()
                finally:
                    conn.close()
            path = quotes.ROUTE + "?symbol=SPY&use_cache=true&provider=cboe"
            with patch.object(quotes, "fetch", return_value={"results": [{"symbol": "SPY"}]}) as fetch:
                status, body = get(path)
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body)["results"][0]["symbol"], "SPY")
                fetch.assert_called_once_with("SPY", "/run/secrets/quote")
                self.assertEqual(get(path + "&symbol=QQQ")[0], 400)
                self.assertEqual(fetch.call_count, 1)
            with patch.object(quotes, "fetch", side_effect=OSError("sensitive upstream response")):
                status, body = get(path)
                self.assertEqual(status, 502)
                self.assertNotIn(b"sensitive upstream", body)
        finally:
            server.shutdown()
            server.server_close()
