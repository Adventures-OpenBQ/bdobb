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

    def test_filter_before_limit_with_original_date_window(self):
        params = dict(start_date="2026-12-02", end_date="2027-01-15", limit=1)
        with patch("yfinance.Calendars._get_data", return_value=DataFrame({"Symbol": ["0003.KQ"]})) as get:
            Fetcher.extract_data(Fetcher.transform_query(params), None)
            dates = get.call_args.kwargs["query"].to_dict()
            self.assertEqual(dates["operator"], "OR")
            query = Fetcher.transform_query(dict(params, symbol=" 0003.kq "))
            Fetcher.extract_data(query, None)
            args = get.call_args.kwargs
            self.assertEqual(args["limit"], 1)
            self.assertEqual(args["query"].to_dict(), {
                "operator": "AND", "operands": [dates, {"operator": "EQ", "operands": ["ticker", "0003.KQ"]}]
            })

    def test_never_returns_unrelated_symbols(self):
        from openbb_core.provider.utils.errors import EmptyDataError
        frame = DataFrame({"Company": ["Test"] * 5, "Symbol": ["ABC", None, "ABC.A", "ABC.A", "ABCXA"]}).set_index("Symbol")
        with patch("yfinance.Calendars._get_data", return_value=frame):
            query = Fetcher.transform_query(dict(symbol="abc.a"))
            rows = Fetcher.extract_data(query, None)
            self.assertEqual([row["Symbol"] for row in rows], ["ABC.A", "ABC.A"])
            with self.assertRaises(EmptyDataError):
                Fetcher.extract_data(Fetcher.transform_query(dict(symbol="ABSENT")), None)

    def test_unnamed_index_is_not_a_ticker(self):
        rows, _ = self.fetch(DataFrame({"Company": ["New"]}))
        self.assertIsNone(rows[0].symbol)

    def test_honor_card_limit_and_provider_ceiling(self):
        for requested, expected in [(100, 100), (7, 7), (250, 100), (None, 100)]:
            _, get = self.fetch(DataFrame({"Symbol": ["AAA"]}), limit=requested)
            get.assert_called_once_with(limit=expected)


if __name__ == "__main__":
    unittest.main()
