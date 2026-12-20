# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Adapt the pinned Libre service's public catalogs to BDOBB's apps import format."""
import json
import re
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, unquote_plus
from zoneinfo import ZoneInfo

# Same provider and command on the installed OpenBB domain router.
RENAMES = {
    "fixedincome_rate_ecb_ecb_obb": "ecb_key_interest_rates_ecb_obb",
    "tmx_equity_historical_tmx_obb": "equity_price_historical_tmx_obb",
    "tmx_derivatives_futures_historical_tmx_obb": "derivatives_futures_historical_tmx_obb",
    "tmx_currency_historical_tmx_obb": "currency_price_historical_tmx_obb",
    "tmx_etf_historical_tmx_obb": "etf_historical_tmx_obb",
    "tmx_index_historical_tmx_obb": "index_price_historical_tmx_obb",
    "usda_psd_report_custom_obb": "commodity_psd_report_usda_obb",
    "yfinance_derivatives_options_chains_custom_obb": "derivatives_options_chains_yfinance_obb",
}

# The GET endpoints require a symbol in OpenAPI. These four manifests omit its control.
SYMBOL_REQUIRED = {"derivatives_futures_historical_tmx_obb", "currency_price_historical_tmx_obb",
                   "index_price_historical_tmx_obb", "derivatives_options_chains_yfinance_obb"}

FISCAL_PARAMS = {
    "ustreasury_spending_explorer_us_treasury_obb": ("fiscal_year", "fiscal_year", 9),
    "etf_nport_disclosure_sec_obb": ("quarter", "quarter", 12),
    "sec_nport_fund_metrics_sec_obb": ("quarter", "quarter", 12),
}
NPORT_ROUTES = {"/api/v1/etf/nport_disclosure", "/api/v1/sec/nport_fund_metrics"}
DATE_KEYS = {"date", "start_date", "end_date"}


class RelativeDateError(ValueError):
    """A recognized relative default cannot be represented safely."""


def resolve_relative_dates(path, now=None):
    """Libre defaults resolve on every request, in New York, with weekday-only bday.

    Do not turn bday into exchange-calendar bd: Thanksgiving is a weekday in
    Libre's contract. Leave all unrelated query segments byte-for-byte intact.
    """
    base, sep, query = path.partition("?")
    if not sep or not base.startswith(("/api/v1/", "/x/")):
        return path
    now = now or datetime.now(ZoneInfo("America/New_York"))
    if now.tzinfo is None:
        raise RelativeDateError("Relative dates need a timezone-aware clock.")
    today = now.astimezone(ZoneInfo("America/New_York")).date()
    parts = []
    for part in query.split("&"):
        key, eq, raw = part.partition("=")
        match = re.fullmatch(r"@(days|bday):(-?\d+)", unquote_plus(raw)) if unquote_plus(key) in DATE_KEYS else None
        if match:
            try:
                count = int(match[2])
                if abs(count) > 366000:
                    raise ValueError("offset")
                day = today
                if match[1] == "days":
                    day += timedelta(days=count)
                else:
                    step, left = (-1 if count < 0 else 1), abs(count)
                    while left and day.weekday() >= 5:
                        day += timedelta(days=step)
                        if day.weekday() < 5:
                            left -= 1
                    weeks, left = divmod(left, 5)
                    day += timedelta(days=weeks * 7 * step)
                    while left:
                        day += timedelta(days=step)
                        if day.weekday() < 5:
                            left -= 1
                part = key + "=" + day.isoformat()
            except (ValueError, OverflowError) as error:
                raise RelativeDateError("Relative date offset is outside the supported range.") from error
        parts.append(part)
    return base + "?" + "&".join(parts)


def adapt_date_request(path, now=None):
    path = resolve_relative_dates(path, now)
    base, sep, query = path.partition("?")
    if base not in NPORT_ROUTES or not sep:
        return path
    values = dict(parse_qsl(query, keep_blank_values=True))
    quarter = re.fullmatch(r"(\d{4})-Q([1-4])", values.get("quarter", ""))
    if not quarter:
        return path
    # A combined reporting quarter carries its own calendar year; an old saved
    # numeric-year field cannot contradict the newly selected combined period.
    parts = []
    for part in query.split("&"):
        key = unquote_plus(part.partition("=")[0])
        if key == "year":
            continue
        parts.append(part.partition("=")[0] + "=" + quarter[2] if key == "quarter" else part)
    parts.append("year=" + quarter[1])
    return base + "?" + "&".join(parts)


