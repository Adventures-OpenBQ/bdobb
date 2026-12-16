# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
import json
import unittest
from unittest.mock import patch

import test_guard


class UpcomingTest(unittest.TestCase):
    token = frames = ""
    setUp = test_guard.GuardTest.setUp
    tearDown = test_guard.GuardTest.tearDown
    get = test_guard.GuardTest.get

    def test_readable_examples_and_optional_date(self):
        calls = []
        def reply(handler):
            calls.append(handler.path)
            item = {"companyName": "A", "date": "12/16/2026"}
            body = json.dumps([
                {"event": "Earnings", "count": 56, "preview": [item, item]},
                {"event": "Economic", "count": 1, "preview": [{"eventName": "CPI", "time": "02:00"}]},
                {"event": "IPOs", "count": 0, "preview": []},
            ]).encode()
            handler.send_response(200)
            handler.send_header("Content-Length", str(len(body)))
            handler.end_headers()
            handler.wfile.write(body)
        with patch.object(test_guard.Upstream, "do_GET", reply):
            for query in ("", "?date=2026-12-16"):
                response, rows = self.get(path="/openbb/nasdaq-upcoming" + query)
                self.assertEqual(response.status, 200)
                self.assertEqual(calls[-1], "/api/v1/nasdaq/markets/upcoming" + query)
                self.assertEqual(rows, [
                    dict(event="Earnings", count=56, preview="A", detail="12/16/2026"),
                    dict(event="Earnings", count=None, preview="A", detail="12/16/2026"),
                    dict(event="Economic", count=1, preview="CPI", detail="02:00"),
                    dict(event="IPOs", count=0, preview=None, detail=None),
                ])
            for bad in ("date=2026-02-30", "date=&date=", "other=1"):
                self.assertEqual(self.get(path="/openbb/nasdaq-upcoming?" + bad)[0].status, 400)
            self.assertEqual(len(calls), 2)

    def test_unexpected_payload(self):
        self.assertEqual(self.get(path="/openbb/nasdaq-upcoming")[0].status, 502)


class ProjectionTest(unittest.TestCase):
    def test_exact_widget_only(self):
        import upcoming
        key = "nasdaq_markets_upcoming_custom_obb"
        table = dict(type="table", endpoint=upcoming.PROVIDER_ROUTE)
        for widget in (dict(table, type="chart"), dict(table, endpoint="/elsewhere"), table):
            doc = {key: widget.copy(), "other": table.copy()}
            upcoming.bind_widget(doc)
            self.assertEqual(doc["other"], table)
            self.assertEqual(doc[key]["endpoint"], upcoming.WIDGET_ROUTE if widget == table else widget["endpoint"])

    def test_detail_fields(self):
        import upcoming
        for field in ("executionDate", "exDivDate", "price"):
            group = dict(event="Event", count=1, preview=[{"companyName": "ABC", field: "$6.00"}])
            self.assertEqual(upcoming.widget_rows([group])[0]["detail"], "$6.00")
        self.assertEqual(upcoming.widget_rows([]), [])
