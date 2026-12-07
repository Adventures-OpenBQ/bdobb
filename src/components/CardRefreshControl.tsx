// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { RefreshIcon } from './RefreshIcon';
import { useMinuteTick } from '../hooks/useMinuteTick';
import { relativeTime } from '../lib/relativeTime';
import type { WidgetDef } from '../lib/types';
import type { SocketStatus } from '../hooks/useReconnectingSocket';
type Props = {
  cardId: string; widget?: WidgetDef; status: string; stale: boolean; dataStale?: boolean;
  completedAt: number | null; liveAt: number | null; snapshotAt?: number | null; liveStatus: SocketStatus;
  intervalMs?: number; dataUpdateLine?: string; ownClock?: boolean;
  onStamp: () => void; onRun: () => void; onRefresh: () => void;
};
/** Refresh age is a header dependency, never a reason to redraw table data. */
export function CardRefreshControl({cardId, widget, status, stale, dataStale, completedAt,
  liveAt, snapshotAt = null, liveStatus, intervalMs, dataUpdateLine, onStamp, onRun, onRefresh, ownClock = true}: Props) {
  useMinuteTick(ownClock && (completedAt !== null || liveAt !== null));
  const liveFeed = widget?.type === "live_grid" || widget?.type === "live_chart";
  // The timer's tooltip, as the Workspace words it. `stale` (un-run edits) is
  // the run-button card's message; `stalePastInterval` (an old answer) only
  // colours the control, it does not change the words.
  const baseTimerTitle = (() => {
    // The card never fetches a live_grid or a live_chart (their renderers
    // do), so completedAt stays null while rows tick; the renderer reports
    // when it last took data.
    // A live_chart without a wsEndpoint has no feed: it is a fetched chart,
    // and its tooltip is an ordinary card's, timed by the renderer's seed
    // (review F14).
    if (widget?.type === "day_chart") {
      return snapshotAt === null ? "Not fetched yet"
        : `Last snapshot ${relativeTime(snapshotAt)} · ${new Date(snapshotAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
    }
    if (widget?.type === "live_chart" && !widget.wsEndpoint && status !== "error") {
      return liveAt === null
        ? "Not fetched yet"
        : `Last refresh ${relativeTime(liveAt)} · ${new Date(liveAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
    }
    if (liveFeed && status !== "error") {
      return liveAt === null
        ? "Waiting for the feed"
        : `Live · last update ${relativeTime(liveAt)} · ${new Date(liveAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}`;
    }
    if (widget?.runButton) {
      // ⌘/Ctrl-click refreshes without adopting the edited parameters; the
      // tooltip is the only place that says so.
      const hint = "⌘-click: hard refresh";
      if (stale) return `Parameters changed — click to run · ${hint}`;
      return completedAt === null
        ? `Click to run · ${hint}`
        : `Click to run · Last run: ${new Date(completedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · ${hint}`;
    }
    if (status === "error") return "Click to retry";
    if (completedAt === null) return "Not fetched yet";
    return `Last refresh ${relativeTime(completedAt)} · ${new Date(completedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
  })();
  const doneAt = widget?.type === "day_chart" ? snapshotAt : liveFeed ? liveAt : completedAt;
  // A live grid that has data but no open socket -- retrying, a first connect
  // still waiting, or minimised -- is stale, whatever its last row's age. So
  // is a live chart, but only one that has a socket to lose: without a
  // wsEndpoint it is a seeded chart and its socket is idle by design.
  const feedDown =
    (widget?.type === "live_grid" || (widget?.type === "live_chart" && !!widget.wsEndpoint)) &&
    liveAt !== null &&
    liveStatus !== "live";
  // Then the carried staleTime and dataUpdateDisplay lines, one per line.
  const timerTitle = [baseTimerTitle, dataStale ? "Data is older than its stale time" : undefined, dataUpdateLine]
    .filter((line): line is string => line !== undefined)
    .join("\n");
  const stalePastInterval = intervalMs !== undefined && completedAt !== null && Date.now() - completedAt > intervalMs;
  const timerTone = status === "error" || stalePastInterval || feedDown || dataStale ? "stale" : doneAt === null ? "idle" : "fresh";

  return <>
    <button type="button" className={`card-timer${widget?.runButton && stale ? " card-stale" : ""}`}
      aria-label={widget?.runButton ? "Run" : "Refresh"} aria-describedby={`${cardId}-timer-desc`}
      title={timerTitle} data-tone={timerTone} onPointerEnter={onStamp} onFocus={onStamp}
      onClick={e => widget?.runButton && !(e.metaKey || e.ctrlKey) ? onRun() : onRefresh()}>
      {widget?.runButton ? "▶" : <RefreshIcon />}
    </button>
    <span id={`${cardId}-timer-desc`} className="sr-only">{timerTitle}</span>
  </>;
}
