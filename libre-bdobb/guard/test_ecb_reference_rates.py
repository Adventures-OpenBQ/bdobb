import unittest

import ecb_reference_rates as rates


class EcbRateTest(unittest.TestCase):
    def test_rates_show_unrounded_values_without_changing_numeric_data(self):
        columns = [
            dict(field="date", cellDataType="dateString", sort="desc"),
            dict(field="usd", cellDataType="number", formatterFn=None),
            dict(field="gbp", cellDataType="number"),
            dict(field="note", cellDataType="text"),
            dict(field="other", cellDataType="number", formatterFn="int"),
        ]
        widget = dict(type="table", endpoint=rates.PROVIDER_ROUTE, data=dict(table=dict(columnsDefs=columns)))
        rates.bind_widget({"currency_reference_rates_ecb_obb": widget})
        self.assertEqual(widget["endpoint"], rates.WIDGET_ROUTE)
        self.assertEqual([c.get("formatterFn") for c in columns], [None, "none", "none", None, "int"])
        self.assertEqual(columns[0]["sort"], "desc")
        raw = {"results": {"USD": 1.0704, "GBP": 0.83885}}
        self.assertEqual(rates.widget_rows(raw)["results"], [{"usd": 1.0704, "gbp": 0.83885}])

    def test_unrelated_and_already_adapted_routes_are_untouched(self):
        for widget_id, path in (("other", rates.PROVIDER_ROUTE), ("currency_reference_rates_ecb_obb", "/custom")):
            col = dict(field="usd", cellDataType="number")
            widget = dict(type="table", endpoint=path, data=dict(table=dict(columnsDefs=[col])))
            rates.bind_widget({widget_id: widget})
            self.assertEqual(widget["endpoint"], path)
            self.assertNotIn("formatterFn", col)
