# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Render the OECD dimension codes and labels in native disclosure tables."""
from html import escape

PROVIDER_ROUTE = "/api/v1/oecd/get_dataflow_parameters"
WIDGET_ROUTE = "/openbb/oecd-dataflow-parameters"


def bind_widget(widgets):
    widget = widgets.get("oecd_get_dataflow_parameters_custom_obb", {})
    if widget.get("endpoint") == PROVIDER_ROUTE and widget.get("type") == "markdown":
        widget.update(type="iframe", endpoint=WIDGET_ROUTE)


def render(dimensions):
    if not isinstance(dimensions, dict):
        raise ValueError("Missing OECD dimensions")
    sections = []
    for name, values in dimensions.items():
        if not isinstance(values, list):
            raise ValueError("Invalid OECD dimension")
        rows = []
        for value in values:
            if not isinstance(value, dict) or not all(isinstance(value.get(k), str) for k in ("value", "label")):
                raise ValueError("Invalid OECD code or label")
            rows.append(f"<tr><td>{escape(value['value'])}</td><td>{escape(value['label'])}</td></tr>")
        count = len(rows)
        unit = "value" if count == 1 else "values"
        sections.append(f"<details><summary>{escape(name)} ({count} {unit})</summary>"
                        "<table><thead><tr><th>Code</th><th>Label</th></tr></thead>"
                        f"<tbody>{''.join(rows)}</tbody></table></details>")
    return ("<!doctype html><meta charset=utf-8><meta name=color-scheme content='light dark'>"
            "<style>html,body{background:#fff;color:#111}"
            "@media(prefers-color-scheme:dark){html,body{background:#171b21;color:#eee}}"
            "body{font:14px system-ui;margin:4px 8px}summary{cursor:pointer;padding:4px 0}"
            "table{border-collapse:collapse}td,th{padding:3px 8px;text-align:left}</style>"
            + ("".join(sections) or "<p>No dimensions available for this dataflow.</p>"))
