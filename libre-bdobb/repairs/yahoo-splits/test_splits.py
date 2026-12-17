"""Offline tests against the installed OpenBB provider."""
import unittest
from unittest.mock import call, patch

from pandas import DataFrame
from openbb_yfinance.models.calendar_splits import YFinanceCalendarSplitsFetcher as Fetcher


class CalendarTest(unittest.TestCase):
    def fetch(self, frame):
        query = Fetcher.transform_query({})
        with patch("yfinance.Calendars") as calendars:
            calendars.return_value.get_splits_calendar.return_value = frame
            rows = Fetcher.extract_data(query, None)
        return Fetcher.transform_data(query, rows)

    def pages(self, pages):
        query = Fetcher.transform_query(dict(start_date="2026-11-16", end_date="2027-01-15"))
        with patch("yfinance.Calendars") as calendars:
            get = calendars.return_value.get_splits_calendar
            get.side_effect = pages
            rows = Fetcher.extract_data(query, None)
            calendars.assert_called_once_with(start=query.start_date, end=query.end_date)
            return rows, get.call_args_list

    def test_collect_pages_before_transform(self):
        frame = DataFrame({"Symbol": [str(i) for i in range(201)], "Company": "Same"})
        rows, calls = self.pages([frame[:100].set_index("Symbol"), frame[100:200], frame[200:]])
        self.assertEqual(rows, frame.to_dict("records"))
        self.assertEqual(calls, [call(limit=100, offset=i) for i in (0, 100, 200)])

    def test_exact_page_and_empty_first_page(self):
        from openbb_core.provider.utils.errors import EmptyDataError
        frame = DataFrame({"Symbol": [str(i) for i in range(100)]})
        rows, calls = self.pages([frame, DataFrame()])
        self.assertEqual(len(rows), 100)
        self.assertEqual(len(calls), 2)
        with self.assertRaises(EmptyDataError):
            self.pages([DataFrame()])

    def test_no_partial_success(self):
        frame = DataFrame({"Symbol": [str(i) for i in range(100)]})
        for failure in (frame, None, ValueError("upstream")):
            with self.assertRaises(ValueError):
                self.pages([frame, failure])
        with self.assertRaisesRegex(ValueError, "date range"):
            self.pages([frame.assign(page=i) for i in range(21)])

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
