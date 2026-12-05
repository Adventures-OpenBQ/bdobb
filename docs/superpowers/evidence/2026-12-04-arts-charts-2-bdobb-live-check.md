# Art's Charts 2.0.0: BDOBB live check (plan Task 8)

Date: 2026-12-04. Plan: `docs/superpowers/plans/2026-12-04-finos-valid-arts-charts.md`.
Result: **every card streams on one socket, with no polling and no reconnects, at
less client CPU than 1.2.1. But the streamed studies arrive empty**: the chart
server's study feed gets no window from the stream and asks yfinance for a year
of intraday bars, which yfinance refuses.

## Commits under test

openbq-docker `252c784` (`claude/main-arts-charts-backend`, chart server vendored
from arts-charts `100e722`), this repo `8037bdc6` (`claude/main-arts-charts-widget`),
and arts-charts `a842921` (`codex/optional-arts-charts-plugin`). All three were
built from clean working trees and left unchanged.

## Setup

The fifth relay run's stack, rebuilt under a new compose project: openbq-api, kdb,
live-grid, the chart server and the funnel gateway, all on loopback ports. The kdb
image was the earlier secured image with the vendored source copied over it, as
before. A debug build of this branch under a QA identifier. The 2.0.0 package was
built with `pnpm build:plugin`, and the staged files were installed unchanged into
the app's `plugins/arts-charts/2.0.0/` with the host's package record. Before
launch the manifest's `checksum` was recomputed and matched. The dashboard and the
two backends were seeded the same way as before. It held eight Art's Charts cards
(BTC-USD, ETH-USD, EURUSD, AAPL, MSFT, TSLA at 1m; BTC-USD, ETH-USD at 5m; SMA 20
and RSI 14 on each) and the three host cards (Live Grid, Day Chart, Live Chart).
The app reached both backends through the gateway via the existing Funnel mapping
on port 10000, which still proxies to `127.0.0.1:18091`, where this gateway
listened. Tailscale was not changed.

The measurement started at 18:34 EST on Friday. **US markets were closed**:
equities had closed at 16:00 and FX for the weekend. Only crypto was ticking, so
tick volume and CPU are lower than in the fifth run, which was measured during
market hours.

## What was measured

CPU is CPU seconds used over 180 s (60 to 240 s after launch) by the QA app's own
processes, given as a percentage of one core. Request and socket counts come from
the chart server's and live-grid's logs. The chart server answers each POST
`/series` operation by an in-process GET, and its httpx log records those GETs, so
the operations could be told apart.

| | 2.0.0 (this run) | 1.2.1, fifth run |
|---|---|---|
| `/arts_chart_ws` accepts at start-up | 8 (one per card), all in the first minute | n/a (two relay streams) |
| Candle reads (`series`) in the 180 s window | 0 | 0 |
| Study reads (`ta_snapshot`) in the 180 s window | 0 | 0 |
| Socket accepts after the first minute, 5.6 min from launch | 0 (`arts_chart_ws` and `chart_stream_ws`) | 0 in 4 min |
| Client CPU, % of one core (GPU / web content / app / networking) | 37.6 (9.6 / 22.6 / 4.3 / 1.0) | 46.2 (12.4 / 26.1 / 5.7, networking included in total) |
| Busiest containers | kdb 25–37%, live-grid 14–17% | live-grid 31%, kdb 20%, openbq-api 15% |

- **Start-up reads.** 35 POST `/series` in the first 15 s, then none: 8 plain
  first paints, 8 `ta_registry`, 11 `ta_snapshot`, 8 `symbol_meta`. Five answered
  502. They were one first paint and four `ta_snapshot`, all yfinance refusing
  the 1m range (EURUSD on every request, and BTC-USD and ETH-USD at
  `start=2026-11-25`). There were no 4xx answers. The app log has five matching
  `core:data:query failed: HTTP 502` lines and no rate-limit refusals.
- **No `/ta_series_ws` was opened.** live-grid accepted nine `chart_stream_ws`:
  the chart server's eight upstream feeds and the host's Live Chart card.
- **No reconnects.** The gateway logged no `4001` and live-grid no
  `coverage_lost` or resync. The chart server logged no `candles ended` and no
  refusals. The widget did not write interval or studies into the cards' params:
  after the run the seeded params were unchanged on disk, and there was no extra
  accept per card.
- **What the sockets send.** A probe opened each card's socket through the
  gateway with a ticket, as the host does. Every view received a candles
  `snapshot` and a studies `series`. None received `unavailable`. BTC-USD and
  ETH-USD then sent about 38 candle changes in 8 s. EURUSD, AAPL and MSFT sent
  none, because their markets were closed.

## Findings

1. **Streamed studies are empty (likely product defect).** The studies `series`
   on every probed socket had no candles. Its subtitle read
   `1m · local · adjusted · bars unavailable: HTTP 400`. The chart server logged
   `bars unavailable for <symbol>: Client error '400 Bad Request' …
   interval=1m&start_date=2025-12-04` for all eight of the app's sockets at
   start-up, and again at 23:35 and 23:37 UTC. The stream's query is the card's
   params, which carry no `start`. The study feed therefore defaults to 365 days
   (`router.py:169`), and yfinance refuses that for 1m and 5m bars. 1.2.1's
   `/ta_series_ws` URL carried the card's window and provider, which 2.0.0's
   stream drops. The card does not fall back to polling (0 `ta_snapshot` in the
   window), so the study panes most likely stay empty. Not seen on screen.
2. yfinance refuses even nine days of 1m bars (`start=2026-11-25`) and any
   `EURUSD` request. This is the same as finding 6 of the relay run and does not
   depend on 2.0.0.

## Not covered

- What the cards show: no screen was available. "Live" status is inferred from
  sockets that were accepted, stayed open and delivered data.
- Criterion (e), the Rita `snapshot_chart` reference and opening the saved chart
  in a card. It needs the chat UI and a model key, and the earlier runs never
  drove it without the GUI. A person has to ask Rita in the QA app for a
  snapshot of a chart, check that the answer is text, and open the referenced
  chart in an Art's Charts card.
- A run during US market hours, which would be comparable to the fifth run's
  CPU figure. Also iPad, runs longer than about six minutes, and study lag
  behind candles. One run.

Everything was torn down afterwards: the compose project and its volumes, the
four images built for the run, the QA app's data, WebKit and cache folders, and
the build folder.

## Second run (after the stream window fix)

Changes under test: arts-charts `a8d4b3c`, vendored in openbq-docker `2d6c58f`.
When a card's stream query has no `start`, the chart server now uses the widget's
window (5 days intraday, 365 otherwise) and adds warm-up padding for the studies.
The widget now polls studies when a studies frame says bars are unavailable. This
repo is unchanged at `8037bdc6`. The stack, app build, package install, dashboard
and method are the same as in the first run, with a fresh QA identifier. The
launch was at 19:03 EST on Friday (00:03 UTC on 5 December), so US markets were
closed and only crypto was ticking.

| | Second run |
|---|---|
| `/arts_chart_ws` accepts | 8, all in the first minute; 0 `/ta_series_ws` |
| Candle reads (`series`) in the 180 s window | 0 |
| Study reads (`ta_snapshot`) in the 180 s window | **18**: 3 from each of the six 1m cards, all answered 502 |
| Socket accepts after the first minute, 5.2 min from launch | 0; no `4001`, resync or `candles ended` |
| Client CPU, % of one core (GPU / web content / app / networking) | 37.7 (11.0 / 21.1 / 4.6 / 1.0) |
| Busiest containers | kdb 24%, live-grid 20% |

