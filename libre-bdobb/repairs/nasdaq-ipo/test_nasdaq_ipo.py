"""Offline checks against the installed Nasdaq calendar provider."""
import unittest

from openbb_nasdaq.models.calendar_ipo import NasdaqCalendarIpoFetcher as Fetcher


class NasdaqIpoTest(unittest.TestCase):
    def symbols(self, rows, **options):
        params = dict(start_date="2026-11-12", end_date="2026-11-13")
        params.update(options)
        query = Fetcher.transform_query(params)
        return [row.symbol for row in Fetcher.transform_data(query, rows)]

    def test_status_specific_inclusive_dates(self):
        for status, key in (("priced", "pricedDate"), ("upcoming", "expectedPriceDate"),
                            ("filed", "filedDate"), ("withdrawn", "withdrawDate")):
            with self.subTest(status=status):
                rows = [dict({"pricedDate": "11/12/2026", key: day, "proposedTickerSymbol": name})
                        for day, name in [("11/14/2026", "Late"), ("11/13/2026", "End"),
                                          (None, "Unknown"), ("11/11/2026", "Early"),
                                          ("11/12/2026", "Start")]]
                self.assertEqual(self.symbols(rows, status=status), ["Start", "End"])

    def test_symbol_exact_before_limit(self):
        rows = [dict(pricedDate="11/12/2026", proposedTickerSymbol=s)
                for s in [None, "ABCA", "ABCXA", "ABC.A", "ABC.A"]]
        self.assertEqual(self.symbols(rows, symbol=" abc.a ", limit=1), ["ABC.A"])
        self.assertEqual(self.symbols(rows, symbol="ABC.A"), ["ABC.A", "ABC.A"])
        self.assertEqual(self.symbols(rows, symbol="ABSENT"), [])

    def test_stable_limit_after_range_and_sort(self):
        rows = [dict(pricedDate=day, proposedTickerSymbol=name)
                for day, name in [("11/02/2026", "NARA"), ("11/13/2026", "WWB"),
                                  ("11/13/2026", "MDRN"), ("11/12/2026", "First")]]
        self.assertEqual(self.symbols(rows, limit=2), ["First", "WWB"])
        self.assertEqual(self.symbols(rows, limit=None), ["First", "WWB", "MDRN"])
        self.assertEqual(self.symbols(rows, start_date="2026-11-13"), ["WWB", "MDRN"])

    def test_invalid_limit_and_reversed_dates(self):
        with self.assertRaises(ValueError):
            Fetcher.transform_query(dict(limit=-1))
        with self.assertRaises(ValueError):
            Fetcher.transform_query(dict(start_date="2026-12-01", end_date="2026-11-30"))
