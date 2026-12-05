# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Compatibility tests for the International Browser behind a published guard."""
import unittest
import json

from guard import eia_external_view


class EiaFrameTest(unittest.TestCase):
    def page(self, url):
        config = {"browser": "international", "mode": "site", "src": url}
        return ('<script id="browser-data" type="application/json">' +
                json.dumps(config) + '</script>').encode()

    def test_private_port_wrapper_gets_direct_official_view_and_accessible_link(self):
        page = self.page("http://127.0.0.1:6900/api/v1/eia/eia_proxy/international/overview/world?obb_theme=dark")
        result = eia_external_view(page, 6900)
        self.assertIn(b'https://www.eia.gov/international/data/', result)
        self.assertIn(b'Open the EIA International Energy Statistics', result)
        self.assertNotIn(b'127.0.0.1', result)
        self.assertNotIn(b'<script', result)

    def test_preserves_provider_responses_with_working_or_unknown_contracts(self):
        for url in ["https://api.example/api/v1/eia/eia_proxy/international/overview/world",
                    "/api/v1/eia/eia_proxy/international/overview/world",
                    "http://127.0.0.1:7900/api/v1/eia/eia_proxy/international/overview/world"]:
            self.assertIsNone(eia_external_view(self.page(url), 6900))
        self.assertIsNone(eia_external_view(b'<p>New provider format</p>', 6900))

    def test_guard_serves_adjusted_html_and_keeps_raw_response_and_framing_policy(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from http.client import HTTPConnection
        from threading import Thread
        import guard

        class Provider(BaseHTTPRequestHandler):
            def do_GET(server):
                raw = server.path.endswith("?raw=true")
                html = self.page(f"http://127.0.0.1:{server.server.server_port}/api/v1/eia/eia_proxy/international/overview/world")
                data = b'[{"country":"Canada"}]' if raw else html
                server.send_response(200)
                server.send_header("Content-Type", "application/json" if raw else "text/html; charset=utf-8")
                server.send_header("Content-Security-Policy", "frame-ancestors 'self'")
                server.send_header("Content-Length", str(len(data)))
                server.end_headers()
                server.wfile.write(data)

            def log_message(self, *args):
                pass

        provider = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
        Thread(target=provider.serve_forever, daemon=True).start()
        config = guard.Config({"TERMINAL_V5_PORT": str(provider.server_port), "LIBRE_GUARD_DATA_PORT": "0"})
        config.routes = {0:provider.server_port}
        proxy = guard.serve(config, "127.0.0.1")[0]
        conn = HTTPConnection("127.0.0.1", proxy.server_port, timeout=3)
        try:
            for suffix in ["", "?raw=true"]:
                conn.request("GET", guard.EIA_INTERNATIONAL + suffix)
                response = conn.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(response.getheader("Content-Security-Policy"), "frame-ancestors 'self'")
                data = response.read()
                self.assertEqual(len(data), int(response.getheader("Content-Length")))
                if suffix:
                    self.assertEqual(json.loads(data), [{"country": "Canada"}])
                else:
                    self.assertIn(guard.EIA_PORTAL.encode(), data)
        finally:
            conn.close()
            for server in [proxy, provider]:
                server.shutdown()
                server.server_close()
