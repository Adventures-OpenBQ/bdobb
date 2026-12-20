# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Public guard integration with two synthetic, credential-free Libre services."""
import http.client
import json
from pathlib import Path
import tempfile
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import unittest

import catalog
import guard


OLD = "tmx_equity_historical_tmx_obb"
NEW = "equity_price_historical_tmx_obb"
WIDGETS = {NEW: {"widgetId": NEW, "endpoint": "/api/quotes", "params": []}}
APPS = [{"name": "Prices", "tabs": {"chart": {"layout": [{"i": OLD}, {"i": "unavailable"}]}},
         "groups": [{"widgetIds": [OLD]}]}]
CARD = {"uid": "q", "widgetId": NEW, "backend": "v5", "x": 0, "y": 3, "w": 8, "h": 9,
        "name": "Price", "params": {"symbol": "ABC"}, "groups": ["Symbol"], "manual": "Large request."}
DASH = {"id": "d:prices", "source": "app", "name": "Markets Summary", "description": "Market data",
        "groups": [{"name": "Symbol", "paramName": "symbol", "value": "ABC"}],
        "tabs": [{"id": "prices", "name": "Prices", "items": [CARD]}]}


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.requested = []
        docs = {"/widgets.json": WIDGETS, "/apps.json": APPS, "/api/quotes?symbol=ABC": ["quote"]}
        self.docs = docs
        requested = self.requested

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requested.append(self.path)
                value = docs.get(self.path)
                status = 200 if self.path in docs else 404
                if isinstance(value, tuple):
                    status, value = value
                data = json.dumps(value).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("ETag", '"upstream"')
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.file = Path(self.temp.name) / "dashboards.json"
        self.file.write_text(json.dumps({"dashboards": [DASH, {**DASH, "source": "user"}]}))
        ports = []
        for _ in range(2):
            server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            Thread(target=server.serve_forever, daemon=True).start()
            ports.append(server.server_port)
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
        config = guard.Config({"TERMINAL_V5_PORT": str(ports[0]), "TERMINAL_UI_PORT": str(ports[1]),
                               "TERMINAL_LOCAL_DIR": self.temp.name})
        self.servers = []
        for port in ports:
            server = ThreadingHTTPServer(("127.0.0.1", 0), guard.handler_for(config, port))
            Thread(target=server.serve_forever, daemon=True).start()
            self.servers.append(server)
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)

    def get(self, service, path, method="GET", headers=None):
        con = http.client.HTTPConnection("127.0.0.1", self.servers[service].server_port)
        con.request(method, path, headers=headers or {})
        response = con.getresponse()
        data = response.read()
        con.close()
        return response, data

    def test_yahoo_reported_eps_only(self):
        wid = "equity_calendar_earnings_yfinance_obb"
        nasdaq = "equity_calendar_earnings_nasdaq_obb"
        route = "/api/v1/equity/calendar/earnings"
        reported = {"field": "eps_previous", "headerName": "EPS Previous", "cellDataType": "number"}
        consensus = {"field": "eps_consensus", "headerName": "EPS Consensus"}
        widget = {"endpoint": route, "data": {"table": {"columnsDefs": [reported, consensus]}}}
        self.docs["/widgets.json"] = {wid: widget, nasdaq: widget}
        adapted = json.loads(self.get(0, "/widgets.json")[1])
        self.assertEqual(adapted[nasdaq], widget)
        self.assertEqual(adapted[wid]["data"]["table"]["columnsDefs"], [
            {**reported, "headerName": "Reported EPS",
             "headerTooltip": "Earnings per share reported for this earnings event."}, consensus])
        for other in ({**widget, "endpoint": "/other"},
                      {**widget, "data": {"table": {"columnsDefs": [{**reported, "headerName": "Custom"}]}}}):
            self.docs["/widgets.json"] = {wid: other}
            self.assertEqual(json.loads(self.get(0, "/widgets.json")[1])[wid], other)

    def test_yahoo_dividend_amount_precision_on_bdobb_catalog(self):
        wid = "equity_fundamental_dividends_yfinance_obb"
        route = "/api/v1/equity/fundamental/dividends"
        date = {"field": "ex_dividend_date", "cellDataType": "dateString"}
        amount = {"field": "amount", "cellDataType": "number", "formatterFn": None}
        for places in (None, 0, 6):
            numeric = amount if places is None else {**amount, "decimalPlaces": places}
            widget = {"endpoint": route, "data": {"table": {"columnsDefs": [date, numeric]}}}
            upstream = {wid: widget, "other": widget}
            self.docs["/widgets.json"] = upstream
            adapted = json.loads(self.get(0, "/widgets.json")[1])
            self.assertEqual(adapted[wid]["data"]["table"]["columnsDefs"],
                             [date, {**numeric, "decimalPlaces": 4 if places is None else places}])
            self.assertEqual(adapted["other"], widget)
        query = route + "?symbol=AAPL&provider=yfinance"
        rows = [{"ex_dividend_date": "1990-11-16", "amount": 0.001071}]
        self.docs[query] = rows
        self.assertEqual(json.loads(self.get(0, query)[1]), rows)

    def test_oecd_dataflow_disclosures_follow_selected_dataset(self):
        wid = "oecd_get_dataflow_parameters_custom_obb"
        route = "/api/v1/oecd/get_dataflow_parameters"
        original = {"type": "markdown", "endpoint": route, "data": {"dataKey": "results"}}
        self.docs["/widgets.json"] = {wid: original, "other": original}
        widgets = json.loads(self.get(0, "/widgets.json")[1])
        self.assertEqual(widgets["other"], original)
        self.assertEqual(widgets[wid]["type"], "iframe")
        endpoint = widgets[wid]["endpoint"]
        for dataset in ("DF_PRICES_ALL", "DF_SECOND"):
            self.docs[route + "?dataflow_id=" + dataset + "&output_format=json"] = {
                "results": {"REF_AREA": [{"value": "ARG", "label": "Argentina & neighbours"}],
                            "FREQ": [{"value": "Q", "label": "<Quarterly>"}]}}
            reply, body = self.get(0, endpoint + "?dataflow_id=" + dataset + "&output_format=markdown")
            self.assertEqual(reply.status, 200)
            self.assertEqual(reply.headers.get_content_type(), "text/html")
            page = body.decode()
            self.assertEqual(page.count("<details>"), 2)
            self.assertIn("<summary>REF_AREA (1 value)</summary>", page)
            self.assertIn("<td>ARG</td><td>Argentina &amp; neighbours</td>", page)
            self.assertIn("&lt;Quarterly&gt;", page)
            self.assertNotIn("<details open", page)
        self.assertEqual(self.get(0, endpoint + "?dataflow_id=UNKNOWN")[0].status, 404)

    def test_oecd_table_detail_preserves_description_and_indicator_tree(self):
        wid = "oecd_get_table_detail_custom_obb"
        route = "/api/v1/oecd/get_table_detail"
        self.docs["/widgets.json"] = {wid: {"type": "markdown", "endpoint": route}}
        widget = json.loads(self.get(0, "/widgets.json")[1])[wid]
        self.assertEqual(widget["type"], "iframe")
        page = widget["endpoint"]
        self.docs[route + "?table_id=SECOND"] = {"results": (
            "# Table two\n\n<details>\n<summary>`CODE` (1 value)</summary>\n"
            "| Code | Label | Description |\n|---|---|---|\n| A | Alpha | <img src=x> |\n</details>\n"
            "## Indicators\n<details>\n<summary>Indicator tree</summary>\n- **ABC** — Alpha\n</details>")}
        response, body = self.get(0, page + "?table_id=SECOND")
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers.get_content_type(), "text/html")
        for value in (b"<h1>Table two</h1>", b"<td>Alpha</td>", b"&lt;img src=x&gt;", b"<strong>ABC</strong>"):
            self.assertIn(value, body)
        self.assertEqual(body.count(b"<details>"), 2)
        self.assertNotIn(b"<img", body)
        self.assertEqual(self.get(0, page)[0].status, 400)
        self.assertEqual(self.get(0, page + "?table_id=ABSENT")[0].status, 404)

    def test_unconfigured_original_quote_stays_on_eodhd_without_provider_request(self):
        wid = "equity_price_quote_cboe_obb"
        self.docs["/widgets.json"] = {wid: {
            "endpoint": "/api/v1/equity/price/quote", "type": "table", "data": {"table": {}},
            "params": [{"paramName": "symbol", "type": "endpoint", "optionsEndpoint": "/api/v1/cboe/equity/symbol_choices"}]}}
        widget = json.loads(self.get(0, "/widgets.json")[1])[wid]
        self.assertEqual(widget["endpoint"], "/openbb/eodhd-quote")
        self.assertNotIn("optionsEndpoint", widget["params"][0])
        response, body = self.get(0, widget["endpoint"] + "?provider=cboe&symbol=SPY&use_cache=true")
        self.assertEqual(response.status, 503)
        self.assertIn("EODHD", json.loads(body)["detail"])
        self.assertEqual(self.requested, ["/widgets.json"])

    def test_earnings_page_and_original_json_both_work(self):
        from urllib.parse import urlencode
        source = "https://www.sec.gov/Archives/edgar/data/1234/report.htm"
        original = {"frame": "http://127.0.0.1:6900/view", "sources": [{"url": source, "name": "SEC"}]}
        query = "?symbol=AAPL&report=2026-07-30"
        self.docs["/widgets.json"] = {"x_earnings_release": {"type": "iframe", "endpoint": "/x/earnings_release"}}
        self.docs["/x/earnings_release" + query] = original
        from unittest.mock import patch
        with_selection = patch.object(guard.fiscal_reports, "select_report", return_value=("2026-07-30", "Q3 FY2026 · Filed 2026-07-30"))
        self.addCleanup(with_selection.stop)
        with_selection.start()
        self.docs["/api/v1/sec/edgar_document_markdown?" + urlencode({"url": source})] = {"content": "Quarterly results"}
        options = [{"value": "", "label": "Latest report"}, {"value": "2026-07-30", "label": "Earlier report"}]
        self.docs["/widgets.json"]["x_earnings_release"]["params"] = [
            {"paramName": "report", "type": "endpoint", "optionsEndpoint": "/x/earnings_reports"}]
        self.docs["/x/earnings_reports?symbol=AAPL"] = {"results": options}
        # Only the pristine Libre reports endpoint is available.
        widget = json.loads(self.get(1, "/widgets.json")[1])["x_earnings_release"]
        picker = widget["params"][0]["optionsEndpoint"]
        choices=json.loads(self.get(1, picker + "?symbol=AAPL")[1])
        self.assertEqual([p["value"] for p in choices], ["", "FY0", "FY-1", "FQ0", "FQ-1", "FQ-4", "2026-07-30"])
        self.assertEqual(json.loads(self.get(1, "/x/earnings_reports?symbol=AAPL")[1]), {"results": options})
        endpoint = json.loads(self.get(1, "/widgets.json")[1])["x_earnings_release"]["endpoint"]
        page = "/openbb/earnings-release"
        self.assertEqual(endpoint, f"http://127.0.0.1:{self.servers[1].server_port}" + page)
        response, body = self.get(1, page)
        self.assertEqual(response.status, 200)
        self.assertIn("text/html", response.getheader("Content-Type"))
        self.assertIn(b"openbb-params-update", body)
        self.assertEqual(json.loads(self.get(1, page + "/document" + query)[1])["content"], "Quarterly results")
        self.assertEqual(json.loads(self.get(1, "/x/earnings_release" + query)[1]), original)
        self.docs["/x/earnings_release" + query] = {"sources": []}

        self.assertEqual(self.get(1, page + "/document" + query)[0].status, 404)

    def test_unreported_fiscal_selection_keeps_the_verified_empty_period_message(self):
        self.docs['/x/earnings_reports?symbol=AAPL']={'results':[]}
        message='No verified earnings release for AAPL covering FY2027.'
        from unittest.mock import patch
        selection = patch.object(guard.fiscal_reports, 'select_report', side_effect=guard.fiscal_reports.ReportUnavailable(message))
        self.addCleanup(selection.stop)
        selection.start()
        response,body=self.get(1,'/openbb/earnings-release/document?symbol=AAPL&report=FY0')
        self.assertEqual(response.status,404)
        self.assertEqual(json.loads(body),{'detail':message})

    def test_shared_scorecard_picker_offers_the_same_fiscal_choices(self):
        self.docs['/widgets.json']={'x_earnings':{'type':'markdown','endpoint':'/x/earnings','params':[{'paramName':'report','type':'endpoint','optionsEndpoint':'/x/earnings_reports'}]}}
        result=json.loads(self.get(1,'/widgets.json')[1])['x_earnings']
        self.assertEqual(result['endpoint'],'/openbb/earnings-release/scorecard')
        self.assertEqual(result['params'][0]['optionsEndpoint'],'/openbb/earnings-release/reports')

    def test_absolute_upstream_release_endpoint_is_rebound_to_public_guard(self):
        self.docs['/widgets.json']={'x_earnings_release':{'type':'iframe','endpoint':'http://127.0.0.1:6950/x/earnings_release','params':[{'paramName':'report','type':'endpoint','optionsEndpoint':'/x/workspace_earnings_reports'}]}}
        result=json.loads(self.get(1,'/widgets.json')[1])['x_earnings_release']
        self.assertEqual(result['endpoint'],f'http://127.0.0.1:{self.servers[1].server_port}/openbb/earnings-release')
        self.assertEqual(result['params'][0]['optionsEndpoint'],'/openbb/earnings-release/reports')

    def test_original_libre_page_and_desktop_receive_separate_catalogs(self):
        original = {"x_earnings": {"endpoint": "/x/earnings", "params": [
            {"paramName": "report", "optionsEndpoint": "/x/earnings_reports"}]}}
        self.docs["/widgets.json"] = original
        base = f"http://127.0.0.1:{self.servers[1].server_port}"
        headers = {"Referer": base + "/", "Sec-Fetch-Site": "same-origin",
                   "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty"}
        for page in ("/", "/index.html", "/?page=summary"):
            response, body = self.get(1, "/widgets.json", headers={**headers, "Referer": base + page})
            self.assertEqual(json.loads(body), original)
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
        for override in ({"Referer": base + "/openbb/earnings-release"},
                         {"Referer": "https://other.example/"},
                         {"Origin": "tauri://localhost"}, {"Sec-Fetch-Site": "same-site"},
                         {"Sec-Fetch-Dest": "iframe"}):
            response, body = self.get(1, "/widgets.json", headers={**headers, **override})
            self.assertEqual(response.status, 200)
            self.assertEqual(json.loads(body)["x_earnings"]["endpoint"], "/openbb/earnings-release/scorecard")

    def test_native_discovery_still_requires_the_configured_token(self):
        from secrets import token_urlsafe
        config = guard.Config({"LIBRE_GUARD_TOKEN": token_urlsafe(24)})
        original = self.servers[1].RequestHandlerClass
        self.servers[1].RequestHandlerClass = guard.handler_for(config, config.views_port)
        self.addCleanup(setattr, self.servers[1], "RequestHandlerClass", original)
        headers = {"Referer": f"http://127.0.0.1:{self.servers[1].server_port}/",
                   "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty"}
        for path in ("/widgets.json", "/widgets.json?client=libre"):
            self.assertEqual(self.get(1, path, headers=headers)[0].status, 401)
        self.assertEqual(self.requested, [])

    def test_native_catalog_and_dated_scorecard_survive_adapter_discovery(self):
        upstream = {"x_earnings": {"type": "markdown", "endpoint": "/x/earnings",
                    "params": [{"paramName":"report","optionsEndpoint":"/x/earnings_reports"}]}}
        self.docs["/widgets.json?client=libre"] = self.docs["/widgets.json"] = upstream
        self.docs["/x/earnings_reports?symbol=AAPL"]={"results":[{"value":"2026-04-30"}]}
        native = "/x/earnings?symbol=AAPL&report=2026-04-30"
        self.docs[native] = {"content":"April report", "sources":[]}
        self.assertEqual(json.loads(self.get(1, "/widgets.json?client=libre")[1]), upstream)
        endpoint = json.loads(self.get(1, "/widgets.json")[1])["x_earnings"]["endpoint"]
        from unittest.mock import patch
        with patch.object(guard.fiscal_reports, "select_report", return_value=("2026-04-30","Q2 FY2026")):
            self.assertEqual(json.loads(self.get(1, endpoint+"?symbol=AAPL&report=FQ-1")[1]), self.docs[native])
        self.assertIn(native,self.requested)

    def test_relative_dates_and_combined_quarters_cross_the_real_guard(self):
        from datetime import datetime
        from unittest.mock import patch
        self.docs['/api/v1/test?date=2026-12-04&tag=a&tag=b'] = ['dated']
        with patch('catalog.datetime') as clock:
            clock.now.return_value = datetime.fromisoformat('2026-12-05T17:00:00+00:00')
            self.assertEqual(json.loads(self.get(0,'/api/v1/test?date=@days:-1&tag=a&tag=b')[1]),['dated'])
        self.docs['/api/v1/etf/nport_disclosure?symbol=SPY&quarter=3&year=2026'] = ['quarter']
        self.assertEqual(json.loads(self.get(0,'/api/v1/etf/nport_disclosure?symbol=SPY&quarter=2026-Q3')[1]),['quarter'])
        before=len(self.requested)
        self.assertEqual(self.get(0,'/api/v1/test?date=@bday:999999999999999999999')[0].status,400)
        self.assertEqual(len(self.requested),before)

    def test_provider_references_and_group_follow_only_served_replacement(self):
        response, body = self.get(0, "/apps.json")
        self.assertEqual(response.status, 200)
        app = json.loads(body)[0]
        self.assertEqual([i["i"] for i in app["tabs"]["chart"]["layout"]], [NEW, "unavailable"])
        self.assertEqual(app["groups"][0]["widgetIds"], [NEW])
        self.assertIsNone(response.getheader("ETag"))

    def test_builtin_import_and_manual_request(self):
        from urllib.parse import urlencode
        response, body = self.get(1, "/apps.json")
        apps = json.loads(body)
        self.assertEqual([a["name"] for a in apps], ["Markets Summary"])
        item = apps[0]["tabs"]["prices"]["layout"][0]
        self.assertEqual((item["i"], item["y"], item["groups"]), (NEW, 3, ["Symbol"]))
        self.assertEqual(apps[0]["groups"][0]["defaultValue"], "ABC")
        self.assertEqual(self.get(1, "/apps.json", "HEAD")[0].getheader("Content-Length"), str(len(body)))
        q = urlencode(item["state"]["params"])
        self.assertEqual(self.get(0, "/api/quotes?" + q)[0].status, 409)
        self.assertFalse(any(path.startswith("/api/quotes") for path in self.requested))
        manifest = json.loads(self.get(0, "/widgets.json")[1])
        self.assertIn("libre_load", [p["paramName"] for p in manifest[NEW]["params"]])
        self.assertEqual(json.loads(self.get(0, "/api/quotes?" + q + "&libre_load=yes")[1]), ["quote"])
        self.assertEqual(self.requested[-1], "/api/quotes?symbol=ABC")

    def test_auth_checked_before_reading_layouts(self):
        self.assertEqual(self.get(1, "/apps.json", headers={"Origin": "null"})[0].status, 403)
        self.assertEqual(self.requested, [])

