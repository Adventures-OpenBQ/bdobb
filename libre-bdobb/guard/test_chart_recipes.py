# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
import copy
import unittest
import catalog


class ChartRecipeTest(unittest.TestCase):
    def card(self, chart=None, columns=None, view="chart"):
        item={"uid":"curve", "widgetId":"quotes", "name":"Curve", "x":0,"y":0,"w":12,"h":10,"view":view}
        if chart is not None:item["chart"]=chart
        bundle={"dashboards":[{"id":"d:curves","source":"app","name":"Curves","tabs":[{"id":"curve","name":"Curve","items":[item]}]}], "columns":columns or {}}
        before=copy.deepcopy(bundle)
        result=catalog.Layouts(bundle).apps[0]["tabs"]["curve"]["layout"][0]
        self.assertEqual(bundle,before)
        return result["state"].get("chartView",{})

    def test_selected_fields_marks_and_split_survive(self):
        recipe=self.card({"x":"expiration","ys":["price"],"type":"line","split":"country"})["bdobbRecipe"]
        self.assertEqual(recipe,{"schemaVersion":1,"kind":"libre-quick-chart","x":"expiration","ys":["price"],"type":"line","split":"country"})

    def test_selected_source_formats_and_labels_override_provider_defaults(self):
        columns={"quotes":{"h":{"ratio":"Ownership","other":"Ignored"},"f":{"ratio":{"formatterFn":"percent"},"other":{"formatterFn":"currency"}}}}
        recipe=self.card({"x":"date","ys":["ratio"],"type":"bar"},columns)["bdobbRecipe"]
        self.assertEqual(recipe["formats"],[{"field":"ratio","headerName":"Ownership","formatterFn":"percent"}])
        self.assertEqual(recipe["type"],"bar")

    def test_explicit_source_null_formatter_is_preserved(self):
        recipe=self.card({"x":"date","ys":["ratio"]},{"quotes":{"f":{"ratio":{"formatterFn":None,"suffix":None}}}})["bdobbRecipe"]
        self.assertEqual(recipe["formats"],[{"field":"ratio","formatterFn":None,"suffix":None}])

    def test_missing_recipe_remains_unmarked_legacy_chart(self):
        self.assertEqual(self.card(),{"enabled":True,"chartType":"line"})
        self.assertEqual(self.card({"x":"date","ys":["ratio"]},view="table"),{})

    def test_malformed_recipes_refuse_instead_of_guessing(self):
        for chart in [{"x":"date","ys":[]},{"x":"date","ys":["ratio","ratio"]},{"ys":["ratio"]},{"x":"date","ys":["ratio"],"type":"pie"},{"x":"date","ys":["ratio"],"type":[]},{"x":"date","ys":["ratio"],"split":{}},{"x":"date","ys":["ratio"],"unknown":True}]:
            with self.subTest(chart=chart),self.assertRaises(ValueError):self.card(chart)

    def test_unknown_format_never_silently_changes_units(self):
        with self.assertRaises(ValueError):self.card({"x":"date","ys":["ratio"]},{"quotes":{"f":{"ratio":{"formatterFn":"unknown"}}}})
