# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Translate Libre quote-board and FX display hints in the adapter catalog."""


WATCHLIST_WIDTHS = {"name": 82, "currency": 42, "price": 72, "chg_pct": 67, "ytd": 71}


def adapt_views_widgets(widgets):
    if not isinstance(widgets, dict):
        return widgets
    adapted = dict(widgets)
    for widget_id, endpoint, internal, scaled_amounts in (
        ("x_comps", "/x/comps", ("_hl", "_pin", "_stat"), ("mcap_usd", "ev_usd")),
        ("x_global_yields", "/x/global_yields", ("_m3_kind",), ()),
        ("x_roic_dupont", "/x/roic_dupont", (), ("nopat", "invested_capital")),
        ("x_cds_indices", "/x/cds_indices", (), ("notional_mn",)),
    ):
        widget = widgets.get(widget_id)
        if not isinstance(widget, dict) or widget.get("type") != "table" or widget.get("endpoint") != endpoint:
            continue
        data = widget.get("data")
        table = data.get("table") if isinstance(data, dict) else None
        columns = table.get("columnsDefs") if isinstance(table, dict) else None
        if isinstance(columns, list):
            defined = {c["field"] for c in columns if isinstance(c, dict) and isinstance(c.get("field"), str)}
            # Amounts already expressed in millions or billions need no further scaling.
            updated = []
            for column in columns:
                if isinstance(column, dict):
                    field = column.get("field")
                    if field in internal:
                        column = dict(column, hide=True)
                    elif field in scaled_amounts:
                        column = dict(column, abbreviate=False)
                updated.append(column)
            updated.extend({"field": field, "hide": True} for field in internal if field not in defined)
            adapted[widget_id] = dict(widget, data=dict(data, table=dict(table, columnsDefs=updated)))
    fx = widgets.get("x_fx_matrix")
    if isinstance(fx, dict) and fx.get("type") == "table":
        data = fx.get("data")
        table = data.get("table") if isinstance(data, dict) else None
        columns = table.get("columnsDefs") if isinstance(table, dict) else None
        if isinstance(columns, list) and columns:
            updated = list(columns)
            if not any(isinstance(col, dict) and col.get("field") == "_fmt" for col in columns):
                updated.append({"field": "_fmt", "headerName": "Row formatting", "hide": True, "cellDataType": "object"})
            adapted["x_fx_matrix"] = dict(fx, data=dict(data, table=dict(table, columnsDefs=updated, rowFormatField="_fmt")))
    for widget_id in ("x_watchlist", "x_board"):
        widget = widgets.get(widget_id)
        if not isinstance(widget, dict) or widget.get("type") != "table":
            continue
        data = widget.get("data")
        table = data.get("table") if isinstance(data, dict) else None
        columns = table.get("columnsDefs") if isinstance(table, dict) else None
        if not isinstance(columns, list):
            continue
        updated = []
        has_spark = False
        has_fmt = False
        for col in columns:
            if isinstance(col, dict):
                field = col.get("field")
                if widget_id == "x_watchlist" and isinstance(field, str) and field in WATCHLIST_WIDTHS:
                    col = {"width": WATCHLIST_WIDTHS[field], **col}
                    if field == "price":
                        col = dict(col, abbreviate=False)
                if col.get("field") == "spark" and col.get("renderFn") == "sparkline":
                    has_spark = True
                    if "sparkline" not in col:
                        col = dict(col, sparkline={"type": "line"})
                if col.get("field") == "_fmt":
                    has_fmt = True
            updated.append(col)
        if has_spark:
            if not has_fmt:
                updated.append({"field": "_fmt", "headerName": "Row formatting", "hide": True})
            display = dict(table, columnsDefs=updated)
            if widget_id == "x_watchlist":
                display["rowFormatField"] = "_fmt"
            adapted[widget_id] = dict(widget, data=dict(data, table=display))
    return adapted