**The fix works for 5m and not for 1m.** A ticketed probe of each card's socket
found:

- **5m cards (BTC-USD, ETH-USD):** the studies `series` arrived in 6 chunks and
  held 2,540 points per series from `2026-11-26 00:00`, with the subtitle
  `5m · local · adjusted`. For their study feed the chart server asked the bar
  source for `interval=5m&start_date=2026-11-26`, and got 200. These cards did
  not poll studies.
- **1m cards (BTC-USD, ETH-USD, EURUSD, AAPL, MSFT, TSLA):** the studies `series`
  held 0 points, with the subtitle `1m · local · adjusted · bars unavailable:
  HTTP 400`. The chart server asked for `interval=1m&start_date=2026-11-26`
  (the 5-day window plus warm-up padding), and yfinance answered 400, as it did
  for nine days of 1m bars in the first run. As designed, these six cards fall
  back to polling studies once a minute. Their polls ask for
  `start=2026-11-25`, which yfinance also refuses, so every poll answered 502.
  From launch to the probe: 32 study reads at 1m answered 502 and 5 answered
  200 (start-up reads at `start=2026-11-29`). The app log has 32
  `core:data:query failed: HTTP 502` lines.
- Candles: every card received a candles `snapshot` and none received
  `unavailable`. The crypto views sent about 45 changes in 10 s; the closed
  markets sent none or almost none.

So 1m studies still show nothing, and those cards now poll and fail once a
minute. The padded 1m window has to fit what the bar provider gives (about seven
days for yfinance 1m), both on the stream and in the widget's poll. The 5m path
is fixed. CPU is unchanged from the first run, with the same off-hours caveat.

Not covered: the same as the first run, including criterion (e), the Rita
`snapshot_chart` check, which still needs the GUI and a model key. Everything
was torn down as before.

## Third run (after the 1m window clamp)

Changes under test: arts-charts `4f5a03f`, vendored in openbq-docker `568ea24`.
The chart server's shared bar fetch (`odp_bars.py`) now limits a yfinance 1m
request to at most 7 days before the end. This repo is unchanged at `8037bdc6`.
The setup and method are the same as in the first two runs, with a fresh QA
identifier; the installed package is byte-identical to the second run's. The
launch was at 19:27 EST on Friday (00:27 UTC on 5 December), so US markets were
closed and only crypto was ticking.

**Yahoo accepts the clamped 1m window.** A typical chart server log line:
`GET http://openbq-api:6900/api/v1/yfinance/equity/historical?symbol=BTC-USD&provider=yfinance&interval=1m&start_date=2026-11-29&end_date=2026-12-05&prepost=true "HTTP/1.1 200 OK"`.
The stream's 1m study feed asked for `start_date=2026-11-30` (end 2026-12-06)
and got 200 for BTC-USD, ETH-USD, AAPL, MSFT and TSLA. The 5m feed asked for
`start_date=2026-11-26` and got 200.

| | Third run |
|---|---|
| `/arts_chart_ws` accepts | 8, all in the first minute; 0 `/ta_series_ws` |
| Candle reads (`series`) in the 180 s window | 0 |
| Study reads (`ta_snapshot`) in the 180 s window | 3, all from the EURUSD card, all 502 |
| Socket accepts after the first minute, 5.1 min from launch | 0; no reauthenticate, resync or `candles ended` |
| Client CPU, % of one core (GPU / web content / app / networking) | 37.5 (10.4 / 21.9 / 4.2 / 1.0) |
| Busiest containers | kdb 19%, live-grid 18% |

Studies on each card's socket (ticketed probe, frames reassembled from chunks):

| Card | Points per series | First bar | Subtitle |
|---|---|---|---|
| BTC-USD 1m | 7,233 | 2026-11-30 00:00 | `1m · local · adjusted` |
| ETH-USD 1m | 7,233 | 2026-11-30 00:00 | `1m · local · adjusted` |
| EURUSD 1m | 0 | n/a | `1m · local · adjusted · bars unavailable: HTTP 400` |
| AAPL 1m | 4,010 | 2026-11-30 09:00 | `1m · local · adjusted` |
| MSFT 1m | 3,861 | 2026-11-30 09:00 | `1m · local · adjusted` |
| TSLA 1m | 4,621 | 2026-11-30 09:00 | `1m · local · adjusted` |
| BTC-USD 5m | 2,545 | 2026-11-26 00:00 | `5m · local · adjusted` |
| ETH-USD 5m | 2,545 | 2026-11-26 00:00 | `5m · local · adjusted` |

**EURUSD still fails, and not because of the window.** The request was
`…historical?symbol=EURUSD&provider=yfinance&interval=1m&start_date=2026-11-29&end_date=2026-12-05&prepost=true "HTTP/1.1 400 Bad Request"`.
openbq-api logged `Yahoo Finance request failed: $EURUSD: possibly delisted; no
timezone found` and `Quote not found for symbol: EURUSD`. Yahoo does not know
the bare `EURUSD` symbol, the same as in the relay runs. That card is the only
one that falls back to polling studies: 6 study reads from launch to the probe,
all 502, and its first paint also answered 502. Every other in-process read
answered 200. The app logged 9 `core:data:query failed: HTTP 502` lines, all
from that card. No fix was attempted.

Candles: every card received a snapshot and none received `unavailable`. CPU is
unchanged from the earlier runs, with the same off-hours caveat. Criterion (e),
the Rita `snapshot_chart` check, is still not measured. Everything was torn down
as before.

## Fourth run (after the history, manifest and gateway fixes)

Changes under test: arts-charts `bc638da` (the card keeps the fetched history
and draws the stream's bars after it, fitting once; plugin.json drops
`core:data:read` and the `data` trait), openbq-docker `47d1bdf` (chart server
vendored from `bc638da`; the gateway admits a comma list of up to five tickers
on POST `/series` and `/arts_chart_ws`), and this repo `f48d8c66`. The setup and
method are the same as in run 3: QA identifier `…finoscheck.r20261204d`, the
package installed unchanged with its checksum asserted, and both backends
reached through the gateway via the existing Funnel on port 10000. The EURUSD
card was replaced by an **AAPL,MSFT 5m** card, and EURUSD was dropped from the
Live Grid card. Before the launch, BTC-USD, ETH-USD, AAPL and MSFT were already
on live-grid's watchlist from the FINOS run, which used the same stack. The
launch was at 21:13:59 EST on Friday (02:13:59 UTC on 5 December), so US
markets were closed and only crypto was ticking.

| | Fourth run | Third run |
|---|---|---|
| a. `/arts_chart_ws` accepts | 8, all in minute 02:14; 0 `/ta_series_ws` | 8, all in the first minute |
| b. Candle (`series`) and study (`ta_snapshot`) reads in the 180 s window | **0 and 0** | 0 and 3 (EURUSD) |
| c. Socket accepts after the first minute, 5.8 min from launch | 0; no reauthenticate, resync, `candles ended` or refusals | 0 |
| d. Client CPU, % of one core (GPU / web content / app / networking) | **78.4 (28.3 / 46.3 / 2.9 / 1.0)** | 37.5 (10.4 / 21.9 / 4.2 / 1.0) |
| Busiest containers | kdb 55%, live-grid 19%, chart server 13% | kdb 19%, live-grid 18% |

- **Start-up reads (measured).** 42 POST `/series` in minute 02:14, all 200,
  then none. In-process: exactly **2 `series` reads per card**, consistent
  with one read at start and one when the stream went live. The AAPL,MSFT card's
  reads went out as its list's first entry, AAPL 5m. There were also 8
  `ta_registry` and 10 `ta_snapshot` reads, all 200. This is no repeating
  poll. The app logged 0 `core:data:query failed` lines.
