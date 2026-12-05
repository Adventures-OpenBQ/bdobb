# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Offline tests for the guard: python -m unittest discover -s guard"""
import http.client
import socket
import json
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import guard


class Upstream(BaseHTTPRequestHandler):
    """Stands in for Libre Terminal: echoes the headers it was sent."""
    def do_GET(self):
        body = json.dumps({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "http://127.0.0.1:6950")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


FRAME = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe"}


class GuardTest(unittest.TestCase):
    token = ""
    frames = ""

    def setUp(self):
        self.upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        Thread(target=self.upstream.serve_forever, daemon=True).start()
        env = {"LIBRE_GUARD_HOSTS": "localhost,127.0.0.1,openbq.example.ts.net", "LIBRE_GUARD_TOKEN": self.token,
               "LIBRE_GUARD_FRAMES": self.frames,
               "LIBRE_GUARD_DATA_PORT": "0", "TERMINAL_V5_PORT": str(self.upstream.server_port),
               "LIBRE_GUARD_VIEWS_PORT": "0", "TERMINAL_UI_PORT": str(self.upstream.server_port)}
        self.config = guard.Config(env)
        self.config.routes = {0: self.upstream.server_port}
        self.server = guard.serve(self.config, "127.0.0.1")[0]

    def tearDown(self):
        self.server.shutdown(); self.server.server_close()
        self.upstream.shutdown(); self.upstream.server_close()

    def get(self, headers=None, path="/widgets.json"):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        connection.request("GET", path, headers=headers or {})
        response = connection.getresponse()
        body = json.loads(response.read() or b"{}")
        connection.close()
        return response, body

    def test_desktop_origin_is_forwarded_as_a_local_client(self):
        response, body = self.get({"Origin": "tauri://localhost", "Host": "openbq.example.ts.net",
                                   "Sec-Fetch-Site": "cross-site", "Referer": "tauri://localhost/"})
        self.assertEqual(response.status, 200)
        sent = body["headers"]
        self.assertEqual(sent["host"], f"127.0.0.1:{self.upstream.server_port}")
        for stripped in ("origin", "referer", "sec-fetch-site"):
            self.assertNotIn(stripped, sent)
        self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))

    def test_windows_desktop_origin_and_no_origin_pass(self):
        self.assertEqual(self.get({"Origin": "http://tauri.localhost"})[0].status, 200)
        self.assertEqual(self.get()[0].status, 200)

    def test_a_page_the_guard_served_may_call_back_to_its_own_address(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if self.token:          # the token cases are TokenTest's; a callback needs the token like any request
            return
        self.assertEqual(self.get({"Host": host, "Origin": f"http://{host}"})[0].status, 200)
        # The same name on another port, or another name, is a different origin.
        self.assertEqual(self.get({"Host": host, "Origin": "http://127.0.0.1:1"})[0].status, 403)
        self.assertEqual(self.get({"Host": host, "Origin": f"http://localhost:{self.server.server_port}"})[0].status, 403)

    def test_other_origins_are_refused(self):
        for origin in ("https://evil.example", "http://localhost:1420", "null"):
            self.assertEqual(self.get({"Origin": origin})[0].status, 403, origin)

    def test_cross_site_request_without_origin_is_refused(self):
        self.assertEqual(self.get({"Sec-Fetch-Site": "cross-site"})[0].status, 403)

    def test_a_framed_page_is_refused_unless_frames_are_admitted(self):
        self.assertEqual(self.get(FRAME)[0].status, 403)

    def test_unknown_host_is_refused(self):
        self.assertEqual(self.get({"Host": "rebind.example:7900"})[0].status, 421)

    def test_path_and_query_are_forwarded_unchanged(self):
        path = "/api/v1/equity/fundamental/income?symbol=%5EGSPC&provider=yfinance"
        self.assertEqual(self.get(path=path)[1]["path"], path)

    def test_upstream_down_is_a_502(self):
        self.upstream.shutdown(); self.upstream.server_close()
        self.assertEqual(self.get()[0].status, 502)


class SocketTest(unittest.TestCase):
    """The upstream here is a bare socket: it answers a handshake with 101, then echoes."""

    def setUp(self):
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.seen = []

        def serve():
            try:
                peer, _ = self.listener.accept()
            except OSError:
                return
            with peer:
                head = b""
                while b"\r\n\r\n" not in head:
                    head += peer.recv(4096)
                self.seen.append(head.decode("latin-1"))
                peer.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
                while (data := peer.recv(4096)):
                    peer.sendall(b"echo:" + data)

        Thread(target=serve, daemon=True).start()
        port = self.listener.getsockname()[1]
        self.config = guard.Config({"LIBRE_GUARD_DATA_PORT": "0", "TERMINAL_V5_PORT": str(port), "LIBRE_GUARD_VIEWS_PORT": "0", "TERMINAL_UI_PORT": str(port)})
        self.config.routes = {0: port}
        self.server = guard.serve(self.config, "127.0.0.1")[0]

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.listener.close()

    def handshake(self, origin):
        host = f"127.0.0.1:{self.server.server_port}"
        client = socket.create_connection(("127.0.0.1", self.server.server_port), timeout=10)
        lines = [f"GET /ws/abc?x=1 HTTP/1.1", f"Host: {host}", "Upgrade: websocket", "Connection: Upgrade",
                 "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13", "Sec-Fetch-Site: same-origin"]
        if origin:
            lines.append(f"Origin: {origin.replace('SELF', 'http://' + host)}")
        client.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        return client

    def test_a_socket_from_a_page_the_guard_served_is_relayed_as_a_local_clients(self):
        client = self.handshake("SELF")
        self.assertIn(b"101 Switching Protocols", client.recv(4096))
        client.sendall(b"ping")
        self.assertEqual(client.recv(4096), b"echo:ping")
        client.close()
        head = self.seen[0].lower()
        self.assertIn("get /ws/abc?x=1 http/1.1", head)
        self.assertIn("upgrade: websocket", head)
        self.assertIn("sec-websocket-key: dghlihnhbxbszsbub25jzq==", head)
        self.assertIn(f"host: 127.0.0.1:{self.config.routes[0]}", head)
        self.assertNotIn("origin:", head)
        self.assertNotIn("sec-fetch", head)

    def test_a_socket_from_another_origin_is_refused_before_anything_is_relayed(self):
        client = self.handshake("https://evil.example")
        self.assertIn(b" 403 ", client.recv(4096))
        client.close()
        self.assertEqual(self.seen, [])


class FramesTest(GuardTest):
    frames = "1"

    def test_a_framed_page_is_forwarded_as_a_local_client(self):
        response, body = self.get(FRAME, "/api/v1/yfinance/tv_widget/view?symbol=AAPL")
        self.assertEqual(response.status, 200)
        self.assertFalse([name for name in body["headers"] if name.startswith("sec-fetch")])

    def test_only_a_frame_navigation_is_admitted(self):
        for headers in ({"Sec-Fetch-Site": "cross-site"},                                   # says nothing of a frame
                        {**FRAME, "Sec-Fetch-Mode": "cors"},                               # a script's fetch
                        {**FRAME, "Sec-Fetch-Dest": "script"}, {**FRAME, "Sec-Fetch-Dest": "document"},
                        {**FRAME, "Origin": "https://evil.example"}):                      # an Origin is still checked
            self.assertEqual(self.get(headers)[0].status, 403, headers)
        self.assertIsNotNone(guard.refusal({"Host": "127.0.0.1", **FRAME}, self.config, "POST"))
        self.assertIsNone(guard.refusal({"Host": "127.0.0.1", **FRAME}, self.config, "GET"))

    def test_a_framed_page_is_refused_unless_frames_are_admitted(self): pass   # admitted here


class FramesWithTokenTest(GuardTest):
    token = "s3cret-token"
    frames = "1"

    def test_a_frame_cannot_carry_the_token_so_it_is_not_waved_through(self):
        self.assertEqual(self.get(FRAME)[0].status, 401)

    def test_desktop_origin_is_forwarded_as_a_local_client(self): pass
    def test_windows_desktop_origin_and_no_origin_pass(self): pass
    def test_path_and_query_are_forwarded_unchanged(self): pass
    def test_upstream_down_is_a_502(self): pass
    def test_other_origins_are_refused(self): pass
    def test_cross_site_request_without_origin_is_refused(self): pass
    def test_unknown_host_is_refused(self): pass
    def test_a_framed_page_is_refused_unless_frames_are_admitted(self): pass


class TokenTest(GuardTest):
    token = "s3cret-token"

    def test_token_is_required_and_not_forwarded(self):
        self.assertEqual(self.get()[0].status, 401)
        self.assertEqual(self.get({"X-Libre-Token": "wrong"})[0].status, 401)
        for headers in ({"X-Libre-Token": self.token}, {"Authorization": f"Bearer {self.token}"}):
            response, body = self.get(headers)
            self.assertEqual(response.status, 200)
            self.assertNotIn("x-libre-token", body["headers"])
            self.assertNotIn("authorization", body["headers"])

    # the open-access cases above do not apply once a token is set
    def test_desktop_origin_is_forwarded_as_a_local_client(self): pass
    def test_windows_desktop_origin_and_no_origin_pass(self): pass
    def test_path_and_query_are_forwarded_unchanged(self): pass
    def test_upstream_down_is_a_502(self): pass


if __name__ == "__main__":
    unittest.main()
