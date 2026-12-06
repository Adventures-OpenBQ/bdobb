// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import type { DayQuote } from "../../hooks/useDayQuotes";
import { mountDayChart, type DayChartBase, type DayChartHost, type LiveGridRow } from "../../lib/mountDayChart";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import "./dayChart.css";

/** A folded quote back as the live-grid row it came from (`change_percent` a fraction), for the add-in's `stream` event. */
function rowOf(symbol: string, quote: DayQuote): LiveGridRow {
  return { symbol, price: quote.price, change: quote.change, change_percent: quote.change_percent === null ? null : quote.change_percent / 100,
    updated_ts: new Date(quote.at).toISOString() };
}

/** The quotes that are new since `sent` (folded quotes keep their identity until they change). */
function changedRows(quotes: Record<string, DayQuote>, sent: Record<string, DayQuote>): LiveGridRow[] {
  return Object.entries(quotes).filter(([symbol, quote]) => sent[symbol] !== quote).map(([symbol, quote]) => rowOf(symbol, quote));
}

/**
 * The native Day Chart: the installed KLineChart add-in's `day_chart` widget,
 * fed from the card's own fetching. Quotes that changed since the last frame
 * go as live-grid rows; the add-in's writes go back through `writes`.
 */
export function DayChartAddIn({ addIn, base, quotes, quoteStatus, mode, selectionError, writes }: {
  addIn: ResolvedPluginWidget; base: DayChartBase; quotes: Record<string, DayQuote>; quoteStatus: string;
  mode: "light" | "dark"; selectionError?: string; writes: { param(name: string, value: unknown): boolean; state(value: unknown): boolean };
}) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<DayChartHost | null>(null);
  const latest = useRef({ base, quotes, quoteStatus, mode, writes });
  latest.current = { base, quotes, quoteStatus, mode, writes };
  const sentQuotes = useRef<Record<string, DayQuote>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const controller = new AbortController();
    setError("");
    mountDayChart(el, addIn, latest.current.base, {
      param: (name, value) => latest.current.writes.param(name, value),
      state: (value) => latest.current.writes.state(value),
    }, controller.signal, setError).then((handle) => {
      host.current = handle;
      handle.update(latest.current.base);
      handle.status(latest.current.quoteStatus);
      sentQuotes.current = latest.current.quotes;
      handle.quotes(changedRows(latest.current.quotes, {}));
    }, (reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { controller.abort(); host.current?.dispose(); host.current = null; };
  }, [addIn]);
  useEffect(() => { host.current?.update(base); }, [base]);
  useEffect(() => {
    const rows = changedRows(quotes, sentQuotes.current);
    sentQuotes.current = quotes;
    host.current?.quotes(rows);
  }, [quotes]);
  useEffect(() => { host.current?.status(quoteStatus); }, [quoteStatus]);
  useEffect(() => { host.current?.scheme(mode); }, [mode]);

  return <div className="day-chart-addin">
    {selectionError && <p className="day-chart-addin-note" role="status">{selectionError}</p>}
    {error ? <p role="alert">{error}</p> : <div ref={box} className="day-chart-addin-frame" />}
  </div>;
}