- **Multi-symbol card admitted (measured).** The chart server logged
  `POST /series?symbol=AAPL%2CMSFT&interval=5m… 200 OK` (5 times) and
  `WebSocket /arts_chart_ws?symbol=AAPL%2CMSFT&interval=5m… [accepted]`. All of
  them came from the gateway container's address. The gateway
  logs nothing per request; it logged no refusal (it logged only its 3 start-up
  lines). A ticketed probe through the gateway got `ticket 200` for
  `symbol=AAPL,MSFT`, a candles snapshot and a studies series of 1,061 points
  from 2026-11-27 09:00.
- **What the sockets send (measured, ticketed probe through the gateway).**
  Every card got a candles snapshot and a studies series with no
  `unavailable`:
  - 1m: BTC-USD 8,800 points and ETH-USD 8,799 (from 2026-11-29 00:00); AAPL
    4,026, MSFT 3,881 and TSLA 4,647 (from 2026-11-30 09:00).
  - 5m: BTC-USD and ETH-USD 2,624 (from 2026-11-26).
  - The crypto views sent about 45 candle changes in 10 s.
- **On screen (seen in screenshots, partly).** `screencapture -l` captured only
  the QA app's window, at t+80 s and t+300 s
  (`~/Developer/_builds/arts-charts-2-live-check/shots-recheck/bdobb/`).
  - All eight Art's Charts cards show `Live · stream + stream` with SMA and RSI
    values in the legend. The 1m crypto cards' last bar advanced from 21:15
    to 21:18 EST between the shots. The AAPL,MSFT card shows `AAPL,MSFT` with
    AAPL's prices (345.10, the Friday close).
  - **But no plot area is visible.** The window opened at 1,400 × 900, and at
    the seeded 10 × 14 card size the legend, series chips and footer fill each
    card. Enlarging the window by script was refused by macOS (`Access not
    allowed`, -10003), and I did not work around that. **History candles and
    study lines on the 1m and 5m cards are NOT MEASURED on screen.** The
    delivered data above is measured.
- **CPU doubled (finding).** 78.4% of one core against 37.5% in run 3, mostly
  GPU (28.3 against 10.4) and web content (46.3 against 21.9), at the same
  off-hours, with the same eight cards and method. The likely cause is that each
  card now draws its full fetched history: about 8,800 bars per 1m crypto card,
  where it previously drew only the stream's bars. That is not proven; a
  profile or a run with fewer cards would show it. kdb also ran hotter (55%).

Not covered: criterion (e), the Rita `snapshot_chart` check, which still needs
the chat UI and a model key; candles and study lines on screen (see above);
market hours. Everything was torn down afterwards.

## Fifth run (after the fit and CPU fixes)

Changes under test:
- arts-charts `4b5aa1e`: the view fits once per symbol and interval, with no
  refit on reconnect; the chart's update helper no longer deep-compares every
  held history point on each stream delta. The package checksum is
  `sha256-rV78n02W…`, as staged, not rebuilt.
- openbq-docker `defe3e3`, with the chart server vendored from it.
- This repo `4a80bcca`.

The stack, gateway, Funnel route and method are the same as in the fourth
run, with the fresh QA identifier `…finoscheck.r20261204e`. Before launch,
BTC-USD, ETH-USD, AAPL and MSFT were on live-grid's watchlist, as in the fourth
run. Window captures were taken of the QA app's window only, at its default
size of 1,400 × 900. Screenshots are in
`~/Developer/_builds/arts-charts-2-live-check/shots-recheck/bdobb5/`. The run was
at 21:41 to 21:53 EST on Friday, so markets were closed and only crypto was
ticking.

**Dashboard 1: two cards, BTC-USD 1m and BTC-USD 5m, side by side, each half
the grid width and 27 rows tall. MET, seen in screenshots** (`t+60s`, `t+300s`).
- Both cards show a plot area under the legend: candles from Nov 29 to Fri Dec 4
  filling the price pane, the SMA(20) line in blue over them, volume, and a
  full-width RSI(14) line.
- The last bar advanced between the shots: 1m from 21:42 to 21:46 EST, and 5m
  from 21:40 to 21:45. The view kept the same range, with no refit jump.
- The card expand control was not needed.

**Dashboard 2: the fourth run's eight Art's Charts cards (AAPL,MSFT 5m in
place of EURUSD) plus the three host cards.**

| | Fifth run | Fourth run | Third run |
|---|---|---|---|
| a. `/arts_chart_ws` accepts | 8, all in minute 02:47; 0 `/ta_series_ws` | 8 | 8 |
| b. Candle and study reads in the 180 s window | **0 and 0** | 0 and 0 | 0 and 3 |
| c. Socket accepts after the first minute, 6.1 min from launch | 0; no reauthenticate, resync, `candles ended` or refusals | 0 | 0 |
| d. Client CPU, % of one core (GPU / web content / app / networking) | **73.8 (25.9 / 44.2 / 2.7 / 0.9)** | 78.4 (28.3 / 46.3 / 2.9 / 1.0) | 37.5 (10.4 / 21.9 / 4.2 / 1.0) |
| Busiest containers | kdb 50%, chart server 18%, live-grid 16% | kdb 55%, live-grid 19% | kdb 19%, live-grid 18% |

- **Reads (measured).** 43 POST `/series` in minute 02:47, all 200, then
  none. In-process there were 16 `series` reads, which is 2 per card (start and
  going live), plus 8 `ta_registry` and 11 `ta_snapshot`, all 200. There was no
  repeating poll, and the app logged 0 `core:data:query failed` lines.
- **Gateway (measured).** The AAPL,MSFT card's POSTs (6, all 200) and its
  socket (accepted) reached the chart server through the gateway container. The
  gateway logs no requests; it logged no refusals. A ticketed probe through the
  gateway got `ticket 200` and full studies on every card:
  - 1m: BTC-USD 8,826 points, ETH-USD 8,827, AAPL 4,026, MSFT 3,881, TSLA 4,647.
  - 5m: BTC-USD and ETH-USD 2,629, and the AAPL,MSFT list 1,061.
- **CPU (measured).** It fell 4.6 points from the fourth run and is still about
  twice run 3. The fix removed little of the rise; most of it remains in GPU and
  web content.
- **Where the web content time goes (measured, roughly).** A 10 s `sample` of
  the QA app's WebContent process was taken right after the CPU window, not
  inside it.
  - Of the busy (non-waiting) top-of-stack samples, about 43% were
    JavaScriptCore. Much of that was allocation, garbage collection (weak-map
    and object marking) and `globalFuncCloneObject`, which is object cloning.
  - About 22% was WebCore, mostly canvas 2D drawing (`CanvasRenderingContext2D`
    draw bookkeeping, colour parsing). About 12% was WebKit IPC to the GPU
    process.
  - On the main thread, roughly 44% of samples were inside
    `RemoteLayerTreeDrawingArea::updateRendering`, that is, painting.
  - This is one short sample; it gives the proportions, not a profile.
- **What the eight-card layout shows (observation).** At the default window
  size no plot area is visible on any of the eight cards, as in the fourth
  run (`dash2/t+80s`, `dash2/t+300s`).
  - Each card shows the legend (with the large last price drawn over the OHLC
    text), the series chips, "Accepted trade coverage is incomplete", and the
    footer. The footer's `Live` text overlaps a drawing-tool button.
  - Each card has its own vertical scrollbar, so the plot sits below the visible
    part of the card. Nothing was changed.

