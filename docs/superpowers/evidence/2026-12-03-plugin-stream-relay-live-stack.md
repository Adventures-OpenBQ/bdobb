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
