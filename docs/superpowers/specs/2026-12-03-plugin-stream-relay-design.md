# Live ticks for installed widgets: a host stream relay — design

Date: 2026-12-03. Repos: Adventures-OpenBQ/bdobb (`main` line, after
`claude/main-arts-charts-widget`), arts-charts-openbq
(`codex/optional-arts-charts-plugin`), openbq-docker (`main`). Status: approved by
the user 2026-12-03. Not committed yet (a host quiet window is in effect).

## Intent

The Art's Charts widget, installed from a ZIP and drawn in the host's sandboxed
frame, shows candles that tick live and studies that move with them, the way
the standalone Art's Charts client does. Today the framed widget polls once a
minute, because a frame may not open a connection (`connect-src 'none'`) and
the host only pushes trait values. The chart code stays in its own BUSL-1.1
repository; the AGPL base app learns nothing about Art's Charts.

## Decided by the user

- Studies move with the candles (both feeds live), not candles only.
- Approach 1: a general stream relay in the host.
- A study's last point may trail its candle by about a second.
- Design for 8 live Art's Charts cards on one dashboard.
- The v10 chart-stream performance work (openbq-docker PRs #72-#77, and #78
  once merged) is carried to `main` first. It is a prerequisite, not part of
  this build. (Carried locally on `claude/main-chart-stream-perf`.)

## Goals

- With the widget installed, a stream-capable backend connected and the new
  permission granted, a dashboard card's last candle and its studies update
  without polling, on desktop and iPad.
- Any installed widget can use the relay; nothing in the host names a plugin.
- No address, ticket or credential reaches a frame.
- Eight live cards on one dashboard work at once.

## Non-goals

- Streaming in chat frames, on the web preview or on Android (no plugin host).
- Sharing one candle socket between cards (see Approaches).
- Tightening the chart server's one-second study loop.
- Moving the bundled Live Charts widget onto the relay.

## Anti-goals

- A widget choosing the URL, host or path of a socket.
- The host parsing study frames or knowing how Art's Charts addresses studies.
- A stalled or hostile frame holding sockets open, or a flood of frames
  freezing the app.
- Breaking a 1.1.0 ZIP on this host, or a new ZIP on an older host.

## Approaches

1. **General relay (picked by the user).** The widget asks the host to open
   one of a fixed list of streams; the host owns the socket and relays frames.
   Largest host change; keeps the host ignorant of Art's Charts and lets the
   widget reuse the stream readers it already has.
2. **Host interprets the feeds**, as it does for Live Charts. Least protocol,
   but puts study-frame knowledge in the base app. Declined.
3. **One combined feed from the chart server.** One socket per card and no
   disagreement between candles and studies, but candles arrive at the chart
   server's pace, losing the live-grid stream. Declined.

Within 1, one socket per stream per card, not a shared candle socket (my
call). Sharing needs the host to rewrite subscription ids and split
acknowledgements per card; the saving is 7 sockets at 8 cards. It can be added
later without changing what the widget sees.

## Design

### Host (bdobb)

1. **Permission.** `core:backend:stream`, declared per widget in the manifest
   and shown at install as "receives live data".
2. **Named streams, fixed in the host.** A widget names a stream; the host
   maps it to a path. Initially two:
   - `chart-stream`: `chart_stream_ws` on the first connected backend whose
     catalogue advertises chart-stream v1 (`chartStreamV1`), the same one Live
     Charts uses. Two-way: the widget's control frames are relayed after the
     host checks size (64 KiB), rate (10 a second) and that each is a
     chart-stream v1 control (`subscribe`, `resume`, `ack`, `unsubscribe`,
     `pong`).
   - `study-series`: `ta_series_ws` on the card's own backend, with query
     parameters from the allow-list the host already applies to `ta_snapshot`
     reads (the gateway admits the same keys on the socket, minus `fresh`).
     One-way: the server pushes, the widget sends nothing.
   Candles and studies may therefore come from two backends (live-grid and
   the chart server). That is how the stack is built; the host does not
   require them to match (my call).
3. **Commands.** `core:backend:stream:open { stream, params? }` answers a
   stream id; `core:backend:stream:send { id, text }` (two-way streams only);
   `core:backend:stream:close { id }`. Tickets and credentials are attached by
   the host exactly as `ticketedWsUrl` does today, on every connect.