Not covered: criterion (e), the Rita `snapshot_chart` check; market hours; the
cause of the remaining CPU, which needs a proper profile. Everything was torn
down afterwards.

## Sixth run (after the per-update work reduction)

Changes under test:
- arts-charts `61eeddd`: after the merge, a stream delta's work is proportional
  to the bars that changed. Mapped arrays and the time axis are reused, and a
  study delta no longer re-runs the price pass. The staged package's
  `plugin.json` matched this repo's fixture byte for byte (checksum
  `sha256-lGbUvTOD…`), so it was not rebuilt.
- openbq-docker `191e7a7`, with the chart server vendored from it.
- This repo `e6753893`.

The stack, gateway, Funnel route, watchlist and method are the same as in the
fifth run, with the fresh QA identifier `…finoscheck.r20261204f`. Captures are
of the QA app's window only, at 1,400 × 900. Screenshots are in
`~/Developer/_builds/arts-charts-2-live-check/shots-recheck/bdobb6/`, with
enlarged right-edge crops in `zoom/`. The run was at 22:52 to 23:05 EST on
Friday, so only crypto was ticking.

**Dashboard 2: the same eight Art's Charts cards (with AAPL,MSFT 5m) plus the
three host cards.** The CPU window was 03:53:26 to 03:56:26 UTC.

| | Sixth run | Fifth run | Fourth run | Third run |
|---|---|---|---|---|
| a. `/arts_chart_ws` accepts | 8, all in minute 03:52; 0 `/ta_series_ws` | 8 | 8 | 8 |
| b. Candle and study reads in the 180 s window | **4 POST `/series`; in-process 2 `series` and 2 `ta_snapshot`** | 0 and 0 | 0 and 0 | 0 and 3 |
| c. Reconnects | 0 reauthenticate, 0 resync, 0 `/ta_series_ws` | 0 | 0 | 0 |
| d. Client CPU, % of one core (GPU / web content / app / networking) | **80.5 (20.8 / 55.5 / 3.3 / 0.9)** | 73.8 (25.9 / 44.2 / 2.7 / 0.9) | 78.4 (28.3 / 46.3 / 2.9 / 1.0) | 37.5 (10.4 / 21.9 / 4.2 / 1.0) |
| Busiest containers | live-grid 19%, kdb 17%, gateway 11%, chart server 1% | kdb 50%, chart server 18%, live-grid 16% | kdb 55%, live-grid 19% | kdb 19%, live-grid 18% |

- **(a) and (c) PASS (measured from logs).**
- **(b) FAILS as written (measured from logs).** POSTs to `/series` per minute
  were 44 at 03:52, 3 at 03:54, 1 at 03:55 and 1 at 03:56.
  - The two in-process `series` reads were TSLA 1m and BTC-USD 1m, at
    03:54:28–29. They coincide with the chart server's stream study feeds
    re-fetching bars for the 1m symbols, and did not repeat. This looks like the
    "one more read when the stream goes live" case, but the cause is not
    confirmed.
  - The `ta_snapshot` reads were ETH-USD 1m. At 03:54:30 the chart server's
    study refresh for it got a 400 from the Yahoo history call. The API
    container logged a curl transport error (16) and a failed cookie fetch, and
    the same request returned 200 four seconds later. The failure recurred at
    03:57:31.
  - The card then polled `ta_snapshot` once a minute (03:54:34, 03:55:35,
    03:56:45, 03:57:45). This is the designed fallback, triggered by a
    transient upstream error rather than by the widget. In `dash2/t+300s` that
    card's footer reads `stream + /ta_snapshot`, and its legend shows "—" for
    SMA and RSI. The other seven cards show values.
- **(d) CPU (measured).** 80.5% is 6.7 points above the fifth run, so this
  change did not lower client CPU in this setup. GPU fell 5.1 points and web
  content rose 11.3. The gateway container used 11%, against about 1% before.
  One run each, so run-to-run noise is not known.
- **Where the web content time goes (measured, roughly).** A 10 s `sample` of
  the QA app's WebContent process was taken right after the window.
  - Of 6,460 busy top-of-stack samples, about 59% were JavaScriptCore, almost
    all garbage collection (weak-map processing, parallel weak-set sweeps,
    sparse-array marking). About 40% was kernel thread switching. WebCore,
    including canvas drawing, was about 0%, and WebKit IPC to the GPU process
    was not visible.
  - Only 39 of 3,180 main-thread samples were in `updateRendering`, against
    about 44% in the fifth run.
  - The sample appears to have landed in a garbage-collection phase, so it is
    not comparable with the fifth run's 43 / 22 / 12. It does not show where the
    window's time went.
- **Layout (observation).** As in the fifth run, no plot area is visible on any
  of the eight cards at the default size (`dash2/t+80s`, `dash2/t+300s`).

**Dashboard 1: two cards, BTC-USD 1m and BTC-USD 5m. MET, seen in screenshots**
(`t+60s`, `t+300s`, and the right-edge crops in `zoom/`).
- The history span is the same as in the fifth run: candles from Nov 29 to Fri
  Dec 4, SMA(20) in blue over them, volume, and a full-width RSI(14).
- The last bar advanced from 22:59 to 23:03 EST on 1m, and from 22:55 to 23:00
  on 5m.
- The legend shows the newest bar's study values: on 1m, SMA 44,132.67 and RSI
  47.07, then 44,103.74 and 52.08; on 5m, 43,995.61 and 49.05, then 44,001.37
  and 50.78.
- In the enlarged crops, the SMA line and the RSI line both run to the price
  axis, level with the axis labels showing those values. Neither line stops
  short of the newest bars.

**Interval toggle (1m → 5m → 1m on the first card): NOT MEASURED.** It needs
desktop control of the QA app. The access request for it got no answer, so the
card's control was not used.

Not covered: the interval toggle; criterion (e); market hours; a profile of the
CPU window. During the run, another session added a test-only commit
(`291c7e4`) on the arts-charts branch. The package under test was the one
built at `61eeddd`. Everything was torn down afterwards.

# BDOBB seventh run (small-card layout, final build), 2026-12-05

## What was tested

| Part | Version |
|---|---|
| WIDGET | 6fa21bbe. Package at `client/dist/package/arts-charts/2.0.0`, checksum `sha256-yP8LsJTbP…`. Its plugin.json is byte-identical (`cmp`) to HOST `src/lib/plugins/arts-charts-2.0.0.plugin.json` at 6b3ee19e. |
| STACK | 34ed0845, built from `git archive 34ed084`. |
| HOST | 6b3ee19e on `claude/main-arts-charts-widget`, built from `git archive 6b3ee19e`. The QA app was built debug, with identifier `…finoscheck.r20261205a`. |

All three repos were clean before the run. Afterwards, WIDGET and STACK were clean, and HOST had one untracked file that another session created at 10:41 (`docs/superpowers/evidence/2026-12-05-arts-charts-browser-mode-live-check.md`). This run wrote nothing to the repos. The app ran in WKWebView at 1,400×900. This time the window captures came out at 1× (1,400×900 px), not the 2× of earlier runs.

