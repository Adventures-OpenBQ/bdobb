"""EODHD delayed US stock/ETF snapshots for the original BDOBB quote table."""
from datetime import datetime, timezone
from http.client import HTTPSConnection
import json
import math
from pathlib import Path
import re
from urllib.parse import urlencode

ROUTE = "/openbb/eodhd-quote"
SOURCE_ROUTE = "/api/v1/equity/price/quote"
FIELDS = {"open": "open", "high": "high", "low": "low", "previousClose": "prev_close",
          "volume": "volume", "change": "change", "change_p": "change_percent"}
COLUMNS = [("symbol", "Symbol"), ("last_price", "Last price"), ("source", "Source"),
           ("delay", "Feed delay"), ("as_of", "Quote time (UTC)"),
           ("prev_close", "Previous close"), ("open", "Open"), ("high", "High"),
           ("low", "Low"), ("volume", "Volume"), ("change", "Change")]


def bind_widget(widgets):
    if not isinstance(widgets, dict):
        return
    widget = widgets.get("equity_price_quote_cboe_obb", {})
    if widget.get("type") != "table" or widget.get("endpoint") != SOURCE_ROUTE:
        return
    for param in widget.get("params", []):
        if param.get("paramName") == "symbol":
            param.pop("optionsEndpoint", None)
            param["type"] = "text"
    widget["endpoint"] = ROUTE
    widget["source"] = ["EODHD"]
    widget["name"] = "Quote (EODHD · 15–20 min delayed)"
    widget["description"] = "Latest available EODHD US equity or ETF snapshot, with the provider's quote timestamp."
    widget["data"]["table"]["showAll"] = False
    widget["data"]["table"]["columnsDefs"] = [
        {"field": field, "headerName": header, **({"width": 228} if field == "as_of" else {}),
         "cellDataType": "text" if field in {"symbol", "source", "delay", "as_of"} else "number"}
        for field, header in COLUMNS
    ]


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def quote_row(symbol, raw):
    if not isinstance(raw, dict) or raw.get("code") not in (symbol, symbol + ".US"):
        raise ValueError("Unexpected instrument")
    stamp, price = raw.get("timestamp"), raw.get("close")
    if not finite(stamp) or stamp <= 0 or not finite(price) or price <= 0:
        raise ValueError("Missing quote time or price")
    row = {"symbol": symbol, "last_price": price, "source": "EODHD", "delay": "15–20 min",
           "last_timestamp": datetime.fromtimestamp(stamp, timezone.utc).isoformat().replace("+00:00", "Z")}
    row["as_of"] = datetime.fromtimestamp(stamp, timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    row.update({target: raw[key] for key, target in FIELDS.items() if finite(raw.get(key))})
    return row


def fetch(symbol, secret_file):
    token = Path(secret_file).read_text().strip()
    if not token:
        raise OSError("Missing EODHD credential")
    if not re.fullmatch(r"[A-Z][A-Z0-9-]{0,15}", symbol):
        raise ValueError("Invalid US symbol")
    conn = HTTPSConnection("eodhd.com", timeout=12)
    try:
        query = urlencode({"fmt": "json", "api_token": token})
        conn.request("GET", f"/api/real-time/{symbol}.US?{query}", headers={"Accept": "application/json"})
        reply = conn.getresponse()
        if reply.status != 200:
            raise OSError("EODHD quote unavailable")
        body = reply.read(65537)
        if len(body) > 65536:
            raise ValueError("Unexpected quote response size")
        return {"provider": "eodhd", "results": [quote_row(symbol, json.loads(body))]}
    finally:
        conn.close()
