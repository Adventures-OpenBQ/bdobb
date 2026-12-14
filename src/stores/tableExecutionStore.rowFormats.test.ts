// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import fixture from '../test/fixtures/libre/fx-cross-rates.json';
import { normalizeWidgets } from '../lib/widgetsJson';
import { formatCell } from '../lib/format';
import { createTableExecutionStore } from './tableExecutionStore';
import { useWidgetRegistryStore } from './widgetRegistryStore';
import { card } from '../test/fixtures';

it('parses an explicit row-format metadata field', () => {
 const raw=structuredClone(fixture.widget);Object.assign(raw.data.table,{rowFormatField:'_fmt'});
 expect(normalizeWidgets({x_fx_matrix:raw},'fx-backend').widgets[0].table).toMatchObject({rowFormatField:'_fmt'});
});

it('keeps actual JPY cross rates nonzero through explicit acquired per-row precision', async () => {
 const raw=structuredClone(fixture.widget);
 const table=Object.assign(raw.data.table,{rowFormatField:'_fmt'});
 table.columnsDefs.push({field:'_fmt',headerName:'Row formatting',cellDataType:'object'} as typeof table.columnsDefs[number]);
 const spec=normalizeWidgets({x_fx_matrix:raw},'fx-backend').widgets[0];
 Object.assign(spec.table!,{rowFormatField:'_fmt'});
 useWidgetRegistryStore.setState({widgets:[spec]});
 const source=card({id:'fx',widgetId:spec.id,backendId:spec.backendId,params:{}});
 const store=createTableExecutionStore({});
 try {
  const token=store.beginBackendRequest('fx-dashboard',source);
  store.setBackendRows(token,structuredClone(fixture.rows));
  const input=await store.backendSource('fx-dashboard',source).acquire(new AbortController().signal);
  expect(input.kind).toBe('dataset');if(input.kind!=='dataset')throw Error('Expected acquired dataset');
  const jpy=input.dataset.rows.find(r=>r.values.ccy==='JPY')!;
  expect(jpy.values.GBP).toBe(0.004795638230303497);
  expect(jpy.cellFormats?.GBP).toEqual({decimalPlaces:6});
  expect(formatCell(jpy.values.GBP,'GBP',2,undefined,jpy.cellFormats?.GBP)).toBe('0.004796');
  expect(formatCell(jpy.values.USD,'USD',2,undefined,jpy.cellFormats?.USD)).toBe('0.006196');
  expect(input.dataset.columns.map(c=>c.id)).not.toContain('_fmt');
  expect(fixture.rows.find(r=>r.ccy==='JPY')!._fmt.GBP).toEqual({decimalPlaces:6});
 } finally {store.disposeDashboard('fx-dashboard');}
});

it.each(['typescript','rust'] as const)('%s worker keeps FX row precision attached when rows sort and filter', async engine => {
 const {vi}=await import('vitest');const {ProviderBoundary}=await import('../test/tableProviderBoundary');vi.stubGlobal('Worker',ProviderBoundary);
 const raw=structuredClone(fixture.widget);Object.assign(raw.data.table,{rowFormatField:'_fmt'});
 const spec=normalizeWidgets({x_fx_matrix:raw},'fx-worker-backend').widgets[0];useWidgetRegistryStore.setState({widgets:[spec]});
 const source=card({id:'fx-worker',widgetId:spec.id,backendId:spec.backendId,params:{},table:{sorting:[{id:'ccy',desc:false}],columnFilters:[{id:'ccy',value:['JPY']}]}});
 const dashboard={id:'fx-worker-dashboard',name:'FX',tabs:[{id:'t',name:'Rates',cards:[source]}]};
 const store=createTableExecutionStore({engine,liveDashboard:()=>dashboard});
 try {
  store.syncDashboard(dashboard);const token=store.beginBackendRequest(dashboard.id,source);store.setBackendRows(token,structuredClone(fixture.rows));
  store.ensureTable(dashboard.id,source.id);await store.settled(dashboard.id);const view=store.readView(dashboard.id,source.id);
  expect(view.status).toBe('ready');expect(view.ready!.columns.some(c=>c.id==='_fmt')).toBe(false);
  const block=await store.readExecutor(dashboard.id,source.id)!.rows(view.active!,{groupPath:[],offset:0,limit:10},new AbortController().signal);
  expect(block.rows).toHaveLength(1);expect(block.rows[0].values.ccy).toBe('JPY');
  expect(block.rows[0].cellFormats?.GBP).toEqual({decimalPlaces:6});
  expect(formatCell(block.rows[0].values.GBP,'GBP',2,undefined,block.rows[0].cellFormats?.GBP)).toBe('0.004796');
  expect(block.rows[0].values).not.toHaveProperty('_fmt');
 } finally {store.disposeDashboard(dashboard.id);vi.unstubAllGlobals();}
});