**Build notes**
- **Pivot Wasm artifact missing from the export.** `git archive` of HOST leaves it out because it is gitignored, so `vite build` fails with "Pivot requires wasm-bindgen 0.2.128". The build succeeded after installing wasm-bindgen-cli 0.2.128 with the pinned Rust 1.98.1 into the export's `.pivot-tools`, as the error message instructs (fetched from crates.io, kept under B). In short, a clean export of HOST does not build without this extra step.
- **pnpm skipped some build scripts.** `pnpm install --frozen-lockfile` skipped the build scripts of esbuild and es5-ext. The build was not affected.
- **Port 18091 was taken at first.** Another session's stack (`bmcheck-*`) held loopback port 18091, which the Funnel points at. I took my partial stack down and waited until that stack had gone, about 10 minutes, without touching it.
- **No pointer access.** The access request for the QA app timed out unanswered, and the macOS window resize was refused ("Access not allowed"). Items 3 and 5 and the scroll-back part of item 6 are therefore NOT MEASURED.

## Seventh run (small-card layout, final build)

| # | Assertion | Verdict | Evidence |
|---|---|---|---|
| 1 | Eight 10×14 cards at 1400×900 draw a plot, with no overlap and no card scrollbar | **PARTLY MET** | `01-eight-cards-t120.png`, `01b-zoom-card1-btc1m.png`, `01c-zoom-card6-btc5m.png` |
| 2 | 10×18 and 10×19 cards: rail clear of the status bar, status texts not overlapping | **MET** | `02-band-10x18-10x19.png`, `02-band-zoom-bottom-cards1-2.png` |
| 3 | Chips scroll sideways, RSI removable with ×, rail tooltip, warning tooltip | **NOT MEASURED** | No pointer access. The chips row does show a sideways scrollbar in every small card (seen). |
| 4 | Two large cards look as in run 5 | **MET, with D1/D2** | `04-two-large-20x27.png` |
| 5 | Resize across the threshold and back | **NOT MEASURED** | The window resize was refused. Dragging a card needs pointer access. |
| 6a | A scrolled-back card survives a chart server restart with its time range | **NOT MEASURED** | Needs pointer access to scroll. |
| 6b | A live-edge card keeps following after a 90 s outage | **MET** | `06a`–`06d` |
| 6c | One SMA and one RSI line | **MET** | Large cards: `04-two-large-20x27.png` |
| 7 | Client CPU, eight cards | **MEASURED: 78.2%** | `measure.sh` |

**Item 1, in detail**
- **Plot:** every one of the eight cards draws candles. The price plot is about 92 px tall (BTC-USD 1m card).
- **Narrow layout is active:**
  - symbol and price share the first row;
  - no change pill;
  - status bar is one row reading "Live · 1min · Extended · Rendered by TradingView". "Live" and the credit are readable in all eight cards.
- **Fixed since the earlier defect:** no text sits over buttons, and the footer no longer sits on the rail.
- **Not met:**
  - Each card still shows its own vertical scrollbar (D2).
  - The volume and RSI panes are strips about 30 px tall, mostly filled by a repeated time axis (D1).
  - The readings take two lines (D3).
  - The price-scale label partly covers a tick label ("40000"/"40K" under the last-price tag), which is normal TradingView behaviour.

**Item 4:** both large cards (BTC-USD 1m and 5m) show:
- the full chrome: change pill, full readings, chips on two rows, and "session: extended hours / 4 series · 8 tools / last bar … EST";
- candles from Nov 30 to Dec 5 filling the price pane;
- one blue SMA(20) line, volume, and a full-width RSI(14) with its 70/30 guides.

Nothing is hidden. Two exceptions: the volume and RSI value labels are clipped at the pane edge ("171.98", "0.00"), and the time axis is drawn three times (D1).

**Item 6b:**
- Before the outage, the readings showed bar 10:51 (at 10:51:47).
- With the chart server stopped from 10:51:47 to 10:53:18, all eight cards showed "Disconnected", with the status bar cut correctly ("1min · E…").
- After the restart, BTC and ETH showed bar 10:53 at +40 s and bar 10:55 at +160 s, so they follow again.
- One oddity, observation D4: during the outage the 1m readings showed bar 10:42 instead of 10:51.

**Item 7:** CPU as % of one core, 180 s window from 60 to 240 s after launch. This is the same method and duration as runs 3–6.

| Run | GPU | WebContent | app | Networking | Total |
|---|---|---|---|---|---|
| 7th (this run) | 28.1 | 44.4 | 4.6 | 1.0 | **78.2** |
| Earlier, before history was drawn | | | | | 37.5 |
| Earlier, after history was drawn | | | | | 73.8–80.5 |

During the window: 72 POST /series, 24 `arts_chart_ws`, no re-authentication, no resyncs. All requests came in the first two minutes after launch; none came in the last three minutes of the window.

## Defects (report only, no fix)

- **D1, panes squeezed in small cards.** In 10×14 cards the volume and RSI panes shrink to strips about 30 px tall. Each strip draws its own time-axis row ("Dec 2026 / Fri, Dec 4"), so the time axis appears three times and the RSI line can't be read. The lower panes' value labels are clipped. In large and 10×18/19 cards the RSI is readable, but the time axis still repeats per pane and the value labels are still clipped.
- **D2, card scrollbar.** Every Art's Charts card, small or large, shows a full-height vertical scrollbar at its right edge. I did not inspect whether it belongs to the host card body or the widget's root.
- **D3, short mode differs from the description:**
  - The readings take two lines: OHLC clipped at the card edge, then the SMA and RSI values.
  - "Accepted trade coverage is incomplete" sits on its own row above the plot, not in the status bar cut with "…".
  - No tooltip check was possible.
- **D4, readings during the outage (observation).** While disconnected, the 1m readings and header price fell back to an older bar: 10:42 and 42,384.05, against 10:51 and 42,464.67 before the outage. They recovered after the reconnect.
- **Minor.** In `06d`, two price-scale labels overlap on the BTC-USD 1m card.

## Teardown

At the end of the run:
- the app was quit;
- the `finoscheck` compose project was taken down with `down -v --remove-orphans`, and its four images removed;
- the app data in `~/Library` and the stack, target and exports were deleted.

The FINOS sixth and seventh files and shots are kept, along with this report and `shots-bdobb-seventh/`.

# BDOBB eighth run (small-card layout round 3, host frame fix), 2026-12-05

## What was tested

| Part | Version |
|---|---|
| WIDGET | c3f7499d. Package copied, not rebuilt, from `client/dist/package/arts-charts/2.0.0`. Checksum `sha256-6NYmchU4b…`. Its plugin.json is byte-identical (`cmp`) to HOST `src/lib/plugins/arts-charts-2.0.0.plugin.json` at 4430eaa9. WIDGET's working tree had another session's uncommitted server edits; they were not used. |
| STACK | 1bb3703b, built from `git archive 1bb3703`. |
| HOST | 4430eaa9, built from `git archive 4430eaa9`. The QA app was built debug, with identifier `…finoscheck.r20261205b`. |

The build steps were the same as in the seventh run: wasm-bindgen 0.2.128, installed with Rust 1.98.1 inside the export, for the gitignored pivot Wasm.

The app ran in WKWebView at 1,400×900, and captures are 1×. The access card for the QA app timed out again, so the pointer checks are NOT MEASURED.

## Eighth run (small-card layout round 3, host frame fix)

