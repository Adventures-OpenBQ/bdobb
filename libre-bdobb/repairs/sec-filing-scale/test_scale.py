"""Regression controls for the symbol-specific SEC company-concept selection."""
from copy import deepcopy
import unittest
from openbb_sec.utils.frames import _dedup_latest_filed

ORIGINAL = dict(symbol="OPK", unit="USD", start="2022-01-01", end="2022-12-31",
                span="annual", filed="2023-02-27", form="10-K",
                accn="0000944809-23-000013", val=-328405000)
PROXY = dict(ORIGINAL, filed="2026-04-30", form="DEF 14A",
             accn="0001193125-26-197120", val=-328405000000)

class ScaleTests(unittest.TestCase):
    def test_opko_selects_report_and_keeps_its_provenance(self):
        for rows in ([ORIGINAL, PROXY], [PROXY, ORIGINAL]):
            row, = _dedup_latest_filed(deepcopy(rows))
            self.assertEqual((row['val'],row['accn'],row['form']), (ORIGINAL['val'],ORIGINAL['accn'],'10-K'))

    def test_real_restatement_and_first_report(self):
        amended = dict(ORIGINAL, val=-325000000, form="10-K/A", filed="2023-08-01", accn="amended")
        self.assertEqual(_dedup_latest_filed([ORIGINAL, amended, PROXY])[0]['val'], amended['val'])
        self.assertEqual(_dedup_latest_filed([ORIGINAL, amended, PROXY], as_first_reported=True)[0]['val'], ORIGINAL['val'])

    def test_distinct_units_stay_separate(self):
        euro = dict(ORIGINAL, unit="EUR", val=-123)
        self.assertEqual(len(_dedup_latest_filed([ORIGINAL, euro])), 2)

    def test_sign_flip_with_thousand_scale(self):
        anomalous = dict(ORIGINAL, form="10-K", filed="2024-02-01", val=328405000000)
        self.assertEqual(_dedup_latest_filed([anomalous, ORIGINAL])[0]['val'], ORIGINAL['val'])

if __name__ == '__main__':
    unittest.main()
