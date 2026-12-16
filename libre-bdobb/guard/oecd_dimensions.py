# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Render the OECD dimension codes and labels in native disclosure tables."""
import re
from html import escape

from markdown_it import MarkdownIt

PROVIDER_ROUTE = "/api/v1/oecd/get_dataflow_parameters"
WIDGET_ROUTE = "/openbb/oecd-dataflow-parameters"


TABLE_ROUTE = "/api/v1/oecd/get_table_detail"
TABLE_PAGE = "/openbb/oecd-table-detail"


def bind_widget(widgets):
    for widget_id, route, page in (
        ("oecd_get_dataflow_parameters_custom_obb", PROVIDER_ROUTE, WIDGET_ROUTE),
        ("oecd_get_table_detail_custom_obb", TABLE_ROUTE, TABLE_PAGE),
    ):
        widget = widgets.get(widget_id, {})
        if widget.get("endpoint") == route and widget.get("type") == "markdown":
            widget.update(type="iframe", endpoint=page)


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
    return document("".join(sections) or "<p>No dimensions available for this dataflow.</p>")


def document(body):
    return ("<!doctype html><meta charset=utf-8><meta name=color-scheme content='light dark'>"
            "<style>html,body{background:#fff;color:#111}"
            "@media(prefers-color-scheme:dark){html,body{background:#171b21;color:#eee}}"
            "body{font:14px system-ui;margin:4px 8px}summary{cursor:pointer;padding:4px 0}"
            "table{border-collapse:collapse}td,th{padding:3px 8px;text-align:left}</style>"
            + body)

# The provider emits Markdown inside disclosure tags. All other raw HTML is
# escaped, including markup within a summary or an OECD label.
_DISCLOSURE = re.compile(r"^<details>\n<summary>([^\n]*)</summary>\n(.*?)^</details>[ \t]*$", re.M | re.S)
_MARKDOWN = MarkdownIt("commonmark", {"html": False}).enable("table").disable(["image", "link", "autolink"])


def render_table_detail(markdown):
    if not isinstance(markdown, str):
        raise ValueError("Missing OECD table description")
    parts = []
    offset = 0
    for group in _DISCLOSURE.finditer(markdown):
        parts.append(_MARKDOWN.render(markdown[offset:group.start()]))
        parts.append("<details><summary>" + _MARKDOWN.renderInline(group[1]) + "</summary>")
        parts.append(_MARKDOWN.render(group[2]) + "</details>")
        offset = group.end()
    parts.append(_MARKDOWN.render(markdown[offset:]))
    return document("".join(parts))
