# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""libre-bdobb guard: lets BDOBB reach a Libre Terminal that only answers its own local page.

Libre Terminal refuses any request whose Host is not this computer or whose Origin is not its
own page. BDOBB's desktop app always sends its own Origin, so every request is refused. The guard
sits in the same container, applies the same kind of checks with BDOBB added to the allow-list,
then forwards the request as a plain local client (local Host, no Origin).

Standard library only. Configuration is by environment variable; see README.md.
"""
from __future__ import annotations

import hmac
import http.client
import json
import math
import os
import re
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
import select
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore, Thread

import eodhd_quote
import etf_holdings
import oecd_dimensions
import fiscal_reports
import catalog
from watchlist import adapt_views_widgets
import ecb_reference_rates as ecb_rates
import upcoming

EARNINGS_PAGE = "/openbb/earnings-release"
REPORT_SLOTS = BoundedSemaphore(4)
EARNINGS_HTML = Path(__file__).with_name("earnings.html").read_bytes()

DESKTOP_ORIGINS = "tauri://localhost,http://tauri.localhost"
# Never forwarded: they describe the caller's page, which the upstream would refuse, or the hop.
STRIP_REQUEST = {"host", "origin", "referer", "connection", "keep-alive", "proxy-connection", "upgrade",
                 "te", "trailer", "transfer-encoding", "sec-fetch-site", "sec-fetch-mode",
                 "sec-fetch-dest", "sec-fetch-user", "x-libre-token"}
# A WebSocket handshake is forwarded with the same strips, except that it keeps what makes it one.
WEBSOCKET_KEEP = {"connection", "upgrade"}
# The upstream's CORS answers name its own page; the desktop app does not use CORS.
STRIP_RESPONSE = {"connection", "keep-alive", "transfer-encoding", "content-length",
                  "access-control-allow-origin", "access-control-allow-credentials", "vary"}


EIA_INTERNATIONAL = "/api/v1/eia/international_browser"
EIA_PORTAL = "https://www.eia.gov/international/data/"


HISTORY_ROUTES = {"/api/v1/equity/price/historical", "/api/v1/etf/historical"}


def yahoo_history_route(path, body):
    """Retry only a refused single-symbol Cboe daily chart. Keep explicitly requested dates."""
    url = urlsplit(path)
    params = parse_qs(url.query)
    if (url.path not in HISTORY_ROUTES or params.get("provider") != ["cboe"]
            or params.get("chart", ["false"]) not in (["true"], ["false"]) or params.get("interval", ["1d"]) != ["1d"]
            or len(params.get("symbol", [])) != 1 or "," in params["symbol"][0]
            or set(params) - {"provider", "symbol", "start_date", "end_date", "interval", "chart", "theme", "use_cache"}):
        return None
    try:
        detail = json.loads(body).get("detail", "")
    except (ValueError, AttributeError):
        return None
    if not isinstance(detail, str) or not ("Cboe refused the request (HTTP 403)" in detail
            or "ContentTypeError -> 403" in detail):
        return None
    params.pop("use_cache", None)
    params["provider"] = ["yfinance"]
    params.setdefault("start_date", ["1950-01-01"])
    # With no end specified, Yahoo supplies the latest available bar.
    return "/api/v1/equity/price/historical?" + urlencode(params, doseq=True)


def label_yahoo_table(data):
    """Keep Yahoo's numeric daily prices and volume; label every alternate-source row."""
    if not isinstance(data, dict) or data.get("provider") != "yfinance":
        return None
    rows = data.get("results")
    if not isinstance(rows, list) or not rows:
        return None
    values = ("open", "high", "low", "close", "volume")
    labelled = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("date"), str):
            return None
        if any(type(row.get(k)) not in (int, float) or not math.isfinite(row[k]) for k in values):
            return None
        labelled.append({"alternate_source": "Yahoo Finance", "date": row["date"],
                         **{k: row[k] for k in values}})
    return dict(data, results=labelled)