4. **Delivery.** The frame shell already accepts an `event` message and raises
   `msg:custom`; the host starts sending it. Every event's content carries
   the stream id: `{ stream, type: "open" | "message" | "close", ... }`, with
   `data` (the server's text frame, unparsed, as a string) on `message` and
   `code`/`reason` on `close`. Text frames only; the shell's buffers stay
   unused. Messages are batched to at most one post per animation frame per
   card.
5. **Bounds.** Two open streams per card. One frame may be up to 8 MiB (the
   gateway's own cap; a study's first frame and a candle snapshot chunk are
   the large ones). A stream closes when its frame is unmounted (the same
   moment a frame's commands stop today; a hidden or off-screen card keeps
   its streams), fails its ping, or has more than 16 MiB queued and
   undelivered. The widget sees `close` and reconnects; both servers send a
   full picture on connect, so a reconnect re-snapshots, and the chart keeps
   its last picture during the gap. The control limit of 10 a second is per
   stream, matching the server's (the candle reader acknowledges at most 4
   times a second). The host does not
   reconnect on its own: the widget's readers already own retry and backoff.
6. **Refusals.** No permission: `not_granted`. Unknown stream, a parameter off
   the allow-list, a third stream: `invalid_args` / `out_of_scope`. No
   suitable backend: `unavailable`.

### Widget (arts-charts-openbq)

7. **Transport seam.** The existing readers (`useAcceptedCandles` for
   chart-stream v1, the study socket in `useStudySeries`) open a `WebSocket`.
   The plugin entry supplies a socket-shaped object backed by the three
   commands and `msg:custom`. The readers take their socket from the host
   object instead of calling `new WebSocket` directly; that small edit is
   allowed, and their protocol logic stays as it is. In the frame the
   "URL" is only a stream name: the host resolves addresses and tickets, so
   the readers' own ticket and URL checks are skipped on this path.
8. **Wiring.** The renderer uses accepted candles and the study socket when
   the host offers the relay and the permission is granted; otherwise it keeps
   the 60-second polling path. `useAcceptedCandles` is not wired into the
   renderer today; this is where it is. The widget learns the relay exists
   from the `capabilities` trait (`streams: ["chart-stream",
   "study-series"]`), read once when the card is drawn; absent on an older
   host, so no failed call is needed. A card does not switch mid-life.
9. **Manifest and version.** The dashboard widget gains
   `core:backend:stream`. Package 1.2.0. An older host ignores the unknown
   permission and the widget polls.

### Backend (openbq-docker)

10. **Socket limit.** The gateway's limit is gateway-wide, not per client
    (one count for every open socket). Its default rises from 4 to 24: 8
    cards x 2 streams, plus the quote grid, Live Charts and headroom; the
    setting's own ceiling is 32. A stack whose settings file already sets
    `maxSockets` keeps its value, so the README says to raise it.
    live-grid's own cap of 64 chart-stream connections is unchanged.
11. **Prerequisite.** The v10 performance carry on `main`.

## Constraints

- AGPL-3.0-only in bdobb, BUSL-1.1 in arts-charts-openbq; no file crosses.
- The frame keeps its sandbox and CSP unchanged.
- No push, tag or publish without the user's word.

## Left to the builder

- The exact shape of the socket-shaped object (the readers use `send`,
  `close`, `bufferedAmount` and the open/message/close/error events) and
  where it is injected (`ArtsChartsHost` already has `chartStreamUrl` and
  `chartsSocketUrl`).
- Whether batching reuses `mountLiveChart`'s frame queue or a small new one.

## Risks to settle in the plan

- **Candles and studies come from different readers.** The stream serves
  kdb-accepted candles; the chart server computes studies from live-grid's
  tick history over HTTP. They should agree, and the standalone client already
  combines them, but the plan must include a check on a live stack that the
  last study point tracks the last candle.
- **Whether chart-stream is switched on** (`LIVE_GRID_CHART_STREAM`) in the
  stacks people run. Where it is off the widget polls; say so in the README.
- **iPad.** The gateway mints tickets only for the Origins
  `tauri://localhost` and `http://tauri.localhost`. Live Charts on iPad
  already depends on the same rule for its own ticket, so I expect the iPad
  build to pass; confirm on the device. If it does not, the widget polls
  there and the gateway change is a separate decision.
- **Two people on one gateway.** Because the limit is gateway-wide, two
  users with 8 live cards each exceed 24. Out of scope here; note it.

## Tests that show it works

- Host: each refusal in point 6; a control frame over size or rate is dropped
  and closes the stream; the credential never appears in any event; disposal
  closes sockets; batching delivers every message in order; queue overflow
  closes with a reason.
- Widget: the socket-shaped object drives `useAcceptedCandles` and the study
  reader through open, messages, close and retry; with no relay it polls.
- Gateway: the default limit, and that a 25th socket is still refused.
- On a live stack: 8 cards ticking, studies within about a second of candles,
  CPU compared with the same dashboard polling. Not covered: the physical iPad.
