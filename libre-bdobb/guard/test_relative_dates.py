# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Preserve Libre's request-time New York/weekday-only relative date contract."""
from datetime import datetime, timezone
import unittest
import catalog

class RelativeDateTest(unittest.TestCase):
    def resolve(self, query, instant):
        return catalog.resolve_relative_dates('/api/v1/test?'+query, datetime.fromisoformat(instant))

    def test_day_defaults_resolve_on_each_request(self):
        self.assertEqual(self.resolve('start_date=%40days%3A-14&end_date=@days:30','2026-12-05T17:00:00+00:00'),
                         '/api/v1/test?start_date=2026-11-21&end_date=2027-01-04')
        self.assertEqual(self.resolve('date=@days:0','2026-12-06T17:00:00+00:00'),'/api/v1/test?date=2026-12-06')

    def test_new_york_midnight_and_dst_do_not_use_the_utc_day(self):
        for instant,expected in [('2026-10-01T03:59:59+00:00','2026-09-30'),('2026-10-01T04:00:00+00:00','2026-10-01'),
                                 ('2026-11-01T05:30:00+00:00','2026-11-01'),('2026-11-01T06:30:00+00:00','2026-11-01')]:
            self.assertEqual(self.resolve('date=@days:0',instant),'/api/v1/test?date='+expected)

    def test_business_days_skip_weekends_but_include_thanksgiving(self):
        for instant,n,expected in [('2026-11-27T17:00:00+00:00',-1,'2026-11-26'),('2026-12-07T17:00:00+00:00',-1,'2026-12-04'),
                                   ('2026-12-06T17:00:00+00:00',-5,'2026-11-30'),('2026-12-05T17:00:00+00:00',5,'2026-12-11'),
                                   ('2026-12-05T17:00:00+00:00',0,'2026-12-05')]:
            self.assertEqual(self.resolve('date=@bday:'+str(n),instant),'/api/v1/test?date='+expected)

    def test_other_values_paths_and_query_bytes_are_unchanged(self):
        original='/api/v1/test?filter=A%20B&tag=a&tag=b&symbol=%40days%3A-1&date=2026-01-02&empty='
        self.assertEqual(catalog.resolve_relative_dates(original),original)
        self.assertEqual(catalog.resolve_relative_dates('/document?date=@days:-1'),'/document?date=@days:-1')
        self.assertEqual(self.resolve('filter=A%20B&date=@days:-1&tag=a&tag=b&empty=','2026-12-05T17:00:00+00:00'),
                         '/api/v1/test?filter=A%20B&date=2026-12-04&tag=a&tag=b&empty=')

    def test_huge_offset_is_refused_without_a_business_day_loop(self):
        with self.assertRaises(catalog.RelativeDateError):
            self.resolve('date=@bday:999999999999999999999','2026-12-05T17:00:00+00:00')

class FiscalMetadataTest(unittest.TestCase):
    def test_federal_year_and_sec_quarter_keep_distinct_calendars(self):
        widgets={k:{'params':[{'paramName':name,'type':old,'value':None}]} for k,name,old in [
          ('ustreasury_spending_explorer_us_treasury_obb','fiscal_year','number'),
          ('etf_nport_disclosure_sec_obb','quarter','text'),('sec_nport_fund_metrics_sec_obb','quarter','text')]}
        catalog.data_widgets(widgets,set())
        self.assertEqual(widgets['ustreasury_spending_explorer_us_treasury_obb']['params'][0],
                         {'paramName':'fiscal_year','type':'fiscal_year','value':None,'fiscalYearEnd':9,'show':True})
        for key in ['etf_nport_disclosure_sec_obb','sec_nport_fund_metrics_sec_obb']:
            self.assertEqual(widgets[key]['params'][0]['type'],'quarter')
            self.assertEqual(widgets[key]['params'][0]['fiscalYearEnd'],12)

class NportWireTest(unittest.TestCase):
    def test_combined_calendar_quarter_is_split_into_actual_provider_fields(self):
        for route in ['/api/v1/etf/nport_disclosure','/api/v1/sec/nport_fund_metrics']:
            self.assertEqual(catalog.adapt_date_request(route+'?symbol=SPY&quarter=2026-Q3&year=2025'),route+'?symbol=SPY&quarter=3&year=2026')
            self.assertEqual(catalog.adapt_date_request(route+'?symbol=SPY&quarter=2026-Q3'),route+'?symbol=SPY&quarter=3&year=2026')
            self.assertEqual(catalog.adapt_date_request(route+'?symbol=SPY&quarter=3&year=2025'),route+'?symbol=SPY&quarter=3&year=2025')
        other='/api/v1/other?quarter=2026-Q3'
        self.assertEqual(catalog.adapt_date_request(other),other)