| # | Assertion | Verdict | Evidence |
|---|---|---|---|
| 1 | Eight 10×14 cards at 1400×900 | **MET, with notes** | `01-eight-cards-t120.png`, `01b-zoom-card1-btc1m.png`, `01c-zoom-card3-aapl1m.png`. Compared with seventh-run `shots-bdobb-seventh/01-eight-cards-t120.png`. |
| 2 | 10×18 and 10×19 cards | **MET, with D5** | `02-band-10x18-10x19.png`, `02-band-zoom-card1-10x18.png`, `02-band-zoom-card2-10x19.png` |
| 3 | Two large cards | **MET** | `03-two-large-20x27.png` |
| 4 | Host cards with no plugin (day chart, live quotes, live chart) | **Seen, with an observation** | `04-host-cards.png`, `04-host-zoom-daychart.png` |
| 5 | Pointer checks (RSI ×, chips scroll, rail tooltip, warning tooltip, card resize, scrolled-back view across a restart) | **NOT MEASURED** | Access card timed out. |
| 6 | 90 s outage with eight cards | **MET (recovery and following); re-enlarging NOT MEASURED** | `06a`–`06d` |
| 7 | CPU, eight cards | **MEASURED: 59.3%** | `measure.sh` |

**Item 1, against seventh-run shot 01**
- **Scrollbars:** none anywhere in any card: card body, chips row and rail. The seventh run had a full-height card scrollbar and a visible chips bar and rail bar.
- **Panes:** every card draws the price pane only, with one time axis at the bottom. Volume and RSI are hidden in all eight cards.
  - Nothing in view says which panes are hidden.
  - The Volume and RSI chips are presumably in the off-screen part of the sideways-scrolling chips row. Only "Candlestick" and "SMA(20)" are visible, and I could not scroll the row without the pointer.
- **Heights:** the price plot is about 197 px tall (BTC-USD 1m card); the study panes are 0 px (hidden).
  - Hiding both panes is a question for the implementer, not a confirmed defect: about 197 px of plot looks like enough room for two panes of about 40 px.
- **Readings:** one line. In a 330 px card the line ends at the OHLC values ("… H 42,377.90 L"), so the SMA and RSI values that follow OHLC are never visible.
- **Status bar:** one row reading "Live · Accepted trade co… · Rendered by TradingView". The warning is red and cut with "…".
- **Overlaps:** no text sits over other text. Only TradingView's usual behaviour remains: the last-price tag covers a tick label (e.g. "344.00"), and the top tick ("364.00") is clipped at the pane top.

**Item 2:** both the 10×18 and 10×19 cards show:
- price, volume (about 40 px) and RSI (about 35 px), with one time axis at the bottom;
- no scrollbar;
- the rail ending above the status bar, and status texts that don't overlap.

Defect D5 appears here.

**Item 3:** the large cards (BTC-USD 1m and 5m, 20×27) look as in the seventh run's item 4:
- full chrome, candles from Nov 30 to Dec 5;
- one blue SMA(20) line and one green RSI(14) line with its 70/30 guides;
- each pane has its own time axis (expected).

The card-body scrollbar is gone. The volume and RSI value labels are still clipped at the pane edge ("98.08", "0.00").

**Item 4:** all three host cards fill their cards and nothing is collapsed. Observation:
- The Day Chart's tile strip shows a horizontal scrollbar and a vertical one, although the visible tile looks complete.
- The Live quotes table shows a horizontal scrollbar for its wider columns.
- The Live Chart shows none.

There is no earlier capture of these cards to compare against, so I can't say whether the bars are new. The Day Chart's ETH-USD tile draws no line; its footer reports "1 partial/error", which is data, not layout.

**Item 6:**
- Before the outage the readings showed bar 11:38 (at 11:38:21).
- With the chart server stopped from 11:38:21 to 11:39:51, all eight cards showed "Disconnected", with the status bar cut ("1min · Exte…").
- After the restart, BTC and ETH showed bar 11:40 at +40 s and bar 11:42 at +160 s.
- All eight cards had their RSI pane hidden, and all recovered.
- I could not check whether RSI comes back when a card is enlarged after the outage (needs a resize).
- The 1m readings again fell back during the outage, from bar 11:38 to 11:32 (D4, still present).

One SMA and one RSI line: seen in the large cards (item 3).

**Item 7:** CPU as % of one core, 180 s window from 60 to 240 s after launch, same method as before.

| Run | GPU | WebContent | app | Networking | Total |
|---|---|---|---|---|---|
| 8th (this run) | 19.8 | 34.8 | 3.8 | 0.8 | **59.3** |
| 7th | 28.1 | 44.4 | 4.6 | 1.0 | 78.2 |
| Earlier, before history was drawn | | | | | 37.5 |
| Earlier, after history was drawn | | | | | 73.8–80.5 |

The request pattern changed too: 42 POST /series in the launch minute, then 3 a minute. In the seventh run there were 72 in the window.

## Defects and observations (report only, no fix)

- **D4 (still present):** while disconnected, the 1m readings and header price fall back to a bar about six minutes older. They recover after the reconnect.
- **D5 (new):** in 10×18 and 10×19 cards, the volume pane's last-value tag ("162.24", "3.05K") is covered by the RSI pane's "100.00" axis label at the pane boundary. The tag also uses different units from its axis ("10B", "4B"); that is the units defect already recorded in FINOS.
- **Observation, item 1:** in 10×14 cards both study panes are hidden even though the price plot gets about 197 px, and nothing visible says so. In narrow cards the SMA and RSI readings fall past the card edge.
- **Observation, item 4:** the Day Chart shows scrollbars inside its tile strip.

## Teardown

At the end of the run:
- the app was quit;
- the `finoscheck` compose project was taken down with `down -v --remove-orphans`, and its four images removed;
- the app data in `~/Library` and the stack, target, package copy and exports were deleted.

Kept: this report, `shots-bdobb-eighth/`, the seventh-run report and shots, and the FINOS files.

# BDOBB ninth run (small-card layout, three panes), 2026-12-05

## What was tested

| Part | Version |
|---|---|
| WIDGET | 37569174. Package copied, not rebuilt. Checksum `sha256-M7cmQ17TW…`. Its plugin.json is byte-identical (`cmp`) to HOST `src/lib/plugins/arts-charts-2.0.0.plugin.json` at 9a6ed401. WIDGET's working tree still has another session's three uncommitted server edits; they were not used. |
| STACK | 0e94e6da, built from `git archive 0e94e6d`. |
| HOST | 9a6ed401, built from `git archive 9a6ed401`. The QA app was built debug, with identifier `…finoscheck.r20261205c`. |

The build steps were the same as before (wasm-bindgen 0.2.128 inside the export).

The app ran in WKWebView at 1,400×900, and captures are 1×. The access card for the QA app timed out again, so the pointer checks are NOT MEASURED.

## Ninth run (small-card layout, three panes)

| # | Assertion | Verdict | Evidence |
|---|---|---|---|
| 1 | Eight 10×14 cards at 1400×900 | **MET, with D6** | `01-eight-cards-t120.png`, `01b-zoom-card1-btc1m.png`, `01c-zoom-card2-eth1m.png`. Compared with `shots-bdobb-eighth/01-eight-cards-t120.png`. |
| 2 | 10×18 and 10×19 cards | **NOT MET: D5 still present in 2 of 4 cards** | `02-band-10x18-10x19.png`, `02-band-zoom-card1-10x18.png` |
| 3 | Two large cards | **MET, with notes** | `03-two-large-20x27.png` |
| 4 | Mid-size card, 16×24 (about 525 px wide) | **MET** | `04-mid-16x24.png` |
| 5 | Pointer checks (shrink and grow a card, RSI ×, warning hover, scrolled-back view across a restart) | **NOT MEASURED** | Access card timed out. |
| 6 | 90 s outage with eight cards | **MET** | `06a`–`06d` |
| 7 | CPU, eight cards | **MEASURED: 71.3%** | `measure.sh` |