def label_yahoo_history(data):
    if data.get("provider") != "yfinance" or not data.get("results"):
        return None
    content = (data.get("chart") or {}).get("content") or {}
    traces = content.get("data") or []
    if not traces:
        return None
    if isinstance(data.get("warnings"), list):
        distinct = {}
        for warning in data["warnings"]:
            distinct.setdefault(json.dumps(warning, sort_keys=True), warning)
        data["warnings"] = list(distinct.values())
    label = "Yahoo Finance fallback (Cboe unavailable)"
    content.setdefault("layout", {})["title"] = {"text": label}
    bars = {str(row["date"])[:10]: row for row in data["results"]}
    for trace in traces:
        # V10 needs plain arrays for Plotly's binary-encoded OHLC and volume.
        fields = {}
        if trace.get("type") == "candlestick":
            fields = {field: field for field in ("open", "high", "low", "close")}
        elif trace.get("type") == "bar" and trace.get("name") == "Volume":
            fields = {"y": "volume"}
        try:
            for field, column in fields.items():
                if isinstance(trace.get(field), dict):
                    trace[field] = [bars[str(stamp)[:10]][column] for stamp in trace["x"]]
        except KeyError:
            return None
        trace["name"] = (trace.get("name") or "Price") + " · Yahoo Finance fallback"
        trace["showlegend"] = True
    return data


def eia_external_view(body: bytes, upstream_port: int) -> bytes | None:
    """Recognize the provider's private-loopback wrapper on this guarded deployment."""
    match = re.search(rb'<script id="browser-data" type="application/json">([^<]*)</script>', body)
    if not match:
        return None
    try:
        config = json.loads(match[1])
    except (ValueError, UnicodeError):
        return None
    if not isinstance(config, dict) or config.get("browser") != "international" or config.get("mode") != "site":
        return None
    src = config.get("src")
    private_root = f"http://127.0.0.1:{upstream_port}/api/v1/eia/eia_proxy/"
    if not isinstance(src, str) or not src.startswith(private_root):
        return None
    # Display the official site directly under its own framing policy. The
    # original provider wrapper forwards host messages to its nested frame,
    # so changing just its src would be inappropriate for a foreign origin.
    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