def provider_apps(apps, widgets):
    if not isinstance(apps, list) or not isinstance(widgets, dict):
        return apps

    def served(old):
        new = RENAMES.get(old) if isinstance(old, str) else None
        return new if new and old not in widgets and new in widgets else old

    for app in apps:
        if not isinstance(app, dict):
            continue
        tabs = app.get("tabs")
        for tab in tabs.values() if isinstance(tabs, dict) else ():
            if isinstance(tab, dict) and isinstance(tab.get("layout"), list):
                for card in tab["layout"]:
                    if isinstance(card, dict) and "i" in card:
                        card["i"] = served(card["i"])
        for group in app.get("groups") or ():
            if isinstance(group, dict) and isinstance(group.get("widgetIds"), list):
                group["widgetIds"] = [served(old) for old in group["widgetIds"]]
    return apps


REPAIRED_PROVIDER_HOLDS = {
    "ny_core_trend_inflation_federal_reserve_obb": "Broken upstream: the New York Fed file currently returns no rows. Normally in U.S. Economy > Inflation.",
    "finra_equity_securities_finra_obb": "Broken upstream: FINRA lookup not readable. Normally in Screeners & Movers > Lookup & Reference.",
    "fixedincome_government_treasury_prices_us_treasury_obb": "Broken upstream: TreasuryDirect blocks the request (HTTP 403); Canadian prices still available via the source switcher. Normally in Rates & Curves > United States.",
    "sec_sic_search_sec_obb": "Broken upstream: SEC changed the columns of its SIC code list. Normally in Screeners & Movers > Lookup & Reference.",
    "usda_farm_household_income_and_characteristics_usda_obb": "Broken upstream: USDA labels the latest year '2025P', which the reader cannot parse. Normally in Agriculture & Food > USDA Data Library.",
    "usda_livestock_and_meat_domestic_data_usda_obb": "Broken upstream: USDA renamed the file inside its archive. Normally in Agriculture & Food > USDA Data Library.",
    "usda_livestock_and_meat_international_trade_data_usda_obb": "Broken upstream: USDA returns no rows for any table right now. Normally in Agriculture & Food > USDA Data Library.",
    "usda_publication_documents_custom_obb": "Broken upstream: USDA ERS publication list returns no documents for any series (probed twice, 2026-11-23). Normally in Agriculture & Food > Supply & Demand.",
    "usda_vegetables_and_pulses_usda_obb": "Broken upstream: USDA renamed the file inside its archive. Normally in Agriculture & Food > USDA Data Library."
}


_CHART_TYPES = {"line", "bar", "area", "scatter", "step"}
_CHART_FORMATTERS = {"int", "none", "percent", "normalized", "normalizedPercent", "dateToYear", "currency"}


