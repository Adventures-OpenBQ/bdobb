"""Present the ECB's single dated rate object as a row for its Workspace widget."""
WIDGET_ROUTE = "/openbb/ecb-reference-rates"
PROVIDER_ROUTE = "/api/v1/currency/reference_rates"


def bind_widget(catalog):
    widget = catalog.get("currency_reference_rates_ecb_obb") if isinstance(catalog, dict) else None
    if isinstance(widget, dict) and widget.get("type") == "table" and widget.get("endpoint") == PROVIDER_ROUTE:
        widget["endpoint"] = WIDGET_ROUTE
        # The default two-decimal display loses published digits on FX rates.
        # Keep numeric values for sorting and export, and display them as supplied.
        for column in widget.get("data", {}).get("table", {}).get("columnsDefs", []):
            if column.get("cellDataType") == "number" and column.get("formatterFn") is None:
                column["formatterFn"] = "none"


def widget_rows(document):
    if not isinstance(document, dict) or "results" not in document:
        raise ValueError("Expected an ECB result")
    raw = document["results"]
    if raw is None:
        rows = []
    elif isinstance(raw, dict):
        rows = [raw] if raw else []
    elif isinstance(raw, list):
        rows = raw
    else:
        raise ValueError("Expected a dated rate object or row list")
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Invalid ECB row")
        mapped = {key.lower(): value for key, value in row.items()}
        if len(mapped) != len(row):
            raise ValueError("Ambiguous currency fields")
        result.append(mapped)
    return {**document, "results": result}
