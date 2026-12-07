# Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import calendar
import datetime as dt
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import fiscal_reports as fiscal


class ModelError(Exception):
    def __init__(self, message, kind):
        super().__init__(message)
        self.kind = kind


class IssuerPeriods(unittest.TestCase):
    def setUp(self):
        # September year end. Filing ID is a month later than its fiscal period.
        self.dates = {"2025-07-30": "2025-06", "2025-10-30": "2025-09",
                      "2026-01-30": "2025-12", "2026-04-30": "2026-03",
                      "2026-07-30": "2026-06"}
        quarters = [(2025, 3), (2025, 4), (2026, 1), (2026, 2), (2026, 3)]
        rows = [dict(period_ending=month + "-" + str(calendar.monthrange(*map(int, month.split("-")))[1]),
                     fiscal_period=f"Q{q}", fiscal_year=year)
                for month, (year,q) in zip(self.dates.values(),quarters)]
        def shift(date, months):
            y,m = divmod(date.year*12+date.month-1-months,12)
            return dt.date(y,m+1,1)
        self.c = SimpleNamespace(CompositeError=ModelError, _syms=lambda s,n:[s], _today=lambda:dt.date(2026,8,4),
            cached=lambda key,ttl,f:f(), api=lambda *a,**k:rows, V5="local",
            _iso_date=lambda d:d, minus_months=shift, _report_info=lambda sym,d:dict(period=self.dates[d]),
            _earnings_release=lambda sym,d:{"date":d})
        self.options=[{"value":d} for d in self.dates]
        mock=patch.dict(sys.modules, composite=self.c)
        mock.start()
        self.addCleanup(mock.stop)

    def test_fiscal_year_quarters_and_dated_filing(self):
        for token,expected in {"FY0":"2026-07-30", "FY-1":"2025-10-30","FQ-1":"2026-07-30",
                               "FQ-4":"2025-10-30","2026-04-30":"2026-04-30"}.items():
            with self.subTest(token=token):
                date,label=fiscal.select_report("ISSUER",token,self.options)
                self.assertEqual(date,expected)
                self.assertIn("Filed "+expected,label)
        with self.assertRaisesRegex(fiscal.ReportUnavailable,"Q4 FY2026"):
            fiscal.select_report("ISSUER","FQ0",self.options)
        with self.assertRaisesRegex(fiscal.ReportUnavailable,"2026-04-29"):
            fiscal.select_report("ISSUER","2026-04-29",self.options)

    def test_week_based_issuer_boundary_is_ambiguous_until_week_53_is_known(self):
        ends={"2026-06":(dt.date(2026,6,27),2026,3)}
        self.assertEqual(fiscal._current_quarter(self.c,ends,dt.date(2026,9,26)),(2026,4))
        self.assertIsNone(fiscal._current_quarter(self.c,ends,dt.date(2026,9,29)))

    def test_conflicting_month_labels_do_not_choose_by_row_order(self):
        self.c.api=lambda *a,**k:[dict(period_ending="2026-06-27",fiscal_year=2026,fiscal_period=q) for q in ("Q2","Q3")]
        with self.assertRaisesRegex(fiscal.ReportUnavailable,"Conflicting"):
            fiscal.select_report("ISSUER","FY0",self.options)