<title>EIA International Energy Statistics</title><meta name="referrer" content="no-referrer">
<style>:root{{color-scheme:light dark;font:14px system-ui}}body{{margin:0;height:100vh;display:flex;flex-direction:column}}
p{{margin:.6em}}iframe{{flex:1;border:0;width:100%}}</style>
<p><a href="{EIA_PORTAL}" target="_blank" rel="noopener noreferrer">Open the EIA International Energy Statistics</a></p>
<iframe title="EIA International Energy Statistics" src="{EIA_PORTAL}" referrerpolicy="no-referrer"
sandbox="allow-scripts allow-forms allow-same-origin"></iframe></html>""".encode()


def csv(value: str) -> set[str]:
    return {item.strip().lower() for item in value.split(",") if item.strip()}


class Config:
    def __init__(self, env=os.environ):
        self.origins = csv(env.get("LIBRE_GUARD_ORIGINS", DESKTOP_ORIGINS))
        self.hosts = csv(env.get("LIBRE_GUARD_HOSTS", "localhost,127.0.0.1"))
        self.token = env.get("LIBRE_GUARD_TOKEN", "").strip()
        # Off unless asked for: see framed() for what turning it on admits.
        self.frames = env.get("LIBRE_GUARD_FRAMES", "").strip().lower() in {"1", "true", "yes", "on"}
        self.eodhd_quote_secret = env.get("LIBRE_EODHD_QUOTE_SECRET_FILE", "")
        self.yahoo_history = env.get("LIBRE_BDOBB_YAHOO_HISTORY", "") == "1"
        self.timeout = float(env.get("LIBRE_GUARD_TIMEOUT", "120"))
        self.upstream_host = env.get("LIBRE_GUARD_UPSTREAM_HOST", "127.0.0.1")
        self.public_views = env.get("LIBRE_PUBLIC_VIEWS_URL", "").rstrip("/")
        self.data_port = int(env.get("TERMINAL_V5_PORT", "6900"))
        self.views_port = int(env.get("TERMINAL_UI_PORT", "6950"))
        self.local_dir = env.get("TERMINAL_LOCAL_DIR") or "/opt/libre-terminal/local"
        # listen port -> Libre Terminal port
        self.routes = {int(env.get("LIBRE_GUARD_DATA_PORT", "7900")): self.data_port,
                       int(env.get("LIBRE_GUARD_VIEWS_PORT", "7950")): int(env.get("TERMINAL_UI_PORT", "6950"))}


def hostname(host_header: str) -> str:
    """The name part of a Host header, lower case, without the port ([::1]:80 -> [::1])."""
    value = host_header.strip().lower()
    if value.startswith("["):
        return value.split("]", 1)[0] + "]"
    return value.rsplit(":", 1)[0] if ":" in value else value


def framed(method: str, headers) -> bool:
    """A page loading this address into a frame: a GET navigation whose destination is a frame.

    A frame's request carries no Origin, so the allow-list cannot tell BDOBB's page from any other
    page open in a browser on this computer. Admitting it (LIBRE_GUARD_FRAMES) lets BDOBB show
    Libre Terminal's embedded-page widgets, and equally lets another page frame them. That page
    cannot read what it framed, and these are reads; it is still a choice, so it is off by default.
    """
    return (method in {"GET", "HEAD"}
            and (headers.get("Sec-Fetch-Mode") or "").strip().lower() == "navigate"
            and (headers.get("Sec-Fetch-Dest") or "").strip().lower() in {"iframe", "frame"})


def refusal(headers, config: Config, method: str = "GET") -> tuple[int, str] | None:
    """Why this request is refused, or None when it may be forwarded."""
    if "*" not in config.hosts and hostname(headers.get("Host", "")) not in config.hosts:
        return 421, "This guard does not answer for that host name."
    origin = headers.get("Origin")
    if origin is not None:
        # A page the guard itself served (a framed widget) calls back to the address it was loaded
        # from: that is the same origin, and the Host it names has just been checked.
        own = {f"{scheme}://{headers.get('Host', '').strip().lower()}" for scheme in ("http", "https")}
        if origin.strip().lower() not in config.origins | own:
            return 403, "Refused: this origin is not on the guard's allow-list."
    elif (headers.get("Sec-Fetch-Site") or "").strip().lower() == "cross-site":
        if not (config.frames and framed(method, headers)):
            return 403, "Refused: cross-site request."
    if config.token:
        bearer = headers.get("Authorization", "")
        offered = headers.get("X-Libre-Token") or (bearer[7:] if bearer[:7].lower() == "bearer " else "")
        if not hmac.compare_digest(offered.encode(), config.token.encode()):
            return 401, "A valid guard token is required."
    return None


def local_page_catalog(headers):
    """Identify discovery by the Libre page after the normal authorization checks."""
    if (headers.get("Sec-Fetch-Site") != "same-origin"
            or headers.get("Sec-Fetch-Mode") not in {"cors", "same-origin"}
            or headers.get("Sec-Fetch-Dest") != "empty"):
        return False
    try:
        page = urlsplit(headers.get("Referer", ""))
    except ValueError:
        return False
    origin = f"{page.scheme}://{page.netloc}".lower()
    return (page.scheme in {"http", "https"} and page.netloc.lower() == headers["Host"].lower()
            and page.path in {"/", "/index.html"} and not page.fragment
            and headers.get("Origin", origin).lower() == origin)


class CatalogUnavailable(Exception):
    def __init__(self, status):
        self.status = status


def handler_for(config: Config, target_port: int):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "libre-bdobb-guard"
        sys_version = ""

        def _reply(self, status: int, detail: str):
            body = json.dumps({"detail": detail}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json_get(self, port, route, headers):
            conn = http.client.HTTPConnection(config.upstream_host, port, timeout=config.timeout)
            try:
                conn.request("GET", route, headers=headers)
                result = conn.getresponse()
                data = result.read()
                if result.status != 200:
                    raise CatalogUnavailable(result.status)
                return json.loads(data)
            finally:
                conn.close()

        def _earnings_data(self, path):
            params = parse_qs(urlsplit(self.path).query)
            query = {k: params[k][0] for k in ("symbol", "report") if params.get(k)}
            if not query.get("symbol"):
                return self._reply(400, "Choose a company symbol.")
            try:
                route = "/x/earnings_reports?" + urlencode({"symbol": query["symbol"]})
                reports = self._json_get(config.views_port, route, {}).get("results")
                if not isinstance(reports, list):
                    return self._reply(502, "Libre did not return a report list.")
                if path.endswith("/reports"):
                    relative = [
                        {"value": "FY0", "label": "FY0 · Latest release this fiscal year"},
                        {"value": "FY-1", "label": "FY-1 · Latest release previous fiscal year"},
                        {"value": "FQ0", "label": "FQ0 · Current fiscal quarter"},
                        {"value": "FQ-1", "label": "FQ-1 · Previous fiscal quarter"},
                        {"value": "FQ-4", "label": "FQ-4 · Same fiscal quarter last year"},
                    ]
                    tokens = {p["value"] for p in relative}
                    dated = [p for p in reports if p.get("value") not in tokens]
                    reports = dated[:1] + relative + dated[1:]
                    return self._earnings_response("application/json", json.dumps(reports).encode())
                date, label = fiscal_reports.select_report(query["symbol"], query.get("report"), reports)
                query["report"] = date
                if path.endswith("/scorecard"):
                    score = self._json_get(config.views_port, "/x/earnings?" + urlencode(query), {})
                    return self._earnings_response("application/json", json.dumps(score).encode())
                release = self._json_get(config.views_port, "/x/earnings_release?" + urlencode(query), {})
                url = next((s.get("url") for s in release.get("sources", []) if re.fullmatch(
                    r"https://www[.]sec[.]gov/Archives/edgar/data/[0-9]+/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_.-]+",
                    str(s.get("url") or ""))), None)
                if not url:
                    return self._reply(404, "No SEC earnings release is available for this selection.")
                document = self._json_get(config.data_port, "/api/v1/sec/edgar_document_markdown?" + urlencode({"url":url}), {})
                text = document.get("results", document).get("content")
                if not isinstance(text, str) or not text.strip():
                    return self._reply(404, "The SEC release has no readable document text.")
                data = json.dumps({"content": text, "url": url, "label": label}).encode()
            except fiscal_reports.ReportUnavailable as exc:
                return self._reply(404, str(exc))
            except CatalogUnavailable as exc:
                return self._reply(exc.status, "Libre could not retrieve this earnings release.")
            except (OSError, http.client.HTTPException, ValueError, AttributeError, TypeError):
                return self._reply(502, "Libre did not return a readable earnings release.")
            self._earnings_response("application/json", data)

        def _earnings_response(self, kind, data):
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        def _catalog(self, path, headers):
            def fetch(route):
                return self._json_get(target_port, route, headers)

            try:
                views = target_port == config.views_port
                if views and path == "/apps.json":
                    document = catalog.load_layouts(config.local_dir).apps
                elif path == "/apps.json":
                    document = fetch(path)
                    try:
                        widgets = fetch("/widgets.json")
                    except (CatalogUnavailable, OSError, http.client.HTTPException, ValueError):
                        widgets = {}  # Keep the original apps available while widgets refresh.
                    document = catalog.provider_apps(document, widgets)
                else:
                    document = fetch(path)
                    if views:
                        document = adapt_views_widgets(document)
                        if isinstance(document, dict):
                            # The original Company app binds these two cards to
                            # the same Report group. Their choices and handlers
                            # must share fiscal selections, including empty ones.
                            for widget_id in ("x_earnings", "x_earnings_release"):
                                for param in document.get(widget_id, {}).get("params", []):
                                    if (param.get("paramName") == "report" and urlsplit(param.get("optionsEndpoint", "")).path
                                            in {"/x/earnings_reports", "/x/workspace_earnings_reports"}):
                                        param["optionsEndpoint"] = EARNINGS_PAGE + "/reports"
                        score = document.get("x_earnings") if isinstance(document, dict) else None
                        if isinstance(score, dict) and urlsplit(score.get("endpoint", "")).path == "/x/earnings":
                            score["endpoint"] = EARNINGS_PAGE + "/scorecard"
                        earnings = document.get("x_earnings_release") if isinstance(document, dict) else None
                        if (isinstance(earnings, dict) and earnings.get("type") == "iframe"
                                and urlsplit(earnings.get("endpoint", "")).path == "/x/earnings_release"):
                            base = config.public_views or "http://" + self.headers["Host"]
                            earnings["endpoint"] = base + EARNINGS_PAGE
                    else:
                        try:
                            manual = catalog.load_layouts(config.local_dir).manual_widgets
                        except FileNotFoundError:
                            manual = set()  # OpenBB can be ready before Libre generates its layouts.
                        document = catalog.data_widgets(document, manual)
                        oecd_dimensions.bind_widget(document)
                        ecb_rates.bind_widget(document)
                        upcoming.bind_widget(document)
                        eodhd_quote.bind_widget(document)
                        etf_holdings.bind_widget(document)
                        if config.yahoo_history:
                            from cboe_table_metadata import add_alternate_source_column
                            add_alternate_source_column(document)
                data = json.dumps(document, separators=(",", ":"), ensure_ascii=False).encode()
            except CatalogUnavailable as error:
                return self._reply(error.status, "Libre did not serve this catalog.")
            except FileNotFoundError:
                return self._reply(503, "Libre has not generated its built-in dashboards yet.")
            except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, AttributeError):
                return self._reply(502, "Libre did not return a readable catalog.")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        def _forward(self):
            refused = refusal(self.headers, config, self.command)
            if refused:
                return self._reply(*refused)
            if (self.headers.get("Upgrade") or "").strip().lower() == "websocket":
                return self._tunnel()
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                return self._reply(400, "Bad Content-Length.")
            body = self.rfile.read(length) if length > 0 else None
            headers = {k: v for k, v in self.headers.items() if k.lower() not in STRIP_REQUEST}
            if config.token and headers.get("Authorization", "")[:7].lower() == "bearer ":
                del headers["Authorization"]          # the guard's own token is not the upstream's business
            headers["Host"] = f"127.0.0.1:{target_port}"
            path = self.path.partition("?")[0]
            if target_port == config.data_port and path == eodhd_quote.ROUTE:
                if not config.eodhd_quote_secret:
                    return self._reply(503, "EODHD quotes are not configured.")
                params = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
                symbols = params.get("symbol", [])
                if self.command != "GET":
                    return self._reply(405, "EODHD quotes require GET.")
                if (set(params) - {"symbol", "provider", "use_cache"} or len(symbols) != 1
                        or not re.fullmatch(r"[A-Z][A-Z0-9-]{0,15}", symbols[0].upper())
                        or params.get("provider", ["cboe"]) != ["cboe"]):
                    return self._reply(400, "Select one US stock or ETF symbol.")
                try:
                    snapshot = eodhd_quote.fetch(symbols[0].upper(), config.eodhd_quote_secret)
                except (OSError, ValueError, OverflowError, http.client.HTTPException):
                    return self._reply(502, "EODHD delayed quote unavailable.")
                return self._earnings_response("application/json", json.dumps(snapshot).encode())
            if target_port == config.data_port and path in {oecd_dimensions.WIDGET_ROUTE, oecd_dimensions.TABLE_PAGE} and self.command in {"GET", "HEAD"}:
                params = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
                detail = path == oecd_dimensions.TABLE_PAGE
                key = "table_id" if detail else "dataflow_id"
                ids = params.get(key, [])
                if len(ids) != 1 or not ids[0].strip():
                    return self._reply(400, "Select one OECD dataflow.")
                route = (oecd_dimensions.TABLE_ROUTE + "?" + urlencode({key: ids[0]}) if detail else
                         oecd_dimensions.PROVIDER_ROUTE + "?" + urlencode({key: ids[0], "output_format": "json"}))
                try:
                    source = self._json_get(target_port, route, {"Host": headers["Host"], "Accept-Encoding": "identity"})
                    render = oecd_dimensions.render_table_detail if detail else oecd_dimensions.render
                    page = render(source["results"])
                except CatalogUnavailable as exc:
                    return self._reply(exc.status, "Libre could not retrieve the OECD dataflow.")
                except (OSError, http.client.HTTPException, KeyError, TypeError, ValueError):
                    return self._reply(502, "Invalid OECD dimension response.")
                return self._earnings_response("text/html", page.encode())
            if target_port == config.data_port and path == ecb_rates.WIDGET_ROUTE and self.command in {"GET", "HEAD"}:
                if parse_qs(urlsplit(self.path).query, keep_blank_values=True) not in ({}, {"provider": ["ecb"]}):
                    return self._reply(400, "This widget accepts only ECB reference rates.")
                try:
                    document = self._json_get(target_port, ecb_rates.PROVIDER_ROUTE + "?provider=ecb",
                                              {"Host": headers["Host"], "Accept-Encoding": "identity"})
                    data = json.dumps(ecb_rates.widget_rows(document)).encode()
                except CatalogUnavailable as error:
                    return self._reply(error.status, "ECB reference rates are unavailable.")
                except (OSError, http.client.HTTPException, ValueError, TypeError):
                    return self._reply(502, "Libre did not return readable ECB reference rates.")
                return self._earnings_response("application/json", data)
            if target_port == config.views_port and self.command in {"GET", "HEAD"}:
                if path == EARNINGS_PAGE:
                    return self._earnings_response("text/html", EARNINGS_HTML)
                if path in {EARNINGS_PAGE + "/document", EARNINGS_PAGE + "/reports", EARNINGS_PAGE + "/scorecard"}:
                    if not REPORT_SLOTS.acquire(blocking=False):
                        return self._reply(429, "Earnings reports are busy. Retry shortly.")
                    try:
                        return self._earnings_data(path)
                    finally:
                        REPORT_SLOTS.release()
            eia_view = target_port == config.data_port and path == EIA_INTERNATIONAL and self.command == "GET"
            if eia_view:
                headers = {k: v for k, v in headers.items() if k.lower() != "accept-encoding"}
                headers["Accept-Encoding"] = "identity"
            native_catalog = target_port == config.views_port and (
                parse_qs(urlsplit(self.path).query).get("client") == ["libre"]
                or (self.path == "/widgets.json" and local_page_catalog(self.headers))
            )
            if self.command in {"GET", "HEAD"} and path in {"/apps.json", "/widgets.json"} and not native_catalog:
                # A translated document has its own bytes and length, even for HEAD.
                headers = {k: v for k, v in headers.items()
                           if k.lower() not in {"accept-encoding", "range"} and not k.lower().startswith("if-")}
                headers["Accept-Encoding"] = "identity"
                return self._catalog(path, headers)
            try:
                upstream_path, held = catalog.check_request(self.path, config.local_dir)
                upstream_path = catalog.adapt_date_request(upstream_path)
            except catalog.RelativeDateError as error:
                return self._reply(400, str(error))
            except (OSError, ValueError, TypeError, KeyError, AttributeError):
                return self._reply(503, "Libre's built-in card information is unavailable.")
            if held:
                return self._reply(409, held)
            if target_port == config.data_port and path == upcoming.WIDGET_ROUTE:
                if self.command not in {"GET", "HEAD"}:
                    return self._reply(405, "Upcoming events require GET.")
                try:
                    route = upcoming.route(parse_qs(urlsplit(upstream_path).query, keep_blank_values=True))
                except ValueError:
                    return self._reply(400, "Choose a single date in YYYY-MM-DD format.")
                try:
                    document = self._json_get(target_port, route, {"Host": headers["Host"], "Accept-Encoding": "identity"})
                    data = json.dumps(upcoming.widget_rows(document), allow_nan=False).encode()
                except CatalogUnavailable as error:
                    return self._reply(error.status, "Nasdaq events are unavailable.")
                except (OSError, http.client.HTTPException, ValueError, TypeError):
                    return self._reply(502, "Unreadable Nasdaq event previews.")
                return self._earnings_response("application/json", data)
            if target_port == config.data_port and path == etf_holdings.WIDGET_ROUTE:
                if self.command not in {"GET", "HEAD"}:
                    return self._reply(405, "Holdings require GET.")
                params = parse_qs(urlsplit(upstream_path).query, keep_blank_values=True)
                symbols = params.get("symbol", [])
                cache = params.get("use_cache", ["true"])
                if (set(params) - {"provider", "symbol", "use_cache"} or params.get("provider", ["tmx"]) != ["tmx"]
                        or len(symbols) != 1 or not symbols[0].strip() or len(symbols[0]) > 100
                        or len(cache) != 1 or cache[0].lower() not in {"true", "false"}):
                    return self._reply(400, "Choose one ETF symbol and a valid cache setting.")
                symbol = symbols[0].strip().upper()
                try:
                    holdings = self._json_get(target_port, etf_holdings.route(symbol, cache[0].lower()),
                                              {"Host": headers["Host"], "Accept-Encoding": "identity"})
                    data = etf_holdings.project(holdings, symbol)
                except CatalogUnavailable as error:
                    return self._reply(error.status, "The ETF holdings provider is unavailable.")
                except (OSError, http.client.HTTPException, ValueError, AttributeError, TypeError):
                    return self._reply(502, "Libre could not read the ETF holdings.")
                return self._earnings_response("application/json", json.dumps(data).encode())
            upstream = http.client.HTTPConnection(config.upstream_host, target_port, timeout=config.timeout)
            try:
                upstream.request(self.command, upstream_path, body=body, headers=headers)
                response = upstream.getresponse()
                data = response.read()
            except (OSError, http.client.HTTPException) as error:
                return self._reply(502, f"Libre Terminal did not answer: {type(error).__name__}.")
            finally:
                upstream.close()
            if (config.yahoo_history and self.command == "GET" and target_port == config.data_port and path in HISTORY_ROUTES
                    and response.status in {400, 403, 500, 502}):
                route = yahoo_history_route(upstream_path, data)
                if route:
                    try:
                        alternate = self._json_get(target_port, route, {"Host": headers["Host"]})
                        chart = parse_qs(urlsplit(route).query).get("chart") == ["true"]
                        alternative = label_yahoo_history(alternate) if chart else label_yahoo_table(alternate)
                    except (CatalogUnavailable, OSError, http.client.HTTPException, ValueError):
                        alternative = None
                    if alternative:
                        return self._earnings_response("application/json", json.dumps(alternative).encode())
            try:
                stripped = STRIP_RESPONSE
                if (eia_view and response.status == 200 and
                        response.getheader("Content-Type", "").split(";")[0].strip() == "text/html" and
                        not response.getheader("Content-Encoding")):
                    replacement = eia_external_view(data, target_port)
                    if replacement is not None:
                        data = replacement
                        stripped = stripped | {"etag", "last-modified", "digest", "content-md5"}
                self.send_response(response.status)
                if native_catalog and path in {"/widgets.json", "/apps.json"}:
                    stripped = stripped | {"cache-control"}
                    self.send_header("Cache-Control", "no-store")
                for name, value in response.getheaders():
                    if name.lower() not in stripped:
                        self.send_header(name, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)
            except OSError:          # the caller hung up before the answer was written
                self.close_connection = True

        def _tunnel(self):
            """A WebSocket, admitted by the same checks: hand the handshake on as a local client's, then relay bytes.

            The pages Libre Terminal serves for its framed widgets fetch their data over a socket to
            the address they were loaded from. Nothing is read or changed after the handshake.
            """
            if self.command != "GET":
                return self._reply(400, "A WebSocket handshake is a GET.")
            lines = [f"GET {self.path} HTTP/1.1", f"Host: 127.0.0.1:{target_port}"]
            for name, value in self.headers.items():
                low = name.lower()
                if low in WEBSOCKET_KEEP or low not in STRIP_REQUEST:
                    if low == "authorization" and config.token and value[:7].lower() == "bearer ":
                        continue
                    lines.append(f"{name}: {value}")
            try:
                upstream = socket.create_connection((config.upstream_host, target_port), timeout=config.timeout)
            except OSError as error:
                return self._reply(502, f"Libre Terminal did not answer: {type(error).__name__}.")
            self.close_connection = True
            client = self.connection
            try:
                upstream.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))
                upstream.settimeout(None)
                while True:
                    ready, _, _ = select.select([client, upstream], [], [], 3600)
                    if not ready:          # an hour of silence in both directions
                        break
                    for source in ready:
                        data = source.recv(65536)
                        if not data:
                            return
                        (upstream if source is client else client).sendall(data)
            except OSError:
                pass
            finally:
                upstream.close()

        do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = _forward

        def log_message(self, *args):          # request lines may carry symbols a user typed; keep them out of logs
            pass

    return Handler


def serve(config: Config, bind: str = "0.0.0.0") -> list[ThreadingHTTPServer]:
    servers = []
    for listen_port, target_port in config.routes.items():
        server = ThreadingHTTPServer((bind, listen_port), handler_for(config, target_port))
        server.daemon_threads = True
        Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
    return servers


def main():
    config = Config()
    serve(config, os.environ.get("LIBRE_GUARD_BIND", "0.0.0.0"))
    routes = ", ".join(f":{a} -> :{b}" for a, b in config.routes.items())
    print(f"guard listening ({routes}); origins: {sorted(config.origins)}; hosts: {sorted(config.hosts)}; "
          f"token: {'required' if config.token else 'not set'}; frames: {'admitted' if config.frames else 'refused'}", flush=True)
    try:
        import signal
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        signal.pause()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
