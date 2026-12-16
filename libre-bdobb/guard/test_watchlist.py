# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Offline checks for the Views quote-board metadata adapter."""
import copy
import unittest

from watchlist import adapt_views_widgets


class QuoteBoardTests(unittest.TestCase):
    def test_quote_boards_preserve_legacy_render_and_declare_standard_display(self):
        cols = [{"field": "spark", "renderFn": "sparkline"}, {"field": "_user"}]
        widget = {"type": "table", "description": "Attribution", "data": {"table": {"columnsDefs": cols}}}
        catalog = {name: widget for name in ("x_watchlist", "x_board", "unrelated")}
        original = copy.deepcopy(catalog)
        adapted = adapt_views_widgets(catalog)
        for name in ("x_watchlist", "x_board"):
            columns = adapted[name]["data"]["table"]["columnsDefs"]
            self.assertEqual(columns, [dict(cols[0], sparkline={"type": "line"}), cols[1],
                                       {"field": "_fmt", "headerName": "Row formatting", "hide": True}])
            self.assertEqual(adapted[name]["description"], "Attribution")
        self.assertEqual(adapted["unrelated"], widget)
        self.assertEqual(catalog, original)
        self.assertEqual(adapt_views_widgets(adapted), adapted)

    def test_company_amounts_preserve_units_precision_and_other_columns(self):
        for key, route, fields, unit, places in (
            ("x_comps", "/x/comps", ("mcap_usd", "ev_usd"), "USD bn", 1),
            ("x_roic_dupont", "/x/roic_dupont", ("nopat", "invested_capital"), "ccy mn", 0),
        ):
            with self.subTest(widget=key):
                amounts = [dict(field=f, unit=unit, decimalPlaces=places) for f in fields]
                ratio = dict(field="roe", formatterFn="percent", decimalPlaces=2)
                widget = dict(type="table", endpoint=route, data=dict(table=dict(columnsDefs=amounts + [ratio])))
                original = copy.deepcopy(widget)
                result = adapt_views_widgets({key: widget, "other": widget})
                columns = result[key]["data"]["table"]["columnsDefs"]
                self.assertEqual(columns[:3], [dict(c, abbreviate=False) for c in amounts] + [ratio])
                if key == "x_comps":
                    self.assertEqual([c["field"] for c in columns[3:] if c.get("hide")], ["_hl", "_pin", "_stat"])
                self.assertEqual(widget, original)
                self.assertEqual(result["other"], original)
                self.assertEqual(adapt_views_widgets(result), result)
                for changed in (dict(widget, endpoint="/other"), dict(widget, type="chart")):
                    self.assertEqual(adapt_views_widgets({key: changed})[key], changed)

    def test_cds_notional_in_millions_keeps_full_integer(self):
        cols = [{"field": "notional_mn", "formatterFn": "int", "unit": "ccy mn"},
                {"field": "trades", "formatterFn": "int"}, {"field": "currency"}]
        widget = {"endpoint": "/x/cds_indices", "type": "table", "data": {"table": {"columnsDefs": cols}}}
        original = copy.deepcopy(widget)
        result = adapt_views_widgets({"x_cds_indices": widget, "other": widget})
        self.assertEqual(result["x_cds_indices"]["data"]["table"]["columnsDefs"],
                         [dict(cols[0], abbreviate=False), *cols[1:]])
        self.assertEqual(result["other"], original)
        self.assertEqual(widget, original)
        self.assertEqual(adapt_views_widgets(result), result)
        for changed in (dict(widget, endpoint="/other"), dict(widget, type="chart")):
            self.assertEqual(adapt_views_widgets({"x_cds_indices": changed})["x_cds_indices"], changed)

    def test_global_yields_hides_only_internal_rate_kind(self):
        fields = [{"field": "note"}, {"field": "policy_as_of"}]
        widget = {"type": "table", "endpoint": "/x/global_yields", "data": {"table": {"columnsDefs": fields}}}
        original = {"x_global_yields": widget, "other": widget}
        result = adapt_views_widgets(original)
        self.assertEqual(result["x_global_yields"]["data"]["table"]["columnsDefs"],
                         fields + [{"field": "_m3_kind", "hide": True}])
        self.assertEqual(result["other"], widget)
        self.assertEqual(adapt_views_widgets(result), result)
        wrong_endpoint = {"x_global_yields": dict(widget, endpoint="/other")}
        self.assertEqual(adapt_views_widgets(wrong_endpoint), wrong_endpoint)

    def test_comparable_companies_hides_only_internal_presentation_fields(self):
        standard = [{"field": "name"}, {"field": "_user"}, {"field": "_pin", "headerName": "Pinned"}]
        widget = {"endpoint": "/x/comps", "type": "table", "data": {"table": {"columnsDefs": standard}}}
        source = {"x_comps": widget, "other": widget}
        result = adapt_views_widgets(source)
        columns = result["x_comps"]["data"]["table"]["columnsDefs"]
        self.assertEqual({c["field"] for c in columns if c.get("hide")}, {"_hl", "_pin", "_stat"})
        self.assertEqual(len(columns), 5)
        self.assertEqual(columns[2]["headerName"], "Pinned")
        self.assertEqual(result["other"], source["other"])
        self.assertEqual(adapt_views_widgets(result), result)

    def test_watchlist_fits_original_overview_and_keeps_row_precision(self):
        fields = ["name", "currency", "price", "chg_pct", "ytd"]
        cols = [{"field": field} for field in fields] + [{"field": "spark", "renderFn": "sparkline"}]
        widget = {"type": "table", "data": {"table": {"columnsDefs": cols}}}
        tables = adapt_views_widgets({"x_watchlist": widget, "x_board": widget})
        table = tables["x_watchlist"]["data"]["table"]
        by_field = {c["field"]: c for c in table["columnsDefs"]}
        self.assertLessEqual(sum(by_field[field]["width"] for field in fields), 338)
        self.assertGreaterEqual(by_field["currency"]["width"], 40)
        self.assertGreaterEqual(by_field["chg_pct"]["width"], 65)
        self.assertGreaterEqual(by_field["ytd"]["width"], 70)
        self.assertIs(by_field["price"]["abbreviate"], False)
        self.assertEqual(table["rowFormatField"], "_fmt")
        self.assertNotIn("width", tables["x_board"]["data"]["table"]["columnsDefs"][0])
        self.assertNotIn("width", cols[0])

    def test_keeps_explicit_metadata_and_unrecognized_shapes(self):
        fields = [{"field": "spark", "renderFn": "sparkline", "sparkline": {"type": "area"}},
                  {"field": "_fmt", "hide": False}]
        for widget in [None, {}, {"type": "table", "data": []}, {"type": "table", "data": {"table": []}},
                       {"type": "table", "data": {"table": {"columnsDefs": fields}}},
                       {"type": "table", "data": {"table": {"columnsDefs": [{"field": "spark"}]}}}]:
            catalog = {"x_board": widget}
            self.assertEqual(adapt_views_widgets(catalog), catalog)

class CurrencyFormattingTests(unittest.TestCase):
    def test_fx_explicitly_declares_row_metadata_without_changing_native_columns(self):
        columns = [{"field": "ccy", "headerName": "1 unit of"}, {"field": "USD", "cellDataType": "number"}]
        original = {"x_fx_matrix": {"type": "table", "endpoint": "/x/fx_matrix", "data": {"table": {"columnsDefs": columns}}},
                    "other": {"type": "table", "data": {"table": {"columnsDefs": columns}}}}
        before = copy.deepcopy(original)
        adapted = adapt_views_widgets(original)
        table = adapted["x_fx_matrix"]["data"]["table"]
        self.assertEqual(table["rowFormatField"], "_fmt")
        self.assertEqual(table["columnsDefs"][:-1], columns)
        self.assertEqual(table["columnsDefs"][-1], {"field": "_fmt", "headerName": "Row formatting", "hide": True, "cellDataType": "object"})
        self.assertEqual(adapted["other"], original["other"])
        self.assertEqual(original, before)
        self.assertEqual(adapt_views_widgets(adapted), adapted)
