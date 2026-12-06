"""Disabled public settlement data must not masquerade as an invalid query or no events."""
import asyncio
import importlib.util
import os
from pathlib import Path
import sysconfig
import unittest
from unittest.mock import AsyncMock,patch
from openbb_core.app.model.abstract.error import OpenBBError

SITE=Path(sysconfig.get_path('purelib'))
path=Path(os.environ.get('DERIBIT_CLIENT_PATH',str(SITE/'openbb_deribit/utils/client.py')))
spec=importlib.util.spec_from_file_location('tested_deribit_client',path)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
model_path=Path(os.environ.get('DERIBIT_MODEL_PATH',str(SITE/'openbb_deribit/models/settlements.py')))
model_spec=importlib.util.spec_from_file_location('tested_deribit_model',model_path)
model=importlib.util.module_from_spec(model_spec);model_spec.loader.exec_module(model)

class ClientTests(unittest.IsolatedAsyncioTestCase):
 async def query(self,status,payload,method='get_last_settlements_by_currency'):
  response=type('Response',(),{'status':status,'json':AsyncMock(return_value=payload)})()
  session=type('Session',(),{'get':AsyncMock(return_value=response)})()
  with patch('openbb_deribit.utils.session.get_session',AsyncMock(return_value=session)):
   return await m.request(method,{'currency':'BTC'},use_cache=False)
 async def test_publisher_disabled_reason_survives_http_400(self):
  for method in ['get_last_settlements_by_currency','get_last_settlements_by_instrument']:
   with self.subTest(method=method):
    with self.assertRaisesRegex(OpenBBError,'temporarily disabled public settlement history.*13025'):
     await self.query(400,{'error':{'code':13025,'message':'method_switched_off_by_admin'}},method)
 async def test_json_rpc_200_disabled_reason_is_equally_clear(self):
  with self.assertRaisesRegex(OpenBBError,'temporarily disabled public settlement history.*13025'):
   await self.query(200,{'error':{'code':13025,'message':'method_switched_off_by_admin'}})
 async def test_invalid_query_is_not_labeled_disabled(self):
  with self.assertRaisesRegex(OpenBBError,'HTTP 400'):
   await self.query(400,{'error':{'code':-32602,'message':'invalid_params'}})
 async def test_other_method_disabled_response_is_not_mislabeled_settlement(self):
  with self.assertRaisesRegex(OpenBBError,'HTTP 400'):
   await self.query(400,{'error':{'code':13025,'message':'method_switched_off_by_admin'}},'get_order_book')
 async def test_rate_limit_advice_remains(self):
  with self.assertRaisesRegex(OpenBBError,'request rate was exceeded'):
   await self.query(429,{'error':{'code':10028,'message':'too_many_requests'}})
 async def test_successful_public_result_unchanged(self):
  self.assertEqual(await self.query(200,{'result':{'settlements':[{'index_price':100}]}}),{'settlements':[{'index_price':100}]})
 async def test_instrument_source_failure_is_not_reported_as_nothing_settled(self):
  q=model.DeribitSettlementsQueryParams(symbol='BTC-PERPETUAL')
  error=OpenBBError('Deribit temporarily disabled public settlement history (13025).')
  with patch('openbb_deribit.utils.helpers.get_perpetual_symbols',AsyncMock(return_value={})),patch('openbb_deribit.utils.client.gather',AsyncMock(return_value=[error])):
   with self.assertRaisesRegex(OpenBBError,'temporarily disabled'):
    await model.DeribitSettlementsFetcher.aextract_data(q,None)
 async def test_mixed_failure_does_not_silently_return_incomplete_history(self):
  q=model.DeribitSettlementsQueryParams(symbol='BTC-PERPETUAL,ETH-PERPETUAL')
  with patch('openbb_deribit.utils.helpers.get_perpetual_symbols',AsyncMock(return_value={})),patch('openbb_deribit.utils.client.gather',AsyncMock(return_value=[{'settlements':[{'mark_price':100}]},OpenBBError('instrument unavailable')])):
   with self.assertRaisesRegex(OpenBBError,'instrument unavailable'):
    await model.DeribitSettlementsFetcher.aextract_data(q,None)

if __name__=='__main__':unittest.main()
