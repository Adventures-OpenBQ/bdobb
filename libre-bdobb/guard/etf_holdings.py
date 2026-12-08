"""Serve the saved ETF holdings table with SPY's dated SEC filing and TMX's covered funds."""
from datetime import date
from urllib.parse import urlencode

WIDGET_ROUTE = "/openbb/etf-holdings"
TMX_ROUTE = "/api/v1/etf/holdings"


def bind_widget(widgets):
    widget = widgets.get("etf_holdings_tmx_obb", {}) if isinstance(widgets, dict) else {}
    if widget.get("type") != "table" or widget.get("endpoint") != TMX_ROUTE:
        return
    widget.update(endpoint=WIDGET_ROUTE, source=["TMX", "SEC N-PORT"],
                  description="SPY holdings from its dated SEC N-PORT filing. Other funds use TMX.")
    columns = widget["data"]["table"]["columnsDefs"]
    columns[0:0] = [{"field": "source", "headerName": "Source"}, {"field": "as_of", "headerName": "Filing period end"}]


def route(symbol, use_cache):
    sec = symbol == "SPY"
    path = "/api/v1/etf/nport_disclosure" if sec else TMX_ROUTE
    return path + "?" + urlencode({"provider": "sec" if sec else "tmx", "symbol": symbol, "use_cache": use_cache})


def project(document, symbol):
    sec = symbol == "SPY"
    rows = document.get("results")
    if document.get("provider") != ("sec" if sec else "tmx") or not isinstance(rows, list):
        raise ValueError("Unexpected ETF holdings response")
    if not sec:
        return {**document, "results": [{**row, "source": "TMX"} for row in rows]}
    period = document.get("extra", {}).get("results_metadata", {}).get("period_ending")
    if rows and (not isinstance(period, str) or date.fromisoformat(period).isoformat() != period):
        raise ValueError("Missing SEC reporting period")
    return {**document, "results": [{**row, "source": "SEC N-PORT", "as_of": period,
                                      "market_value": row.get("value"),
                                      "shares": row.get("balance") if row.get("units") == "NS" else None}
                                     for row in rows]}