class CatalogContractTest(unittest.TestCase):
    def test_company_calendar_defaults_to_field_rows_on_import(self):
        item = dict(CARD, widgetId="yfinance_company_calendar_yfinance_obb")
        def state(card):
            tab = dict(DASH["tabs"][0], items=[card])
            layouts = catalog.Layouts({"dashboards": [dict(DASH, tabs=[tab])]})
            return layouts.apps[0]["tabs"][tab["id"]]["layout"][0]["state"]
        calendar = state(item)
        self.assertTrue(calendar["transpose"])
        self.assertEqual(calendar["extensions"]["bdobb"]["view"], "transposed")
        self.assertNotIn("transpose", state(dict(item, view="chart")))
        self.assertNotIn("transpose", state(dict(item, widgetId="other")))

    def test_quote_uses_field_rows_only_on_the_single_company_card(self):
        item = dict(CARD, uid="price-peers-3", widgetId="equity_price_quote_yfinance_obb", params={})
        layouts = catalog.Layouts({"dashboards": []})

        def state(card, dashboard="d:eq-company"):
            return layouts._card(dashboard, "price-peers", card)["state"]

        self.assertEqual(state(item)["extensions"]["bdobb"].get("view"), "transposed")
        self.assertTrue(state(item)["transpose"])
        for card in (dict(item, view="table"), dict(item, view="chart"),
                     dict(item, params={"symbol": "AAPL,MSFT"}), dict(item, uid="price-peers-2")):
            self.assertNotIn("transpose", state(card))
        self.assertNotIn("transpose", state(item, dashboard="d:credit"))

    def test_key_metrics_transposes_only_the_original_single_company_card(self):
        item = dict(CARD, uid="price-peers-2", widgetId="equity_fundamental_metrics_yfinance_obb", params={})
        layouts = catalog.Layouts({"dashboards": []})

        def state(card, dashboard="d:eq-company", tab="price-peers"):
            return layouts._card(dashboard, tab, card)["state"]

        self.assertEqual(state(item)["extensions"]["bdobb"].get("view"), "transposed")
        self.assertTrue(state(item)["transpose"])
        for card in (dict(item, view="table"), dict(item, view="chart"),
                     dict(item, params={"symbol": "AAPL,MSFT"}), dict(item, uid="comparison")):
            self.assertNotIn("transpose", state(card))
        self.assertNotIn("transpose", state(item, dashboard="d:credit"))

    def test_market_status_field_rows_only_on_original_reference_card(self):
        item = dict(CARD, uid="lookup-reference-4", widgetId="nasdaq_markets_status_nasdaq_obb", params={})
        layouts = catalog.Layouts({"dashboards": []})

        def state(card, dashboard="d:eq-screen", tab="lookup-reference"):
            return layouts._card(dashboard, tab, card)["state"]

        self.assertEqual(state(item)["extensions"]["bdobb"].get("view"), "transposed")
        self.assertTrue(state(item)["transpose"])
        for card in (dict(item, view="table"), dict(item, view="chart"),
                     dict(item, uid="another"), dict(item, widgetId="other")):
            self.assertNotIn("transpose", state(card))
        self.assertNotIn("transpose", state(item, dashboard="d:custom"))
        self.assertNotIn("transpose", state(item, tab="another"))

    def test_etf_risk_field_rows_preserve_params_and_other_placements(self):
        item = dict(CARD, manual=None, uid="etf-profile-5", widgetId="yfinance_funds_risk_yfinance_obb",
                    params={"symbol": "SPY", "benchmark": "^GSPC", "risk_free_rate": "0"})
        layouts = catalog.Layouts({"dashboards": []})

        def state(card, dashboard="d:etfs", tab="etf-profile"):
            return layouts._card(dashboard, tab, card)["state"]

        self.assertEqual(state(item)["extensions"]["bdobb"].get("view"), "transposed")
        self.assertTrue(state(item)["transpose"])
        self.assertTrue(state(dict(item, params={}))["transpose"])
        self.assertEqual(state(item)["params"], item["params"])
        for card in (dict(item, view="table"), dict(item, view="chart"),
                     dict(item, params={"symbol": "SPY,QQQ"}), dict(item, uid="comparison"),
                     dict(item, widgetId="other")):
            self.assertNotIn("transpose", state(card))
        self.assertNotIn("transpose", state(item, dashboard="d:custom"))
        self.assertNotIn("transpose", state(item, tab="mutual-funds"))

    def test_analyst_consensus_defaults_to_field_rows_on_import(self):
        item = dict(CARD, widgetId="equity_estimates_consensus_yfinance_obb")
        def state(card):
            tab = dict(DASH["tabs"][0], items=[card])
            layouts = catalog.Layouts({"dashboards": [dict(DASH, tabs=[tab])]})
            return layouts.apps[0]["tabs"][tab["id"]]["layout"][0]["state"]
        consensus = state(item)
        self.assertTrue(consensus["transpose"])
        self.assertEqual(consensus["extensions"]["bdobb"]["view"], "transposed")
        self.assertNotIn("transpose", state(dict(item, view="chart")))
        self.assertNotIn("transpose", state(dict(item, widgetId="other")))

    def test_nasdaq_calendar_preserves_subcent_amounts(self):
        key = "equity_calendar_dividend_nasdaq_obb"
        path = "/api/v1/equity/calendar/dividend"
        amounts = [dict(field=f, cellDataType="number", formatterFn=None)
                   for f in ("amount", "annualized_amount")]
        other = [dict(field="amount", cellDataType="text"),
                 dict(field="amount", cellDataType="number", decimalPlaces=12),
                 dict(field="annualized_amount", cellDataType="number", formatterFn="currency"),
                 dict(field="yield", cellDataType="number")]

        def columns(widget_id=key, endpoint=path):
            cols = [c.copy() for c in amounts + other]
            widgets = {widget_id: dict(endpoint=endpoint, data=dict(table=dict(columnsDefs=cols)))}
            return catalog.data_widgets(widgets, set())[widget_id]["data"]["table"]["columnsDefs"]

        self.assertEqual(columns(), [dict(c, decimalPlaces=10) for c in amounts] + other)
        self.assertEqual(columns(endpoint="/other"), amounts + other)
        self.assertEqual(columns(widget_id="other"), amounts + other)

    def test_holdings_keep_exact_shares_and_values(self):
        for kind in ("institutional", "mutual_fund"):
            key = f"yfinance_ownership_{kind}_yfinance_obb"
            path = f"/api/v1/yfinance/ownership/{kind}"
            amounts = [dict(field=f, cellDataType="number", formatterFn=None)
                       for f in ("shares", "value")]
            other = [dict(field="percent_held", formatterFn="normalizedPercent"),
                     dict(field="shares", cellDataType="text"),
                     dict(field="value", cellDataType="number", formatterFn="currency")]

            def columns(widget_id=key, endpoint=path):
                cols = [c.copy() for c in amounts + other]
                widgets = {widget_id: dict(endpoint=endpoint, data=dict(table=dict(columnsDefs=cols)))}
                return catalog.data_widgets(widgets, set())[widget_id]["data"]["table"]["columnsDefs"]

            self.assertEqual(columns(), [dict(c, formatterFn="none") for c in amounts] + other)
            self.assertEqual(columns(endpoint="/other"), amounts + other)
            self.assertEqual(columns(widget_id="other"), amounts + other)

    def test_deribit_book_preserves_price_digits_only(self):
        key = "deribit_market_book_summary_deribit_obb"
        path = "/api/v1/deribit/market/book_summary"
        fields = ("last_price", "bid", "ask", "mid", "mark_price", "high", "low",
                  "estimated_delivery_price", "underlying_price")
        prices = [dict(field=field, cellDataType="number", formatterFn=None) for field in fields]
        other = [dict(field="volume", cellDataType="number"),
                 dict(field="change_percent", cellDataType="number", formatterFn="percent"),
                 dict(field="last_price", cellDataType="text"),
                 dict(field="bid", cellDataType="number", formatterFn="currency")]

        def columns(widget_id=key, endpoint=path):
            cols = [c.copy() for c in prices + other]
            widgets = {widget_id: dict(endpoint=endpoint, data=dict(table=dict(columnsDefs=cols)))}
            return catalog.data_widgets(widgets, set())[widget_id]["data"]["table"]["columnsDefs"]

        self.assertEqual(columns(), [dict(c, formatterFn="none") for c in prices] + other)
        self.assertEqual(columns(endpoint="/other"), prices + other)
        self.assertEqual(columns(widget_id="other"), prices + other)

    def test_corrected_mct_column_replaces_cached_outer_band(self):
        key = "ny_core_trend_inflation_federal_reserve_obb"
        manifest = {key: {"endpoint": "/api/v1/federal_reserve/ny/core_trend_inflation", "data": {"table": {"columnsDefs": [
            {"field": "mct_upper_2", "headerName": "MCT Upper (Outer)", "formatterFn": "percent"},
            {"field": "mct", "headerName": "MCT", "formatterFn": "percent"}]}}}}
        first, second = catalog.data_widgets(manifest, set())[key]["data"]["table"]["columnsDefs"]
        self.assertEqual(first["field"], "mct_normalized")
        self.assertEqual(first["headerName"], "MCT (Normalized)")
        self.assertEqual(first["formatterFn"], "percent")
        self.assertEqual(second["field"], "mct")
        self.assertEqual(catalog.data_widgets(manifest, set()), manifest)

    def test_treasury_union_columns_do_not_leak_another_provider_schema(self):
        key = "fixedincome_government_treasury_prices_us_treasury_obb"
        manifest = {key: {"endpoint": "/api/v1/fixedincome/government/treasury_prices", "data": {"table": {
            "columnsDefs": [{"field": "issuer_name"}], "showAll": True}}},
            "tmx_control": {"data": {"table": {"columnsDefs": [{"field": "issuer_name"}]}}}}
        adapted = catalog.data_widgets(manifest, set())
        self.assertEqual(adapted[key]["data"]["table"], {"showAll": True})
        self.assertEqual(adapted["tmx_control"]["data"]["table"]["columnsDefs"], [{"field": "issuer_name"}])
        self.assertEqual(catalog.data_widgets(adapted, set()), adapted)

    def test_repaired_mct_releases_only_the_known_empty_source_hold(self):
        import copy
        dash=copy.deepcopy(DASH)
        card=dash['tabs'][0]['items'][0]
        card['widgetId']='ny_core_trend_inflation_federal_reserve_obb'
        card['manual']='Broken upstream: the New York Fed file currently returns no rows. Normally in U.S. Economy > Inflation.'
        self.assertNotIn(card['widgetId'],catalog.Layouts({'dashboards':[dash]}).manual_widgets)
        card['manual']='Another manual gate that has not been qualified.'
        self.assertIn(card['widgetId'],catalog.Layouts({'dashboards':[dash]}).manual_widgets)

    def test_usda_circular_keeps_document_picker_and_post_body(self):
        key = "commodity_psd_report_usda_obb"
        manifest = {key: {"widgetId": key, "type": "pdf", "endpoint": "/api/v1/commodity/psd_report",
                          "params": [{"paramName": "provider", "value": "usda", "show": False}]}}
        widget = catalog.data_widgets(manifest, set())[key]
        self.assertEqual(widget["type"], "multi_file_viewer")
        picker, = [p for p in widget["params"] if "fileSelector" in p.get("roles", [])]
        self.assertEqual(picker["paramName"], "urls")
        self.assertEqual(picker["optionsEndpoint"], "/api/v1/usda/psd_report_urls")
        self.assertEqual(picker["optionsParams"], {"commodity": "$commodity"})
        self.assertEqual(catalog.data_widgets(manifest, set()), manifest)

    def test_existing_id_wins_and_unserved_replacements_remain_unresolved(self):
        import copy
        for registry in ({OLD: {}, NEW: {}}, {}):
            self.assertEqual(catalog.provider_apps(copy.deepcopy(APPS), registry), APPS)

    def test_request_guards_recheck_regenerated_layouts_and_preserve_other_query_bytes(self):
        from urllib.parse import urlencode
        import copy
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "dashboards.json"
            dash = copy.deepcopy(DASH)
            card = dash["tabs"][0]["items"][0]
            del card["manual"]
            card["needsKey"] = "example_api_key"
            card["require"] = ["cusip"]
            file.write_text(json.dumps({"dashboards": [dash]}))
            params = catalog.load_layouts(directory).apps[0]["tabs"]["prices"]["layout"][0]["state"]["params"]
            path = "/source?filter=A%20B&tag=a&tag=b&" + urlencode(params)
            self.assertIn("example_api_key", catalog.check_request(path, directory)[1])
            del card["needsKey"]
            file.write_text(json.dumps({"dashboards": [dash]}))
            self.assertIn("cusip", catalog.check_request(path, directory)[1])
            self.assertEqual(catalog.check_request(path + "&cusip=ABC", directory),
                             ("/source?filter=A%20B&tag=a&tag=b&symbol=ABC&cusip=ABC", None))

    def test_dividend_default_sort_preserves_explicit_calendar_and_card_sorts(self):
        dividends = "equity_fundamental_dividends_yfinance_obb"
        cases = [
            (dividends, None, [{"id": "ex_dividend_date", "desc": True}]),
            (dividends, "ex_dividend_date:asc", [{"id": "ex_dividend_date", "desc": False}]),
            ("x_econ_calendar", "date:asc", [{"id": "date", "desc": False}]),
            ("equity_calendar_earnings_nasdaq_obb", "report_date:asc", [{"id": "report_date", "desc": False}]),
            ("other", None, []),
        ]
        for widget_id, sort, expected in cases:
            with self.subTest(widget_id=widget_id, sort=sort):
                item = {**CARD, "widgetId": widget_id}
                if sort:
                    item["sort"] = sort
                tab = {**DASH["tabs"][0], "items": [item]}
                layout = catalog.Layouts({"dashboards": [{**DASH, "tabs": [tab]}]})
                card = layout.apps[0]["tabs"][tab["id"]]["layout"][0]
                table = card["state"]["extensions"]["bdobb"].get("table", {})
                self.assertEqual(table.get("sorting", []), expected)

    def test_numbers_booleans_and_null_group_defaults_import_as_strings(self):
        import copy
        dash = copy.deepcopy(DASH)
        dash["groups"][0]["value"] = None
        dash["tabs"][0]["items"][0]["params"] = {"limit": 3, "enabled": False}
        app = catalog.Layouts({"dashboards": [dash]}).apps[0]
        self.assertEqual(app["groups"][0]["defaultValue"], "")
        params = app["tabs"]["prices"]["layout"][0]["state"]["params"]
        self.assertEqual((params["limit"], params["enabled"]), ("3", "false"))
