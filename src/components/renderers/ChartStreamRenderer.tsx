// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef, useState } from 'react';
import {chartBounds} from '../../lib/chartBounds';
import {mergeLiveHistory} from '../../lib/liveHistory';
import {useClosedSession} from '../../hooks/useClosedSession';
import { useChartStream } from '../../hooks/useChartStream';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';
import type { SocketStatus } from '../../hooks/useReconnectingSocket';
import type { BackendConfig, WidgetDef } from '../../lib/types';
import { mountLiveChart } from "../../lib/mountLiveChart";
import type { CandleChartHandle } from '../../lib/candleChart';
import { useAddInConfig } from '../../hooks/useAddInConfig';
import type { ResolvedPluginWidget } from '../../lib/plugins/manifest';
import { intervalSeconds } from '../../lib/liveChart';
import { ErrorState } from './ErrorState';
import type { ChartItem } from '../../lib/chartStream';
import type { UdfBar } from '../../lib/udf';

// A candle the stream did not replace keeps its plotted bar (null: incomplete), so an update converts only what changed.
const plotted = new WeakMap<ChartItem, UdfBar | null>();

export function ChartStreamRenderer({widget,backend,params,refreshKey=0,onLive,onStatus,addIn,config}: {widget:WidgetDef;backend:BackendConfig;params:Record<string,string>;refreshKey?:number;onLive?:(at:number)=>void;onStatus?:(status:SocketStatus)=>void;
  /** The installed add-in that draws the chart (KLineChart); absent in browser mode, which draws with the bundled library. KLineChart draws one-pixel wicks. */
  addIn?:ResolvedPluginWidget;config?:Record<string,unknown>}) {
  // The settings the chart is built with; a later change is applied in place (useAddInConfig).
  const configRef=useRef(config);
  const theme = useResolvedTheme();
  const symbol = (params.symbol ?? '').split(',')[0].trim().toUpperCase();
  const interval = params.interval || '1m';
  const closed=useClosedSession(backend,symbol,interval,widget.closedSessionHistory===true && !params.start && !params.end,refreshKey);
  // An omitted start is a stable bounded lookback for this mounted view, never a changing subscription per render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const defaultStart = useMemo(() => (symbol==='BTC-USD'?(closed.date??new Date().toISOString().slice(0,10))+'T00:00:00.000Z':new Date(Date.now()-86400000).toISOString()), [symbol,interval,closed.date]);
  const bounds = chartBounds(params.start, params.end, defaultStart);
  const start = bounds.ok ? bounds.start : defaultStart;
  const view = {symbol,mode:'candles',interval,start,max_items:2000,...(bounds.ok && bounds.end ? {end:bounds.end}: {})};
  const streaming=closed.mode==='stream'||closed.mode==='error';
  const {state,status} = useChartStream(backend,widget,{...view,symbol:streaming && bounds.ok ? symbol : ''},refreshKey);
  const [element,setElement] = useState<HTMLDivElement|null>(null);
  const [chart,setChart] = useState<CandleChartHandle|null>(null);
  const mounted = useRef<CandleChartHandle | null>(null);
  const [error,setError] = useState<string|null>(null);
  // Keep nullable accepted candles in the canonical model, and draw only complete numeric bars.
  const acceptedBars = useMemo(() => {
    const out: UdfBar[] = [];
    for (const i of state.items) {
      if (i.key?.symbol!==symbol || i.key?.interval!==interval) continue;
      let bar = plotted.get(i);
      if (bar === undefined) plotted.set(i, bar = ['open','high','low','close','volume'].every(k => typeof i[k] === 'number' && Number.isFinite(i[k]))
        ? {time:Date.parse(i.key.bucket_start)/1000,open:i.open,high:i.high,low:i.low,close:i.close,volume:i.volume} : null);
      if (bar) out.push(bar);
    }
    return out;
  }, [state.items,symbol,interval]);
  const bars=useMemo(()=>closed.mode==='closed'?closed.bars:closed.mode==='checking'?[]:mergeLiveHistory(closed.bars,acceptedBars,closed.liveFrom??null,symbol==='BTC-USD'?Date.parse(start)/1000:-Infinity),[closed.mode,closed.bars,closed.liveFrom,acceptedBars,symbol,start]);
  const omitted = state.items.length - acceptedBars.length;
  const themeRef = useRef(theme);
  useEffect(() => { themeRef.current=theme; mounted.current?.applyTheme(theme); },[theme,chart]);
  useAddInConfig(chart,config,configRef);
  useEffect(() => {
    if (!element) return;
    let disposed=false;
    let handle:CandleChartHandle|undefined;
    const controller = new AbortController();
    void mountLiveChart(element,{theme:themeRef.current,colors:{},showVolume:true,barSeconds:intervalSeconds(interval)},symbol,controller.signal,()=>setError("chart library failed to load"),addIn,configRef.current).then(h=>{
      if (disposed) {h.dispose();return;} handle=h;mounted.current=h;setChart(h);
    }).catch(()=>{if(!disposed)setError('chart library failed to load');});
    return ()=>{disposed=true;mounted.current=null;controller.abort();handle?.dispose();setChart(null);};
  },[element,interval,symbol,addIn]);
  useEffect(()=>{
    if (!chart || chart !== mounted.current) return;
    // setData is the supported historical redraw: replacements may revise ANY retained bucket.
    chart.setBars(bars);
    if (streaming && state.cursor) onLive?.(Date.now());
  },[chart,bars,state.cursor,onLive,streaming]);
  useEffect(()=>{onStatus?.(streaming?status:'idle');},[status,onStatus,streaming]);
  useEffect(()=>()=>onStatus?.('idle'),[onStatus]);
  if (!bounds.ok) return <p role="alert">{bounds.message}</p>;
  if (!symbol) return <p className="empty-state">Choose a symbol to chart.</p>;
  if (error) return <ErrorState message={error} onRetry={()=>setError(null)} />;
  return <div className="candle-chart" data-status={status}>
    {closed.mode==='closed'||closed.mode==='checking'?null:!state.cursor && bars.length===0 ? <p className="live-chart-note">Loading…</p> : state.items.length===0 && bars.length===0 ? <p className="live-chart-note">No bars for {symbol} yet.</p> : bars.length===0 ? <p className="live-chart-note">No plottable bars for {symbol} yet.</p> : omitted > 0 ? <p className="live-chart-note">{omitted} {omitted===1 ? "candle has" : "candles have"} missing prices or volume and {omitted===1 ? "is" : "are"} not plotted.</p> : null}
    <div className="candle-chart-plot" ref={setElement} data-testid="live-chart-plot" />
    {closed.mode==='checking'?<p className="live-chart-note" role="status">Loading latest trading session…</p>:closed.mode==='closed'?<p className="live-chart-note" role="status">{symbol} · {closed.date} · {closed.stale?'Last confirmed closed session':'Market closed'} · EODHD historical session · {bars.length} candles{closed.partial?' · partial history':''}{closed.error?` · ${closed.error}`:''}</p>:closed.mode==='error'?<p className="live-chart-note" role="status">{closed.error}</p>:null}
    {closed.mode==='stream' && closed.bars.length>0?<p className="live-chart-note" role="status">{symbol} · {closed.date} UTC · {closed.source?.replace('eodhd','EODHD').replace('kdb ticks','recorded ticks').replace('coinbase','Coinbase backfill').split('+').join(' + ')} + live · {bars.length} candles{closed.partial?' · partial history':''}{closed.stale?' · history refresh unavailable':''}</p>:null}
  </div>;
}