def _chart_field(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 4096


def _chart_recipe(chart, columns):
    """Versioned transport for the source's explicit row-chart choices only."""
    if not isinstance(chart, dict) or set(chart) - {"x", "ys", "type", "split"}:
        raise ValueError("Invalid Libre chart recipe")
    x, ys, style = chart.get("x"), chart.get("ys"), chart.get("type", "line")
    if not _chart_field(x) or not isinstance(ys, list) or not 1 <= len(ys) <= 8 or not all(_chart_field(y) for y in ys) or len(set(ys)) != len(ys) or not isinstance(style, str) or style not in _CHART_TYPES:
        raise ValueError("Invalid Libre chart selection")
    split = chart.get("split", "")
    if not isinstance(split, str) or len(split) > 4096:
        raise ValueError("Invalid Libre chart split")
    recipe = {"schemaVersion": 1, "kind": "libre-quick-chart", "x": x, "ys": list(ys), "type": style}
    if "split" in chart:
        recipe["split"] = split
    formats = []
    if not isinstance(columns, dict):
        raise ValueError("Invalid Libre chart columns")
    headers, fields = columns.get("h", {}), columns.get("f", {})
    if not isinstance(headers, dict) or not isinstance(fields, dict):
        raise ValueError("Invalid Libre chart column controls")
    for key in dict.fromkeys([x, *ys, *([split] if split else [])]):
        entry = {"field": key}
        if key in headers:
            if not _chart_field(headers[key]):
                raise ValueError("Invalid Libre chart header")
            entry["headerName"] = headers[key]
        controls = fields.get(key, {})
        if not isinstance(controls, dict):
            raise ValueError("Invalid Libre chart field controls")
        if "formatterFn" in controls:
            formatter = controls["formatterFn"]
            if formatter is not None and (not isinstance(formatter, str) or formatter not in _CHART_FORMATTERS):
                raise ValueError("Unknown Libre chart formatter")
            entry["formatterFn"] = formatter
        if "suffix" in controls:
            suffix = controls["suffix"]
            if suffix is not None and (not isinstance(suffix, str) or len(suffix) > 256):
                raise ValueError("Invalid Libre chart suffix")
            entry["suffix"] = suffix
        if len(entry) > 1:
            formats.append(entry)
    if formats:
        recipe["formats"] = formats
    return recipe


class Layouts:
    def __init__(self, bundle):
        self.apps = []
        self.columns = bundle.get("columns", {})
        self.gates = {}
        self.manual_widgets = set()
        for dashboard in bundle["dashboards"]:
            if dashboard.get("source") != "app":
                continue
            tabs = {}
            for tab in dashboard["tabs"]:
                layout = []
                for item in tab["items"]:
                    layout.append(self._card(dashboard["id"], tab["id"], item))
                tabs[tab["id"]] = {"id": tab["id"], "name": tab["name"], "layout": layout}
            groups = [{"type": "param", "name": g["name"], "paramName": g["paramName"],
                       "defaultValue": g["value"] if g.get("value") is not None else ""} for g in dashboard.get("groups", [])]
            self.apps.append({"name": dashboard["name"], "description": dashboard.get("description", ""),
                              "tabs": tabs, "groups": groups})

    def _card(self, dashboard_id, tab_id, item):
        if item.get("manual") and item["manual"] == REPAIRED_PROVIDER_HOLDS.get(item["widgetId"]):
            item = {k: v for k, v in item.items() if k != "manual"}
        gate = json.dumps([dashboard_id, tab_id, item["uid"], item["widgetId"]], separators=(",", ":"))
        params = {k: v if isinstance(v, str) else json.dumps(v, separators=(",", ":"))
                  for k, v in item.get("params", {}).items()}
        if item.get("manual") or item.get("needsKey") or item.get("require"):
            params["libre_card"] = gate
        # Keep an identity for every source position: a saved card may have been
        # held when it was imported and become available since the last rebuild.
        self.gates[gate] = item
        if item.get("manual"):
            self.manual_widgets.add(item["widgetId"])
        native = {"schemaVersion": 1, "profile": "v3", "title": item.get("title") or item["name"]}
        table = {}
        if item.get("cols"):
            table["columnOrder"] = item["cols"]
        sort = item.get("sort")
        if sort is None and item["widgetId"] == "equity_fundamental_dividends_yfinance_obb":
            sort = "ex_dividend_date:desc"
        if sort:
            table["sorting"] = []
            for key in sort.split(","):
                field, order = key.rsplit(":", 1)
                table["sorting"].append({"id": field, "desc": order == "desc"})
        if table:
            native["table"] = table
        state = {"params": params, "extensions": {"bdobb": native}}
        single_company_card = (
            dashboard_id == "d:eq-company" and tab_id == "price-peers"
            and (item["uid"], item["widgetId"]) in {
                ("price-peers-2", "equity_fundamental_metrics_yfinance_obb"),
                ("price-peers-3", "equity_price_quote_yfinance_obb"),
            }
            and "," not in params.get("symbol", "")
        )
        market_status = (
            dashboard_id == "d:eq-screen" and tab_id == "lookup-reference"
            and item["uid"] == "lookup-reference-4"
            and item["widgetId"] == "nasdaq_markets_status_nasdaq_obb"
        )
        single_etf_risk = (
            dashboard_id == "d:etfs" and tab_id == "etf-profile"
            and item["uid"] == "etf-profile-5"
            and item["widgetId"] == "yfinance_funds_risk_yfinance_obb"
            and "," not in params.get("symbol", "")
        )
        if not item.get("view") and (single_company_card or market_status or single_etf_risk or item["widgetId"] in {
            "yfinance_company_calendar_yfinance_obb", "equity_estimates_consensus_yfinance_obb",
        }):
            native["view"] = "transposed"
            state["transpose"] = True
        if item.get("view") == "chart":
            chart = item.get("chart")
            state["chartView"] = {"enabled": True, "chartType": chart.get("type", "line") if isinstance(chart, dict) else "line"}
            if chart is not None:
                state["chartView"]["bdobbRecipe"] = _chart_recipe(chart, self.columns.get(item["widgetId"], {}))
        return {**{k: item[k] for k in ("x", "y", "w", "h")}, "i": item["widgetId"],
                       "state": state, "groups": item.get("groups", [])}


@lru_cache(maxsize=2)
def _read_layouts(path, revision):
    return Layouts(json.loads(path.read_bytes()))


def load_layouts(directory):
    path = Path(directory) / "dashboards.json"
    st = path.stat()
    return _read_layouts(path, (st.st_ino, st.st_mtime_ns, st.st_size))


def data_widgets(widgets, manual_widgets):
    if not isinstance(widgets, dict):
        return widgets
    # Pinned provider assets can outlive corrected Python model/router metadata.
    mct = widgets.get("ny_core_trend_inflation_federal_reserve_obb", {})
    if mct.get("endpoint") == "/api/v1/federal_reserve/ny/core_trend_inflation":
        for column in mct.get("data", {}).get("table", {}).get("columnsDefs", []):
            if column.get("field") == "mct_upper_2":
                column.update(field="mct_normalized", headerName="MCT (Normalized)",
                              headerTooltip="The normalized Multivariate Core Trend series used in sector charts.")
    dividends = widgets.get("equity_fundamental_dividends_yfinance_obb", {})
    if dividends.get("endpoint") == "/api/v1/equity/fundamental/dividends":
        for column in dividends.get("data", {}).get("table", {}).get("columnsDefs", []):
            if column.get("field") == "amount" and column.get("cellDataType") == "number":
                # Match the Libre card's four-place per-share amounts after stock splits.
                column.setdefault("decimalPlaces", 4)
    earnings = widgets.get("equity_calendar_earnings_yfinance_obb", {})
    if earnings.get("endpoint") == "/api/v1/equity/calendar/earnings":
        # Yahoo maps Reported EPS into the shared eps_previous field.
        for column in earnings.get("data", {}).get("table", {}).get("columnsDefs", []):
            if column.get("field") == "eps_previous" and column.get("headerName") == "EPS Previous":
                column.update(headerName="Reported EPS",
                              headerTooltip="Earnings per share reported for this earnings event.")
    calendar = widgets.get("equity_calendar_dividend_nasdaq_obb", {})
    if calendar.get("endpoint") == "/api/v1/equity/calendar/dividend":
        # Nasdaq reports sub-cent amounts as small as 0.0000001.
        for column in calendar.get("data", {}).get("table", {}).get("columnsDefs", []):
            if (column.get("field") in ("amount", "annualized_amount")
                    and column.get("cellDataType") == "number" and column.get("formatterFn") is None):
                column.setdefault("decimalPlaces", 10)
    for kind in ("institutional", "mutual_fund"):
        holdings = widgets.get(f"yfinance_ownership_{kind}_yfinance_obb", {})
        if holdings.get("endpoint") != f"/api/v1/yfinance/ownership/{kind}":
            continue
        for column in holdings.get("data", {}).get("table", {}).get("columnsDefs", []):
            if (column.get("field") in ("shares", "value") and column.get("cellDataType") == "number"
                    and column.get("formatterFn") is None):
                column["formatterFn"] = "none"
    book = widgets.get("deribit_market_book_summary_deribit_obb", {})
    if book.get("endpoint") == "/api/v1/deribit/market/book_summary":
        # Option premiums can be much smaller than a hundredth of a coin.
        prices = ("last_price", "bid", "ask", "mid", "mark_price", "high", "low",
                  "estimated_delivery_price", "underlying_price")
        for column in book.get("data", {}).get("table", {}).get("columnsDefs", []):
            if (column.get("field") in prices and column.get("cellDataType") == "number"
                    and column.get("formatterFn") is None):
                column["formatterFn"] = "none"
    treasury = widgets.get("fixedincome_government_treasury_prices_us_treasury_obb", {})
    if treasury.get("endpoint") == "/api/v1/fixedincome/government/treasury_prices":
        # The route returns a provider union, not one shared fixed column schema.
        # The old helper can nondeterministically attach TMX columns to US rows.
        treasury.get("data", {}).get("table", {}).pop("columnsDefs", None)
    for widget_id, (name, kind, month) in FISCAL_PARAMS.items():
        for param in widgets.get(widget_id, {}).get("params", []):
            if param.get("paramName") == name:
                param.update(type=kind, fiscalYearEnd=month, show=True)
                # Preserve None: the backend's latest-published default is not
                # equivalent to the current fiscal period.
    # These provider models require a ticker even though the shared route allows omission.
    for widget_id in (
        "yfinance_funds_performance_yfinance_obb",
        "yfinance_funds_ratings_yfinance_obb",
        "yfinance_funds_risk_yfinance_obb",
        "yfinance_ownership_mutual_fund_yfinance_obb",
        "equity_estimates_price_target_yfinance_obb",
    ):
        for param in widgets.get(widget_id, {}).get("params", []):
            if param.get("paramName") == "symbol":
                param.update(optional=False, show=True)
    for widget_id in SYMBOL_REQUIRED | manual_widgets:
        if not isinstance(widgets.get(widget_id), dict):
            continue
        params = widgets[widget_id].setdefault("params", [])
        names = {p.get("paramName") for p in params if isinstance(p, dict)}
        if widget_id in SYMBOL_REQUIRED and "symbol" not in names:
            params.insert(0, {"paramName": "symbol", "label": "Symbol", "type": "text",
                              "show": True, "optional": False})
        if widget_id in manual_widgets and "libre_load" not in names:
            params.append({"paramName": "libre_load", "label": "Load held Libre card", "type": "text",
                           "description": "Set to yes to request this manually loaded card.",
                           "optional": True, "show": True})
    psd = widgets.get("commodity_psd_report_usda_obb", {})
    if isinstance(psd, dict) and psd.get("type") == "pdf" and psd.get("endpoint") == "/api/v1/commodity/psd_report":
        # This Libre route accepts selected circular URLs in the JSON POST body.
        # BDOBB's document viewer sends that shape; its plain PDF card sends a GET.
        psd["type"] = "multi_file_viewer"
        controls = [
            {"paramName": "commodity", "label": "Commodity", "type": "endpoint",
             "optionsEndpoint": "/api/v1/usda/psd_report_commodities", "optional": True},
            {"paramName": "urls", "type": "endpoint", "optionsEndpoint": "/api/v1/usda/psd_report_urls",
             "optionsParams": {"commodity": "$commodity"}, "multiSelect": True,
             "show": False, "roles": ["fileSelector"]},
        ]
        names = {p.get("paramName") for p in psd["params"] if isinstance(p, dict)}
        psd["params"].extend(p for p in controls if p["paramName"] not in names)
    from ny_fed_routes import repair_ny_endpoints
    repair_ny_endpoints(widgets)
    return widgets


def check_request(path, directory):
    """Remove adapter parameters before forwarding; consult only the generated built-in layout."""
    base, _, query = path.partition("?")
    if not query:
        return path, None
    pairs = parse_qsl(query, keep_blank_values=True)
    values = dict(pairs)
    if "libre_card" not in values and "libre_load" not in values:
        return path, None
    if "libre_card" in values:
        item = load_layouts(directory).gates.get(values["libre_card"])
        if item is None:
            return path, "This Libre card moved. Import the current layout."
        if item.get("needsKey"):
            return path, f"Configure {item['needsKey']} in Libre Terminal and regenerate its dashboards."
        if item.get("manual") and values.get("libre_load", "").lower() != "yes":
            return path, item["manual"] + " Set Load held Libre card to yes in Parameters to continue."
        missing = [name for name in item.get("require", []) if not values.get(name, "").strip()]
        if missing:
            return path, "Choose " + ", ".join(missing) + " in Parameters to continue."
    # Untouched query segments retain ordering, duplicates, quoting and blank values.
    kept = [part for part in query.split("&")
            if unquote_plus(part.partition("=")[0]) not in {"libre_card", "libre_load"}]
    return base + ("?" + "&".join(kept) if kept else ""), None
