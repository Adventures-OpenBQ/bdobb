# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Tabular preview for the BDOBB Nasdaq Upcoming Events card."""
from datetime import date

PROVIDER_ROUTE = "/api/v1/nasdaq/markets/upcoming"
WIDGET_ROUTE = "/openbb/nasdaq-upcoming"


def bind_widget(document):
    widget = document.get("nasdaq_markets_upcoming_custom_obb")
    if isinstance(widget, dict) and widget.get("type") == "table" and widget.get("endpoint") == PROVIDER_ROUTE:
        widget["endpoint"] = WIDGET_ROUTE


def route(params):
    if not params:
        return PROVIDER_ROUTE
    dates = params.get("date", [])
    if set(params) != {"date"} or len(dates) != 1 or date.fromisoformat(dates[0]).isoformat() != dates[0]:
        raise ValueError("Expected one calendar date")
    return PROVIDER_ROUTE + "?date=" + dates[0]


def widget_rows(document):
    if not isinstance(document, list):
        raise ValueError("Expected event groups")
    rows = []
    for group in document:
        if (not isinstance(group, dict) or not isinstance(group.get("event"), str)
                or type(group.get("count")) is not int or not isinstance(group.get("preview"), list)):
            raise ValueError("Unknown event group")
        event = group["event"]
        examples = group["preview"]
        if not examples:
            rows.append(dict(event=event, count=group["count"], preview=None, detail=None))
        for index, example in enumerate(examples):
            if not isinstance(example, dict):
                raise ValueError("Unknown preview")
            name = example.get("companyName") or example.get("eventName")
            detail = next((example[k] for k in ("executionDate", "date", "exDivDate", "time", "price")
                           if example.get(k) is not None), None)
            if not isinstance(name, str) or isinstance(detail, (dict, list)):
                raise ValueError("Unknown preview fields")
            # A preview samples the group. Repeating its total would inflate sums.
            rows.append(dict(event=event, count=group["count"] if index == 0 else None,
                             preview=name, detail=None if detail is None else str(detail)))
    return rows
