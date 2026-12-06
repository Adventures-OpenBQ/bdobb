"""Make fallback attribution visible in the Cboe equity and ETF daily history tables."""

TABLES = {
    "equity_price_historical_cboe_obb": "/api/v1/equity/price/historical",
    "etf_historical_cboe_obb": "/api/v1/etf/historical",
}


def add_alternate_source_column(widgets):
    for widget_id, path in TABLES.items():
        widget = widgets.get(widget_id) or {}
        if widget.get("type") != "table" or widget.get("endpoint") != path:
            continue
        columns = widget.get("data", {}).get("table", {}).get("columnsDefs")
        if not isinstance(columns, list) or any(column.get("field") == "alternate_source" for column in columns):
            continue
        columns.insert(0, {
            "field": "alternate_source",
            "headerName": "Alternate source",
            "headerTooltip": "Source of daily prices and volume when Cboe is unavailable. Blank for the primary response.",
            "pinned": "left",
            "width": 144,
            "cellDataType": "text",
        })
