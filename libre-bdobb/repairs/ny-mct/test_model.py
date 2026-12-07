"""Regression controls for the publisher's MCT CSV dates and series positions."""
from datetime import date
import ast
import importlib.util
import os
from pathlib import Path
import sysconfig
import unittest

MODEL=Path(os.environ.get('MCT_MODEL_PATH',str(Path(sysconfig.get_path('purelib'))/'openbb_federal_reserve/models/regional/new_york_mct.py')))
spec=importlib.util.spec_from_file_location('tested_mct',MODEL)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
HEADER='Section/Chart Name,,MCT Common to all,,,,Trend Inflation,,Sector Aggs,,,Sector Specific,,,,,\nTop-Level-Route,,MCT,MCT,MCT,MCT,trend-inflation,trend-inflation,decompositions,decompositions,decompositions,decompositions,decompositions,decompositions,decompositions,decompositions,decompositions\nRadio Button Routes,,,,,,,,,,,,,,,,\ncolumn name,Date,MCT,MCT,MCT,MCT,Headline PCE inflation (YoY),Core PCE inflation (YoY),Goods,Services ex. housing,Housing,Goods: Common,Goods: Sector-specific,Services ex. housing: Common,Services ex. housing: Sector-specific,Housing: Common,Housing: Sector-specific\n'
# Literal published observations, not values derived from the production parser.
EARLY=',1960-01-01,1.2,1.51,1.81,-0.31,1.69,2.07,0.49,-0.38,-0.42,0.05,0.42,0.03,-0.43,0,-0.42\n'
LATEST=',2026-10-01,2.96,3.34,3.73,1.51,3.84,3.26,0.75,0.68,0.07,0.44,0.28,0.47,0.19,0.2,-0.13\n'
def parse(text,**query):
 q=m.FederalReserveNewYorkCoreTrendInflationQueryParams(**query)
 return m.FederalReserveNewYorkCoreTrendInflationFetcher.transform_data(q,[{'_raw':text}])

class ModelTests(unittest.TestCase):
 def test_published_iso_months_are_not_silently_dropped(self):
  result=parse(HEADER+LATEST+EARLY)
  self.assertEqual([r.date for r in result],[date(1960,1,1),date(2026,10,1)])
 def test_legacy_us_dates_remain_supported(self):
  result=parse(HEADER+EARLY.replace('1960-01-01','01/01/1960'))
  self.assertEqual([r.date for r in result],[date(1960,1,1)])
 def test_center_and_band_match_publisher_chart_parser(self):
  row=parse(HEADER+LATEST.replace('2026-10-01','10/01/2026'))[0]
  self.assertEqual(row.mct,3.34)
  self.assertEqual(row.mct_lower,2.96)
  self.assertEqual(row.mct_upper,3.73)
 def test_normalized_trend_is_not_mislabeled_as_lower_band(self):
  row=parse(HEADER+EARLY.replace('1960-01-01','01/01/1960'))[0]
  self.assertEqual(row.model_dump().get('mct_normalized'),-0.31)
  self.assertIsNone(row.mct_upper_2)
 def test_inclusive_month_filter(self):
  result=parse(HEADER+EARLY+LATEST,start_date='2026-10-01',end_date='2026-10-01')
  self.assertEqual(len(result),1)
  self.assertEqual(result[0].date,date(2026,10,1))
 def test_other_published_values_preserved(self):
  row=parse(HEADER+LATEST.replace('2026-10-01','10/01/2026'))[0]
  self.assertEqual((row.headline_pce,row.core_pce,row.goods,row.services_ex_housing,row.housing),(3.84,3.26,0.75,0.68,0.07))
 def test_unknown_date_layout_is_explicit_error(self):
  from openbb_core.provider.utils.errors import EmptyDataError
  with self.assertRaises(EmptyDataError):parse(HEADER+EARLY.replace('1960-01-01','1960/01/01'))
 def test_legitimate_out_of_range_remains_empty(self):
  self.assertEqual(parse(HEADER+EARLY.replace('1960-01-01','01/01/1960'),start_date='2027-01-01'),[])
 def test_catalog_names_the_normalized_series_instead_of_outer_band(self):
  router=Path(os.environ.get('MCT_ROUTER_PATH',str(Path(sysconfig.get_path('purelib'))/'openbb_federal_reserve/regional/new_york.py')))
  node=next(n for n in ast.parse(router.read_text()).body if isinstance(n,ast.AsyncFunctionDef) and n.name=='core_trend_inflation')
  config=ast.literal_eval(next(k.value for d in node.decorator_list if isinstance(d,ast.Call) for k in d.keywords if k.arg=='widget_config'))
  columns={c['field']:c for c in config['data']['table']['columnsDefs']}
  self.assertNotIn('mct_upper_2',columns)
  self.assertEqual(columns.get('mct_normalized',{}).get('headerName'),'MCT (Normalized)')

if __name__=='__main__':unittest.main()
