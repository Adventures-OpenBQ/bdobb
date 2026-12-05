# Plugin stream relay: live-stack check (plan Task 7)

Date: 2026-12-03. Plan: `docs/superpowers/plans/2026-12-03-plugin-stream-relay.md`.
Result: **candles relay, studies do not, and the relay is not cheaper than polling yet.**

## Setup

A throwaway local stack (openbq-api, kdb, live-grid, the chart server, the funnel
gateway), a debug build of this branch (`cbd494ce`) under a QA identifier, and the
Art's Charts widget ZIP from `codex/optional-arts-charts-plugin` at `437241e`
(1.2.0). Dashboard: eight Art's Charts cards (BTC-USD, ETH-USD, EURUSD, AAPL,
MSFT, TSLA at 1m; BTC-USD, ETH-USD at 5m; SMA 20 and RSI 14 on each), plus Live
Grid, Day Chart and Live Chart cards. Desktop only. Everything was torn down
afterwards.

## What was measured

| | 1.2.0 on the relay | 1.1.0 polling |
|---|---|---|
| Candle polls (`/series`) in 180 s | 0 | 20 |
| Study polls (`/ta_snapshot`) in 180 s | 24 | 24 |
| Web content CPU, average of 18 samples | 29.3% | 25.9% |
| App process CPU, average | 8.6% | 12.7% |

- All eight cards took candles from `chart-stream` through the gateway; no card
  polled candles.
- `chart_stream_ws` was accepted 64 times in 180 s for nine sockets: each socket
  reconnects every 25 to 30 seconds. Cards show "Disconnected" and "Live candles
  unavailable; retrying" during each cycle.
- Peak sockets at live-grid: nine chart, two grid; under the limit of 24.
- The `study-series` stream never opened: 24 ticket requests answered 404 and 24
  sockets refused 403 in 180 s.

## Findings

1. **Studies cannot stream in any deployment we ship.** The host asks
   `{backend}/ws_ticket`. The chart server has no ticket endpoint, and the
   gateway serves it at `/charts/ws_ticket` while not listing the Art's Charts
   widget through its door. Studies fall back to the 60-second poll. Needs a
   host change and a design decision.
2. **The gateway closes a ticketed chart socket when its 30-second ticket
   expires** (`4001 reauthenticate`, by design). On relayed sockets that is a
   visible disconnect and a fresh snapshot twice a minute, which is the likely
   reason the relay costs as much CPU as polling.
3. **Live candles in the desktop app need login on and the gateway.** live-grid
   offers chart-stream only with login on; with login on, a direct connection
   has no ticket endpoint.
4. Chart-stream is switched on only in `compose.chart-stream.yml`
   (`LIVE_GRID_CHART_STREAM`).
5. A card whose symbol is not on the Live Grid watchlist gets no stream and
   polls.
6. The chart server asks yfinance for ten days of 1m bars; yfinance refuses
   more than about a week, so most study and candle polls for those cards
   answered 502. Independent of the relay.
7. With login off and direct connections the study socket did open and study
   polling stopped (0 `/ta_snapshot` in 150 s), so the widget side of the study
   path works when a socket can be had. Each card opened it twice at start-up;
   not traced.

## Not covered

- Study lag behind candles: not measurable, since studies and candles never
  streamed in the same run.
- Whether the reader resumes or takes a full snapshot after each 30-second close.
- iPad, and any run longer than a few minutes.
- CPU figures are `ps` samples ten seconds apart on one machine, one run each.

## Second run, 2026-12-04 (after the gateway and chart server fixes)

