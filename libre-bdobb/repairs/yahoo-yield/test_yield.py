import asyncio
import unittest
from unittest.mock import patch

from openbb_yfinance.models.equity_profile import YFinanceEquityProfileFetcher as Profile
from openbb_yfinance.models.key_metrics import YFinanceKeyMetricsFetcher as Metrics


def fetch(model, **values):
    query = model.transform_query({"symbol": "AAPL"})
    info = {"symbol": "AAPL", "52WeekChange": 0.12, **values}
    with patch("yfinance.Ticker") as ticker:
        ticker.return_value.get_info.return_value = info
        raw = asyncio.run(model.aextract_data(query, None))
    return model.transform_data(query, raw)[0]


class YieldUnitsTest(unittest.TestCase):
    def test_trailing_yahoo_percent_points(self):
        for model in (Metrics, Profile):
            for points in (0.32, 2.5, 0):
                with self.subTest(model=model, points=points):
                    self.assertAlmostEqual(fetch(model, dividendYield=points).dividend_yield, points / 100)

    def test_other_fields_keep_their_units(self):
        row = fetch(Metrics, fiveYearAvgDividendYield=0.46, grossMargins=0.48)
        self.assertAlmostEqual(row.dividend_yield_5y_avg, 0.0046)
        self.assertAlmostEqual(row.gross_margin, 0.48)
        self.assertIsNone(row.dividend_yield)
        self.assertEqual(fetch(Profile, **{"yield": 0.012}).dividend_yield, 0.012)
