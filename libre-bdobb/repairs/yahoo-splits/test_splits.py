"""Offline tests against the installed OpenBB provider."""
import unittest
from unittest.mock import patch

from pandas import DataFrame
from openbb_yfinance.models.calendar_splits import YFinanceCalendarSplitsFetcher as Fetcher


class CalendarTest(unittest.TestCase):
    def fetch(self, frame):
        query = Fetcher.transform_query({})
        with patch("yfinance.Calendars") as calendars:
            calendars.return_value.get_splits_calendar.return_value = frame
            rows = Fetcher.extract_data(query, None)
        return Fetcher.transform_data(query, rows)

    def test_keep_index_and_listing_order(self):
        frame = DataFrame({"Symbol": ["0001.KQ", "AAA.BO", "AAA.NS"],
                           "Company": ["A", "Same", "Same"],
                           "Payable On": ["2026-12-16"] * 3,
                           "Share Worth": [1, 21, 5], "Old Share Worth": [20, 20, 1]})
        for source in (frame, frame.set_index("Symbol")):
            rows = self.fetch(source)
            self.assertEqual([(r.symbol, r.numerator, r.denominator) for r in rows],
                             [("0001.KQ", 1, 20), ("AAA.BO", 21, 20), ("AAA.NS", 5, 1)])

    def test_unusable_ratios_keep_event_without_fabricating_terms(self):
        frame = DataFrame({"Payable On": ["2026-12-16"] * 5,
                           "Share Worth": [0, 2, -1, 1, float("inf")],
                           "Old Share Worth": [1, 0, 2, -2, 1]})
        rows = self.fetch(frame)
        self.assertEqual(len(rows), 5)
        for r in rows:
            self.assertIsNone(r.symbol)
            self.assertIsNone(r.numerator)
            self.assertIsNone(r.denominator)


if __name__ == "__main__":
    unittest.main()