Changes under test, all local and unpushed: the gateway's chart socket lease
removed (uncommitted on `claude/main-chart-stream-perf`, applied to a build copy
for this run), the gateway's root `/widgets.json` and `/ws_ticket` and the chart
server's own desktop ticket (openbq-docker `b5d894a`, arts-charts `4cea57b`).
Same host build, widget ZIP and eleven-card dashboard; both backends connected
through the gateway (Live Grid at `/grid`, Art's Charts at its root). US market
hours, so tick volume and CPU are not comparable with the first run.

| | 1.2.0 on the relay | 1.1.0 polling |
|---|---|---|
| Candle polls (`/series`) in 180 s | 0 | 23 |
| Study polls (`/ta_snapshot`) in 180 s | 0 | 24 |
| Web content CPU, average of 18 samples | 47.9% | 34.7% |
| App process CPU, average | 15.5% | 18.8% |
| Busiest containers | live-grid 40% | openbq-api 77%, chart server 23% |

- **Studies stream.** Each card opened one `study-series` socket on a gateway
  ticket; none reconnected in eight minutes, and study polling stopped. Cards
  read "Live · chart-stream + study-series".
- **Chart sockets still turn over, now every 60 seconds** instead of 30: nine
  `chart_stream_ws` accepts a minute for nine sockets, the host's own Live Chart
  card included. Cause not found. It is not the gateway heartbeat (study sockets
  on the same path stay up) and not the removed lease. live-grid can end a
  subscription with `resync_required`; a hand-written test client was sent one
  (`slow_consumer`), but what the real readers receive was not captured.
- **The relay costs more client CPU than polling** in this run (63% against 54%,
  web content plus app), while moving server load from openbq-api and the chart
  server to live-grid. The once-a-minute resubscribe of every card is the
  likely part of that, not shown.

Not covered in this run: study lag behind candles (not measured), a direct
connection to the chart server using its own ticket, iPad.

## Cause of the 60-second chart socket turnover (2026-12-04)

Captured with temporary logging in throwaway copies of the gateway and
live-grid. Every candle subscription, the host's Live Chart included, is ended
by live-grid with `resync_required`, reason `coverage_lost`, all in the same
second, once a minute. The readers then close and resubscribe from a fresh
snapshot. The gateway and the relay close nothing.

The trigger is live-grid's rolling-window prune of kdb ticks, which runs every
60 seconds (`PRUNE_INTERVAL`, `live-grid/app/feeds.py`). Each prune moves the
retained window's old edge and, in the kdb chart source
(`openbq_kdb/q/chartstream.q` and `api.q`, pinned from openbq-kdb `647d7df`):

- sets `.chart.pruneH` to the current sequence, after which any cursor behind
  it is answered `coverage_lost`; and
- raises the floor of every candle view whose `start` is older than the window,
  which is reported as an unavailable bucket and turned into `coverage_lost` by
  `chart_stream_pump.py`.

Ticks dropped at the 48-hour edge therefore end subscriptions that only care
about the newest candle. Not fixed here.

## Third run, 2026-12-04 (after the kdb prune fix)

Change under test: the kdb chart source resets a reader only when a prune took
changes it had not been sent (openbq-kdb `1861667`, vendored in openbq-docker
`dc71106`; both local and unpushed). The kdb image was the earlier secured
image with the vendored source copied over it. Everything else as in the
second run, including the gateway build copy without the lease. US market
hours, about an hour after the second run.

| | 1.2.0 on the relay | 1.1.0 polling |
|---|---|---|
| Candle polls (`/series`) in 180 s | 0 | 16 |
| Study polls (`/ta_snapshot`) in 180 s | 0 | 24 |
| Chart socket accepts after start-up | 0 in 7 minutes | n/a |
| Web content CPU, average of 18 samples | 55.9% | 30.3% |
| App process CPU, average | 17.9% | 16.2% |
| Busiest containers | live-grid 39%, kdb 24%, openbq-api 21% | openbq-api 101%, chart server 22%, kdb 19% |

- **The 60-second turnover is gone.** Nine chart sockets were accepted in the
  first minute and none after, across seven one-minute prunes; no
  `coverage_lost` or resync was logged. Cards read "Live · chart stream +
  study-series" and showed the current minute's bar.
- **The relay still costs more client CPU than polling**: 74% against 47%
  (web content plus app). The resubscribe was therefore not the cause; the
  cost is in handling the stream itself, in the frames or the host relay. Not
  investigated.
- Server load moves the same way as before: openbq-api drops from about one
  full core to a fifth, the chart server to near idle, and live-grid rises.

Not covered: where the client CPU goes, study lag behind candles, a store old
enough for the prune to remove ticks (this one was minutes old), iPad, a direct
connection to the chart server.

## Fourth run, 2026-12-04: where the relay's client CPU goes

Same stack and dashboard as the third run, US market hours. The earlier CPU
figures were `ps` percentages of the two busiest processes; they left out the
WebKit GPU process and were as noisy as the difference being measured (this
run they put all three widgets at 52 to 54%). The figures below are CPU
seconds used over 180 s by the QA app's own processes (app, web content, GPU,
networking), as a percentage of one core.

| Widget build | GPU | Web content | App | Total |
|---|---|---|---|---|
| 1.2.1 on the relay (arts-charts `845b0a6`) | 37.9 | 47.4 | 19.2 | 106.5 |
| 1.2.0 on the relay | 40.5 | 49.5 | 13.8 | 106.0 |
| 1.1.0 polling | 19.3 | 29.6 | 15.4 | 64.7 |
| 1.2.1, redraw capped at four a second (experiment) | 33.8 | 43.0 | 16.5 | 95.6 |
| 1.2.1, status dot animation off (experiment) | 12.5 | 26.9 | 5.5 | 47.0 |

- **The cost is the pulsing "live" status dot**, not the stream. The rule
  `.chart-status-dot[data-state="live"]` in `client/src/arts-charts.css` runs
  an endless opacity animation; a card on the relay shows it all the time. A
  stack sample of the web content process was dominated by DOM layer and text
  painting, not JavaScript or canvas. With the animation off, eight relayed
  cards cost less than the polling build.
- 1.2.1's skipping of empty change frames makes no measurable difference here
  (106.5 against 106.0); the store held minutes of candles, where that work is
  small.
- Capping redraws at four a second saves about a tenth.

Both experiments were uncommitted builds, measured once each and then
discarded. Not checked: whether the polling build shows the same dot, and why
an opacity animation repaints so much in a plugin frame.

## Fifth run, 2026-12-04: the committed pieces together

Nothing patched by hand this time: openbq-docker `88606f9` (the perf carry
merged into the Art's Charts backend: lease removal, root ticket routes, kdb
prune fix, default `maxSockets` of 24 with no setting given) and the widget
at arts-charts `435485b` (1.2.1, status dot no longer pulses). Same host
build, dashboard and method as the fourth run. The kdb image was again the
earlier secured image with the vendored source copied over it.

| | 1.2.1 on the relay | 1.1.0 polling |
|---|---|---|
| Candle polls (`/series`) in 180 s | 0 | 16 |
| Study polls (`/ta_snapshot`) in 180 s | 0 | 24 |
| Client CPU, percent of one core (GPU / web content / app) | 46.2 (12.4 / 26.1 / 5.7) | 63.2 (18.2 / 29.6 / 14.9) |
| Busiest containers | live-grid 31%, kdb 20%, openbq-api 15% | openbq-api 44%, chart server 34%, gateway 20% |

Chart and study sockets were accepted once at start-up and not again in four
minutes; the gateway logged no `4001` close and live-grid no reset. The relay
now costs less client CPU than polling, and less server CPU.

Not covered: iPad, a direct connection to the chart server, study lag behind
candles, a store old enough for the prune to remove ticks, runs longer than
a few minutes. One run each.
