"""Offline regression against the installed Yahoo calendar provider."""
import unittest
from unittest.mock import patch

from pandas import DataFrame
from openbb_yfinance.models.calendar_ipo import YFinanceCalendarIpoFetcher as Fetcher


class IpoCalendarTest(unittest.TestCase):
    def fetch(self, frame, **params):
        query = Fetcher.transform_query(params)
        with patch("yfinance.Calendars") as calendars:
            get = calendars.return_value.get_ipo_info_calendar
            get.return_value = frame
            data = Fetcher.extract_data(query, None)
        return Fetcher.transform_data(query, data), get

    def test_symbols_and_order(self):
        frame = DataFrame({"Symbol": ["AAA", "BBB", "0003.KQ"],
                           "Company": ["Same", "Same", "Other"],
                           "Date": ["2026-12-16"] * 3})
        for src in (frame, frame.set_index("Symbol")):
            rows, _ = self.fetch(src)
            self.assertEqual([r.symbol for r in rows], ["AAA", "BBB", "0003.KQ"])

    def test_unnamed_index_is_not_a_ticker(self):
        rows, _ = self.fetch(DataFrame({"Company": ["New"]}))
        self.assertIsNone(rows[0].symbol)

    def test_honor_card_limit_and_provider_ceiling(self):
        for requested, expected in [(100, 100), (7, 7), (250, 100), (None, 100)]:
            _, get = self.fetch(DataFrame({"Symbol": ["AAA"]}), limit=requested)
            get.assert_called_once_with(limit=expected)


if __name__ == "__main__":
    unittest.main()
