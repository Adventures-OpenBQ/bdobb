"""Regression controls for the exact helper installed into the provider model."""
import ast
import copy
from pathlib import Path
import unittest

source = Path(__file__).resolve().parent / 'files/treasury_auctions.py'
tree = ast.parse(source.read_text())
helper = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == '_normalize_auction_record')
namespace = {'is_null_token': lambda value: isinstance(value, str) and value.strip().casefold() in {'', '-', '--', '---', '----', 'n/a', 'na', 'null', 'none', 'nan'}}
exec(compile(ast.Module(body=[helper], type_ignores=[]), str(source), 'exec'), namespace)
normalize = namespace['_normalize_auction_record']

class AuctionDates(unittest.TestCase):
    def test_actual_missing_date_shape_uses_competitive_not_issue(self):
        row = {'cusip': '912797TM9', 'issue_date': '2026-12-10', 'competitiveAuctionCloseDate': '2026-12-08T23:00:00-05:00', 'noncompetitiveAuctionCloseDate': '2026-12-07'}
        before = copy.deepcopy(row)
        actual = normalize(row)
        self.assertEqual(actual['auctionDate'], '2026-12-08')
        self.assertEqual(actual['issue_date'], '2026-12-10')
        self.assertEqual(row, before)

    def test_matching_aliases_and_blank_fallback(self):
        self.assertEqual(normalize({'auctionDate': '2026-12-08', 'auction_date': '2026-12-08', 'competitiveAuctionCloseDate': '2026-12-08'})['auctionDate'], '2026-12-08')
        for value in (None, '', ' '):
            with self.subTest(value=value):
                self.assertEqual(normalize({'auctionDate': value, 'competitiveAuctionCloseDate': '2026-12-08'})['auctionDate'], '2026-12-08')

    def test_conflicts_refused_in_both_key_orders(self):
        for row in ({'auctionDate': '2026-12-08', 'auction_date': '2026-12-09'}, {'auction_date': '2026-12-09', 'auctionDate': '2026-12-08'}, {'auctionDate': '2026-12-08', 'competitiveAuctionCloseDate': '2026-12-09'}):
            with self.subTest(row=row), self.assertRaises(ValueError): normalize(row)

    def test_malformed_dates_refused(self):
        for value in ('invalid', '2026-02-30', '20261208', 20261208, '2026-12-08junk'):
            for key in ('auctionDate', 'auction_date', 'competitiveAuctionCloseDate'):
                with self.subTest(value=value, key=key), self.assertRaises(ValueError): normalize({key: value})

    def test_no_date_is_invented(self):
        row = {'issue_date': '2026-12-10', 'noncompetitiveAuctionCloseDate': '2026-12-07'}
        self.assertEqual(normalize(row), row)

if __name__ == '__main__': unittest.main()