**Item 1**
- **Panes:** every card now draws price, volume and RSI, with one time axis at the bottom. In the eighth run the cards drew price only.
- **Heights (BTC-USD 1m):** price about 120 px, volume about 35 px, RSI about 40 px (expected about 115 / 40 / 40).
- **RSI readability:** RSI is readable at 40 px. The line is visible and the last-value tag is present ("50.50"). Its scale numbers are not drawn.
- **Scrollbars:** none.
- **Readings and status bar:** one-line readings, one-row status bar.
- **Labels across panes:** no label of one pane is drawn over another pane's label or tag.
- **Labels within a pane:**
  - The volume pane's last-value tag is cut in half at the pane's lower edge, so the value can't be read (D6).
  - In the price pane, the blue SMA tag half covers the last-price tag. In `06d` (ETH 5m) the last-price tag "1.348K" also runs into the "1.4K" tick label.

**Item 2**
- **Panes:** three panes and one time axis in all four cards.
- **D5 still present:** in the 10×18 BTC-USD card and the 10×19 ETH-USD card, the RSI "100.00" label is drawn over the clipped volume tag ("822.33", "8.29K").
- **Missing tick labels:**
  - The AAPL and MSFT cards show no RSI scale numbers at all.
  - BTC and ETH show only "100.00", and no card shows RSI "0.00".
  - Volume shows only its top tick ("10B", "4B", "10M").
  - The first and last time-axis labels are cut at the edges ("…2026", "Sat, Dec").

**Item 3:** the large cards (20×27) look as in the eighth run, with an axis on each pane, one SMA line and one RSI line. Edge tick labels:
- RSI "0.00" has disappeared.
- RSI "100.00" is still drawn, half clipped at the pane top, with the value tag over its lower half. The 5m card shows no RSI scale numbers at all.
- Volume now shows a "10B" top tick.

Information lost: the RSI scale. The value tag and the 70/30 guides remain, but the guides are unlabeled. The volume value can't be read in large cards either (D6).

**Item 4:** the mid-size card (16×24, about 525 px wide):
- one shared time axis at the bottom;
- readable panes: price about 290 px, volume about 45 px, RSI about 45 px;
- all four chips visible, readings on one line plus the change line, coverage note in its own row above the plot, one-row status bar.

The volume tag is clipped (D6), with the RSI "100.00" directly beneath it.

**Item 6:**
- Before the outage the readings showed bar 12:20.
- With the chart server stopped from 12:20:03 to 12:21:34, all eight cards showed "Disconnected".
- After the restart they showed bar 12:22 at +40 s and bar 12:24 at +160 s.
- All eight cards kept three panes with one axis.
- One SMA and one RSI line.
- D4 is still present: during the outage the 1m readings showed bar 12:09.

**Item 7:** CPU as % of one core, 180 s window from 60 to 240 s after launch, same method. All three panes were drawn this time.

| Run | GPU | WebContent | app | Networking | Total |
|---|---|---|---|---|---|
| 9th (this run) | 25.8 | 41.1 | 3.7 | 0.8 | **71.3** |
| 8th (price pane only) | | | | | 59.3 |
| 7th | | | | | 78.2 |
| Earlier, before history was drawn | | | | | 37.5 |
| Earlier, after history was drawn | | | | | 73.8–80.5 |

Requests: 42 POST /series in the launch minute, then none in the window.

## Defects (report only, no fix)

- **D4 (still present):** while disconnected, the 1m readings and header price fall back to an older bar (12:20 to 12:09). They recover after the reconnect.
- **D5 (still present):** in the 10×18 and 10×19 cards, the RSI "100.00" tick is drawn over the volume pane's last-value tag. The new "labels that don't fit are not drawn" rule doesn't seem to cover the RSI top tick: in large cards it is drawn half clipped, under its own value tag.
- **D6 (present since the seventh run, now in every size):** the volume pane's last-value tag is cut in half at the pane's lower edge, so the volume value can't be read. Seen in small, 10×18/19, mid and large cards.
- **Observation, lost labels:** RSI "0.00" is no longer drawn in any card, and small cards show no RSI scale at all.
- **Observation, stacked tags:** in the price pane the SMA tag covers the last-price tag. This is TradingView stacking, seen in earlier runs too.

## Teardown

At the end of the run:
- the app was quit;
- the `finoscheck` compose project was taken down with `down -v --remove-orphans`, and its four images removed;
- the app data in `~/Library` and the stack, target, package copy and exports were deleted.

Kept: this report, `shots-bdobb-ninth/`, the earlier BDOBB and FINOS reports and shots.

# BDOBB tenth run (48 px study panes, whole labels), 2026-12-05

## What was tested

| Part | Version |
|---|---|
| WIDGET | 50c1788b. Package copied, not rebuilt. Checksum `sha256-MsSWzeOX7…`. Its plugin.json is byte-identical (`cmp`) to HOST `src/lib/plugins/arts-charts-2.0.0.plugin.json` at 694bb1a3. WIDGET's working tree had another session's uncommitted server edits; they were not used. |
| STACK | 7b90334a, built from `git archive 7b90334`. |
| HOST | 694bb1a3, built from `git archive 694bb1a3`. The QA app was built debug, with identifier `…finoscheck.r20261205d`. |

The build steps were the same as before (wasm-bindgen 0.2.128 inside the export).

The app ran in WKWebView at 1,400×900. Captures are 1× (1 capture px = 1 CSS px), and the zoomed images are 4× enlargements of those captures. Measurements were taken from the pixel rows of the 1× capture. The outage and pointer checks were skipped, as the brief asked.

## Tenth run (48 px study panes, whole labels)

| # | Assertion | Verdict | Evidence |
|---|---|---|---|
| 1 | Eight 10×14 cards: panes drawn, heights | **MET: all eight draw price, volume and RSI.** Panel area about 224 px. Direct `.chart-panels` read NOT MEASURED. | `01-eight-cards-t120.png`, `01b-zoom4x-card1-btc1m-panes.png` |
| 2 | Labels in the eight cards | **MET** | `01b-…`, `01c-zoom4x-card4-msft1m-panes.png` |
| 3 | 10×18 and 10×19 cards | **MET, with a note** | `02-band-10x18-10x19.png` (t+60 s), `02b-band-t150-recheck.png`, `02-band-zoom4x-btc-10x18.png`, `02-band-zoom4x-aapl-10x18.png` |
| 4 | Two large cards | **1m MET; 5m NOT MET** | `04-two-large-20x27.png`, `04-zoom4x-large1m-label-column.png`, `04-zoom4x-large5m-label-column.png` |
| 5 | Volume and RSI readable at the small size | **Yes, with a caveat for thin-volume symbols** | `01b-…`, `01c-…` |
| 6 | CPU, eight cards | **MEASURED: 71.7%** | `measure.sh` |

**Item 1, panes per card:** all eight cards draw price, volume and RSI: BTC-USD 1m, ETH-USD 1m, AAPL 1m, MSFT 1m, TSLA 1m, BTC-USD 5m, ETH-USD 5m and AAPL,MSFT 5m.

**Item 1, heights:** measured in the BTC-USD 1m card, in 1× capture rows.

| Part | Rows | Height | How it was found |
|---|---|---|---|
| Plot top border | y 238 | | |
| Price pane | y 238–338 | about 101 px | Seen. |
| Price/volume separator | y 339–340 | 2 px | Seen. |
| Volume pane | y 341 to about 387 | about 47 px | Lower boundary inferred (see below). |
| RSI pane | about y 388–437 | about 49 px | |
| Time axis | y 437 to about 462 | about 25 px | Axis text in rows 447–455. |
| Whole panel area (plot top to time-axis bottom) | y 238 to about 462 | **about 224 px** | |

