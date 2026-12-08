// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useRef, useState } from "react";
import { fetchWidgetData } from "../../lib/dataClient";
import { logOnce } from "../../lib/logger";
import type { CandleChartHandle } from "../../lib/candleChart";
import { mountKlineCandleChart } from "../../lib/klineChart";
import type { BackendConfig, UdfChartSpec, WidgetDef } from "../../lib/types";
import { hasOhlc, parseUdfHistory, udfHistoryEndpoint, udfHistoryParams, type UdfBar } from "../../lib/udf";
import { useResolvedTheme } from "../../hooks/useResolvedTheme";
import { ErrorState } from "./ErrorState";

type Props = {
  widget: WidgetDef;
  backend: BackendConfig;
  spec: UdfChartSpec;
  /** How the header's Refresh and ⌘R reach this card, exactly as for RssRenderer: any change refetches. */
  refreshKey: number;
};

/**
 * OpenBB's `advanced_charting` widget -- the one the reference backend titles
 * "TradingView Chart" -- drawn as daily candles and volume for its
 * `defaultSymbol` with the KLineChart library the app bundles, in both
 * editions (user ruling 2026-12-08: nothing is drawn with TradingView's
 * libraries; a chart is KLineChart or Plotly). No drawing tools, indicators,
 * symbol search or resolution picker.
 *
 * This renderer owns its request, like LiveGridRenderer: fetchesData is false
 * for the type, so the card's generic fetch never asks `/udf` itself (which
 * is what used to produce "HTTP 404: Not Found"). The request still goes
 * through fetchWidgetData -- a copy of the widget pointed at
 * `{endpoint}/history` -- so the backend's credential, the connect timeout
 * and describeHttpError's wording apply exactly as on every other card.
 *
 * Refetches every `updateFrequency`, armed only once the previous request has
 * finished (the RssRenderer rule), so one card never has two in flight. A
 * refetch that fails while bars are on screen keeps them and logs once; only
 * a card with nothing to show turns into an error.
 */
export function AdvancedChartRenderer({ widget, backend, spec, refreshKey }: Props) {
  // Resolved, not settings.theme: from v4.0 the setting can be "system", and
  // the chart wants "dark" | "light", as ChartRenderer does.
  const theme = useResolvedTheme();
  const [bars, setBars] = useState<UdfBar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeOnly = bars?.some(bar => !hasOhlc(bar)) ?? false;
  /** Bumped by Retry and by the refetch timer, to re-run the fetch effect. */
  const [attempt, setAttempt] = useState(0);
  const [plotEl, setPlotEl] = useState<HTMLDivElement | null>(null);
  const [chart, setChart] = useState<CandleChartHandle | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Whether bars are on screen -- read by a failed refetch, which must not replace them. */
  const hasBars = useRef(false);
  /**
   * The theme to create the chart in. A ref, not a mount dependency: a theme
   * flip re-themes the live chart (the effect below) instead of remounting
   * it, which would throw away the reader's zoom and pan.
   */
  const themeRef = useRef(theme);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const history = { ...widget, endpoint: udfHistoryEndpoint(widget.endpoint) };

    void (async () => {
      try {
        const payload = await fetchWidgetData(backend, history, udfHistoryParams(spec.defaultSymbol, Date.now()), undefined, undefined, { signal });
        const next = parseUdfHistory(payload);
        if (signal.aborted) return;
        hasBars.current = next.length > 0;
        setBars(next);
        setError(null);
      } catch (err) {
        if (signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        if (hasBars.current) {
          void logOnce(
            `advanced-chart-refetch:${widget.id}`,
            `Advanced chart ${spec.defaultSymbol}: refetch failed, keeping the last bars: ${message}`,
          );
        } else {
          setError(message);
        }
      } finally {
        if (!signal.aborted) timer = setTimeout(() => setAttempt((n) => n + 1), spec.updateFrequency);
      }
    })();

    return () => {
      controller.abort();
      if (timer !== null) clearTimeout(timer);
    };
  }, [widget, backend, spec, refreshKey, attempt]);

  useEffect(() => {
    themeRef.current = theme;
    chart?.applyTheme(theme);
  }, [chart, theme]);

  // Mounted on the plot element itself (a callback ref into state), so the
  // chart exists exactly while there are bars to draw. `disposed` covers the
  // library chunk arriving after the card has gone: that late chart is
  // removed at once rather than left on a detached node.
  useEffect(() => {
    if (!plotEl) return;
    let disposed = false;
    let handle: CandleChartHandle | null = null;
    mountKlineCandleChart(plotEl, { theme: themeRef.current, colors: spec.colors, showVolume: spec.showVolume, symbol: spec.defaultSymbol, ...(closeOnly ? { closeOnly: true } : {}) }).then(
      (h) => {
        if (disposed) {
          h.dispose();
          return;
        }
        handle = h;
        setChart(h);
      },
      (err: unknown) => {
        void logOnce(
          "klinecharts-load",
          `chart library failed to load: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (!disposed) setLoadFailed(true);
      },
    );
    return () => {
      disposed = true;
      handle?.dispose();
      setChart(null);
    };
  }, [plotEl, spec, closeOnly]);

  useEffect(() => {
    if (chart && bars) chart.setBars(bars);
  }, [chart, bars]);

  if (loadFailed) return <ErrorState message="chart library failed to load" onRetry={() => setLoadFailed(false)} />;
  if (error !== null) return <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (bars === null) return <p className="empty-state">Loading…</p>;
  if (bars.length === 0) return <p className="empty-state">{`No bars for ${spec.defaultSymbol}`}</p>;
  return (
    <div className="candle-chart">
      <div className="candle-chart-plot" ref={setPlotEl} data-testid="advanced-chart-plot" />
      {closeOnly ? <p className="card-notice">Close prices (OHLC not supplied).</p> : null}
    </div>
  );
}
