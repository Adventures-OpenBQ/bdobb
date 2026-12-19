// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useMemo, useRef, useState } from "react";
import { buildWidgetWsUrl, fetchWidgetData } from "../../lib/dataClient";
import { useReconnectingSocket } from "../../hooks/useReconnectingSocket";
import { ErrorState } from "./ErrorState";
import { TableRenderer } from "./TableRenderer";
import type { BackendConfig, WidgetDef } from "../../lib/types";
import { LiveGrid, type LiveView } from "../../lib/liveGrid";
import { tableRows } from "../../lib/tableRowValues";

/**
 * A table seeded from the widget's HTTP snapshot that then updates over a
 * WebSocket. Each streamed message is one row or a batch, merged into the row whose
 * wsRowIdColumn matches (appended if new). The symbol selection is sent as the
 * subscription message, not a URL param -- the reference backend streams
 * nothing until it arrives.
 */
export function LiveGridRenderer({
  widget,
  backend,
  params,
  refreshKey = 0,
}: {
  widget: WidgetDef;
  backend: BackendConfig;
  params: Record<string, string>;
  refreshKey?: number;
}) {
  const idColumn = widget.wsRowIdColumn ?? "symbol";
  const symbol = params.symbol ?? "";
  const [view, setView] = useState<LiveView>({ rows: [], columns: [] });
  const active = useRef<LiveGrid | null>(null);
  const receive = useRef<(message: unknown) => void>(() => {});
  useEffect(() => {
    const grid = new LiveGrid(idColumn, widget.table);
    let frame: number | undefined;
    setView({ rows: [], columns: [] });
    receive.current = (message) => {
      if (!grid.enqueue(message) || frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const next = grid.flush();
        if (next) setView(next);
      });
    };
    active.current = grid;
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      receive.current = () => {};
    };
  }, [backend, widget, symbol, idColumn]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Only the snapshot depends on Refresh. The socket stays subscribed.
  useEffect(() => {
    const grid = active.current;
    if (!grid) return;
    grid.startSnapshot();
    const controller = new AbortController();
    const { signal } = controller;
    void fetchWidgetData(backend, widget, params, undefined, undefined, { signal }).then(
      (data) => {
        if (signal.aborted) return;
        setError(null);
        const rows = tableRows(data, widget.table);
        if (!rows) setError("Unexpected Live Grid snapshot.");
        const next = grid.finishSnapshot(rows ?? undefined);
        if (next) setView(next);
      },
      (err: unknown) => {
        // The card does not fetch a live_grid (builtins.ts leaves it to this
        // renderer), so nothing else would show the failure: without this the
        // card reads "No rows." as if the snapshot were empty.
        if (!signal.aborted) {
          grid.finishSnapshot();
          setError(err instanceof Error ? err.message : String(err));
        }
      },
    );
    return () => controller.abort();
    // For query params the dependency is the symbol: params is a fresh
    // object each render, and the backend/widget identities do not change
    // while a card is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, widget, symbol, attempt, refreshKey]);

  const url = useMemo(() => buildWidgetWsUrl(backend, widget), [backend, widget]);
  const subscribe = useMemo(() => ({ params: { symbol } }), [symbol]);

  const status = useReconnectingSocket(url, subscribe, (message) => receive.current(message));

  if (error !== null) return <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />;

  return (
    <div className="live-grid" data-status={status}>
      <TableRenderer data={view.rows} liveColumns={view.columns} spec={widget.table} rowIdColumn={idColumn} />
    </div>
  );
}