- **The inferred boundary:** no separator line is visible between volume and RSI. I placed it at the bottom of the volume tag, which is drawn whole (rows 367–387). The RSI 70/30 guides at rows 405 and 418 put RSI 100 at about row 395 and RSI 0 at about row 428, which fits a pane from about 388 to 437.
- **MSFT 1m card:** same plot top (238) and the same bottom border (437–441).
- **Margin:** about 224 px is 4 px above the 220 px rule.
- **Direct read of `.chart-panels`:** NOT MEASURED. There was no read-only path: no pointer or accessibility access, and System Events was refused earlier.

**Item 2:** checked in BTC 1m and MSFT 1m at 4×.
- In every card the volume last-value tag is whole ("26.47", "226.43", "2", "1", "49", "526.81", "4.09K", "2"), and so is the RSI tag.
- The RSI "100.00" and "0.00" ticks sit about 4–5 px clear of the volume and RSI tags; no label of one pane touches another pane's label.
- Within the price pane, the SMA tag still half covers the last-price tag in some cards (AAPL 1m, BTC 5m). That is TradingView stacking, as before.

**Item 3:**
- All four cards draw three panes, and all tags are whole ("107.95", "1.04K", "2", "1"; "58.98", "52.57", "40.32", "44.48").
- D5 is gone: where "100.00" is drawn (ETH 10×19, MSFT 10×19), it sits clear below the volume tag.
- Notes:
  - At t+60 s the AAPL 5m 10×18 card had an empty RSI pane (grid only). By t+150 s it showed the RSI line and "40.32", so it was a late load.
  - BTC 10×18 shows only a "0" RSI tick, without decimals; AAPL shows no RSI scale numbers.
  - The time axis's last label is cut at the right edge ("19:(").

**Item 4:**
- **1m card:** RSI "100.00" and "0.00" are whole, the volume tag ("58.9") is whole, and everything else is as before.
- **5m card:** no "100.00" or "0.00" is drawn. A middle tick ("50.00") is half hidden behind the RSI tag "64.55". The volume tag ("745.18") is whole. In the price pane a green last-price tag sits half hidden behind the SMA tag.

**Item 5:** at about 47–49 px both studies read.
- **Volume:** for BTC and ETH the bars are distinguishable; the build-up on Dec 4 is clear. For AAPL, MSFT and TSLA (market closed, thin data) volume is a flat floor line with a few spikes, so there is little to read.
- **RSI:** the line visibly moves between its dotted 70/30 guides in every card.

**Item 6:** CPU as % of one core, 180 s window from 60 to 240 s after launch, same method.

| Run | GPU | WebContent | app | Networking | Total |
|---|---|---|---|---|---|
| 10th (this run, three panes) | 26.1 | 41.5 | 3.4 | 0.8 | **71.7** |
| 9th | | | | | 71.3 |
| 8th (price pane only) | | | | | 59.3 |
| 7th | | | | | 78.2 |
| Earlier, before history was drawn | | | | | 37.5 |
| Earlier, after history was drawn | | | | | 73.8–80.5 |

Requests: 42 POST /series in the launch minute, then about 2 a minute.

## Defects and observations (report only, no fix)

- **D7 (new):** in the large 5m card the RSI scale shows no "100.00" or "0.00", and its middle tick is half covered by the RSI value tag. This is a tick-over-tag overlap inside one pane. The 1m card beside it is correct.
- **Observation:** the RSI scale format and presence vary between cards: "100.00"/"0.00" in some, a lone "0" in BTC 10×18, nothing in AAPL.
- **Observation:** one card's RSI arrived after 60 s (AAPL 5m, 10×18).
- **Observation:** the panel area of about 224 px leaves 4 px over the 220 px rule.

## Teardown

At the end of the run:
- the app was quit;
- the `finoscheck` compose project was taken down with `down -v --remove-orphans`, and its four images removed;
- the app data in `~/Library` and the stack, target, package copy and exports were deleted.

Kept: this report, `shots-bdobb-tenth/`, the earlier BDOBB and FINOS reports and shots.

# BDOBB eleventh run, 2026-12-05

Heads: WIDGET 29096e4, STACK 025d6b85, HOST e8649df3.
- HOST's branch tip was still e8649df3, so the build is from that commit (via `git archive`).
- HOST's working tree had one modified file from another session (`docs/superpowers/evidence/2026-12-05-arts-charts-browser-mode-live-check.md`). It is not part of the export, and I did not touch it.
- The widget package was built at 16:07:44, after 29096e4. Its plugin.json is byte-identical to HOST's copy at e8649df3.
- The QA app is `com.artcashin.bdobb.qa.finoscheck.r20261205f` ("BDOBB QA Finos Check"), a debug build.
- The stack is the `finoscheck` project, exported from 025d6b85, with loopback ports only. The gateway was reached through the existing Funnel.
- Every card was freshly seeded into a new app-data folder.

Shots are in `shots-bdobb-eleventh/`. They are window captures only.

## Access

I requested access to the QA app once, after it was built and running. The request timed out with no answer. The tool's answer said not to request again until the user replies in chat, so I did not make the second request the brief allowed. That leaves every pointer item NOT MEASURED.

## Results

**B1: PASS.** One seeded default card (AAPL, 1d, `sma:period=20,rsi:period=14`) draws candles, SMA(20), volume and RSI(14). It shows "Live", "stream + stream" and "4 series · 8 tools". Shot: `B1-default-card.png`.
- Note: in BDOBB each of the three panes has its own time axis, so there are three. In FINOS the default card has one time axis under the last pane. This is visible in `B1-default-card.png` and `B7-one-card.png`.

**B2: NOT MEASURED.** No access.

**B3: NOT MEASURED.** No access.

**B4: NOT MEASURED.** No access.

**B5: NOT MEASURED.** No access.

**B6 (a), (b), (c): NOT MEASURED.** No access.

**B7: MEASURED.** I used the earlier runs' measure.sh: CPU seconds of the app's own processes (the app plus its WebKit processes) over 180 s, starting 60 s after launch, as percent of one core.

| Cards | App processes total | WebContent | GPU | App | Networking |
|---|---|---|---|---|---|
| 1 default card (AAPL 1d) | 0.5% | 0.3% | 0.1% | 0.2% | 0.0% |
| 8 cards at 10x14 (AAPL, MSFT, TSLA, BTC-USD, ETH-USD, AAPL, MSFT, TSLA; 1d) | 18.4% | 10.0% | 6.8% | 1.2% | 0.3% |

- One-card container CPU: live-grid 6.0%, kdb 1.1%, api 0.3%, arts-charts 0.2%, gateway 0.0%.
- Eight-card container CPU: live-grid 14.0%, kdb 17.7%, arts-charts 6.5%, gateway 0.7%, api 0.4%.
- All eight cards drew and showed "Live". Shots: `B7-one-card.png`, `B7-eight-cards.png`.
- It is Saturday, so AAPL had no new ticks. The single-card figure is an idle US-equity card. The eight-card set includes two crypto cards, which do tick.
- The live-grid log has no line containing "lease" for the eight-card window, so I could not confirm the lease from the logs.

## Defects

None measured. The three time axes in B1 are a difference from FINOS and from the B4 expectation ("one time axis"). B4 itself was not measured.

## Teardown

- The app has quit, and the stack is down with its volumes removed.
- The four images, the app's data folders and all build folders are removed.
- WIDGET and STACK are clean at their heads.
- HOST's branch moved to d678698e during the run, and HOST has two modified files from another session. I made no writes to HOST, and this build is from e8649df3.
- The Funnel still points at port 18091.
