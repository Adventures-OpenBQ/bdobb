# Art's Charts 2.0.0: FINOS Workspace live check (plan Task 9)

Date: 2026-12-04 (measured 01:20 to 01:40 UTC on 2026-12-05, Friday evening EST).
Result: **plugin_check reports ok, and the card streams through FINOS's relay for
5.5 minutes with no reconnect. But the card does not draw its history**: the plot
shows only the newest candle at its right edge and no study lines, although the
legend shows live SMA and RSI values and the card received 8,748 bars.

## Commits under test

FINOS Workspace `688a52d` (exported with `git archive` from the reference checkout,
which was left untouched), arts-charts `4f5a03f` (2.0.0 package from
`client/dist/package/arts-charts/2.0.0/`), and openbq-docker `568ea24` (chart server).
All three trees were clean before and after.

## Setup

FINOS ran from its own root `docker-compose.yml` with one override file:
mysql, valkey, init, api, worker and web, with the AI copilot off. The API image was
built for linux/arm64. The web image would not build for linux/arm64 (vite-plugin-pwa
fails with `ENOENT /app/dist/sw.js`), so it was built for FINOS's default
linux/amd64. Neither image is published on Docker Hub (`finos/workspace-backend`,
`finos/workspace-web`: pull access denied).

The package's six files were placed unchanged in the mounted `WIDGET_PLUGINS_DIR`,
and pinned with `WIDGET_PLUGINS_PINS` plus `WIDGET_PLUGINS_REQUIRE_PINS=true`. The
admin CLI then reported: rescan `discovered, pinned`; approve `arts-charts 2.0.0
approved and active`; enable `enabled in 1 organizations`; grant to the admin's role.

The chart server ran as in run 3 (openbq-api, kdb, live-grid, arts-charts) but
without the funnel gateway, with login on (Basic), on `127.0.0.1:28000`. It was added
in FINOS as an ordinary API connection addressed directly, with the Basic pair
stored as an `Authorization` header. BTC-USD and AAPL were subscribed on live-grid's
watchlist (`POST /api/subscriptions`), because live-grid starts feeds only for
leased symbols.

FINOS's web UI was driven by headless Chromium (Playwright from this repo's
`node_modules`, nothing installed), signed in as an admin account created for this run.

## What was asserted and how it was observed

1. **plugin_check reports ok: MET, measured.** Run from the FINOS `688a52d` tree on
   python 3.12 with its pinned deps, as the widget's CI does. Output:
   `arts-charts@2.0.0, files 6, digest sha256-8YAQKTToogEg4zGa_pB8ax31LwzVqvQocgxZkJyS2GY`,
   then `ok: the server would offer this version for approval`.

2. **The card shows candles and studies: NOT MET, seen in screenshots.** "Art's
   Charts (Direct)" was added from FINOS's widget menu, and the card was set to
   BTC-USD 1m in its toolbar. The plugin frame renders: legend (OHLC, SMA(20),
   RSI(14)), series chips, drawing tools, price, volume and RSI panes with last-value
   labels, and a footer reading `Live · stream + stream`. But each pane draws only
   the newest bar at its right edge. The rest of the plot is empty: hovering
   anywhere in it shows the last bar's time, and wheel-zooming at the edge shows a
   single candle. No SMA or RSI line is drawn. A fresh page load shows the same.
   The data reached the card: every POST /series in the chart server log returned
   200, with bars from 2026-11-29 (8,748 rows at 1m), and the studies series held
   7,284 points over the relay. Screenshots: `06-BTC-USD-1m-t+1m`,
   `07-BTC-USD-1m-t+5.5m`, `08-fresh-load`, `09-hover-left`,
   `10-wheel-zoom-right-edge`.

3. **The card stays live for several minutes: MET, measured and seen.** These are
   the browser's own relay frames over 330 s, after the toolbar change to BTC-USD
   1m: 2 candle snapshots, 1,567 candle changes, 2 studies series and 71 studies
   deltas. The legend's last bar moved from 20:30 to 20:35 EST between the two
   screenshots, and SMA/RSI changed (44,278.22/42.27 to 44,051.70/49.78). There
   were 3 socket opens, all in the first 7 s: the default AAPL 1d view, then
   BTC-USD 1d and BTC-USD 1m as the two toolbar fields were committed. There were
   2 closes, both from those changes, and no reconnect afterwards. The chart
   server log agrees: 3 `arts_chart_ws` accepts in the window. FINOS closed nothing
   within 5.5 minutes.

## Findings

- **History not drawn (assertion 2).** The cause was not found, and nothing was
  patched. The data arrives, so the fault is in the renderer's view or series
  setup, not in transport. Likely places in arts-charts `4f5a03f`:
  - the one-time seed of the visible range,
    `client/src/components/renderers/ArtsChartsRenderer.tsx:2227-2258`;
  - the shared whitespace "spine",
    `client/src/components/renderers/ArtsChartsRenderer.tsx:1326` and `:1779-1787`.

  The card shows "Accepted trade coverage is incomplete" (`:674`). The BDOBB check
  did not take card screenshots, so whether BDOBB draws the same way is unknown.
- **AAPL 1d fails upstream (openbq-docker).** The card's default view, AAPL 1d,
  shows a raw JSON error. openbq-api's yfinance historical endpoint returns 500
  because Yahoo returned a daily row with `close` None
  (`1 validation error for HistoricalData / close / Input should be a valid number`).
  The chart server passes this on as 502. The card shows the error body as text
  rather than a readable message.
- **FINOS web image does not build on linux/arm64** (vite-plugin-pwa, `sw.js`).
- An inline-script CSP violation (`script-src 'sha256-o3J6...' blob:`) is logged on
  every load. Which frame it comes from was not found. FINOS's own `ws-canary.invalid`
  CSP probes are expected.

## Not covered

- BTC-USD 5m and AAPL 1m were checked only at API level through FINOS's proxy and
  relay (5m studies 2,609 points; AAPL 1m 4,026), not on screen.
- FINOS's agent and agent-mcp services were not started.
- Only one card and one signed-in user; no multi-card or long (over 10 minute) run.
- Measured after US market close; only crypto was ticking.

## Second run (after the history, manifest and gateway fixes)

Changes under test: arts-charts `bc638da` (the card keeps the fetched history
and draws the stream's bars after it; plugin.json no longer declares
`core:data:read` or a `data` trait), openbq-docker `47d1bdf` (chart server
vendored from `bc638da`), this repo `f48d8c66`. The method is the same as the
first run: FINOS `688a52d` from its own compose (API image arm64, web image
amd64), the package unchanged in `WIDGET_PLUGINS_DIR`, pinned, approved,
enabled and granted, and the chart server added as a direct connection with a
Basic `Authorization` header. The chart server ran in the same stack as the
BDOBB fourth run (gateway present but not used by FINOS). Measured 02:00 to
02:15 UTC on 5 December (Friday evening EST); only crypto was ticking.
Screenshots: `~/Developer/_builds/arts-charts-2-live-check/shots-recheck/finos/`.

1. **plugin_check reports ok: MET, measured.** `arts-charts@2.0.0, files 6,
   checksum sha256-O789aSqJVSuQqErBsQU-2K6pLqQKg5TKsDga6MLj-vU, digest
   sha256-YyLp3g1tu6fYsnt5N7wA4UNY2VhOAGSy6_D_-Ftxfpk`, then `ok: the server would
   offer this version for approval`. The digest is new because plugin.json
   changed; FINOS listed the version as `active … pinned`.
2. **BTC-USD 1m card draws history, SMA and RSI: MET, seen in screenshots.**
   - At t+1 min (`02-BTC-USD-1m-t+1m`) the price pane is filled with candles
     from Sun Nov 29 to Fri Dec 4, with volume and a full RSI line below.
     The time axis labels run `Sun, Nov 29 … Fri, Dec 4 12:00`, so the visible
     range spans the whole fetch: about six days, roughly 8,700 one-minute
     bars (the chart server returned 8,748 bars from 2026-11-29 00:00 in the
     first run). Hovering at the left and right edges read bars at 20:41 and
     21:09 (times only, no dates).
   - The SMA line is drawn over the candles: zoomed in
     (`05-BTC-USD-1m-zoomed-last-hour`), the blue SMA follows them, and the
     legend at a past bar (Fri Dec 4 05:47) reads SMA(20) 51,443.02 and
     RSI(14) 50.74.
   - The last bar advanced: 21:05 EST at t+1 min, 21:09 at t+5.5 min
     (`03-BTC-USD-1m-t+5.5m`).
   - One blemish: at t+1 min the legend showed `SMA(20) —` and `RSI(14) —` for
     the newest bar; by t+5.5 min both had values (43,482.24 and 49.92). The
     studies for the stream's newest bar arrive a little later than the
     candle. This is not a failure.
3. **Live for several minutes: MET, measured.** Browser relay frames over 330 s:
   2 candle snapshots, 1,511 candle changes, 2 studies series, 73 studies
   deltas. There were 3 socket opens in the first 7 s, for the default AAPL 1d
   view and then BTC-USD 1d and 1m as the two toolbar fields were committed.
   Both closes came from those changes. No reconnect afterwards.
4. **Two-symbol card (BTC-USD,ETH-USD at 5m): draws one symbol, seen in a
   screenshot** (`07-BTC-USD,ETH-USD-5m-card`). The card draws a full 5m
   history with SMA and RSI, but only for BTC-USD (prices around 44,700);
   ETH-USD is not drawn. This is the designed behaviour, not a defect: a list's
   first entry is the card's symbol, and the other entries are drawn only by a
   series that names `list:2` (spec 2026-11-13 §2;
   `client/src/lib/chart/series.ts:60`,
   `client/src/components/renderers/ArtsChartsRenderer.tsx:533`). The card's
   own reads went out as `symbol=BTC-USD`, while its socket and plain POSTs
   carried the list, and the chart server accepted them.
5. **Default new card (AAPL 1d): renders, seen in a screenshot**
   (`01-default-card-AAPL-1d`). FINOS no longer covers the card with an error.
   The plugin frame shows its full chrome and a single bar dated Sat Dec 5
   (O=H=L=C 345.10, volume 1) from the stream, with the footer `Live · stream +
   /ta_snapshot`. There is no history and no error text, only "Accepted trade
   coverage is incomplete". openbq-api still answers 500 for that Yahoo row (5
   `validation error for HistoricalData` lines). The chart server logged 4 POST
   `/series` answered 502, 2 answered 200 and 1 socket accept; the Yahoo defect
   was not touched. The card therefore gives no sign that its history failed.

Not covered: AAPL 1m and ETH-USD on screen; multiple users; runs over 10
minutes; market hours. FINOS was torn down after this run (containers,
volumes, network, both images).

## Third run (final build)

Changes under test: arts-charts `a378c0b`, whose package is the staged 2.0.0
(checksum `sha256-rV78n02W…`, not rebuilt). The widget code equals the BDOBB
fifth run's, plus a test-config-only commit. Also under test: openbq-docker
`5aa594f` (chart server vendored from it) and this repo `72ff3756`.

The method is the same as the earlier FINOS runs:
- FINOS `688a52d` ran from its own compose (API image arm64, web image amd64),
  with the agent services off.
- The package sat unchanged in `WIDGET_PLUGINS_DIR`. It was pinned, approved,
  enabled and granted.
- The chart server ran without the gateway, with login on, on its loopback
  port. It was added as a direct connection with a Basic `Authorization`
  header.
- BTC-USD and ETH-USD were on live-grid's watchlist.
- Headless Chromium came from this repo's Playwright install, with a
  1,600 × 1,000 viewport.

The run was 04:45 to 04:55 UTC on 5 December (Friday 23:45 EST), so only crypto
was ticking. Screenshots are in
`~/Developer/_builds/arts-charts-2-live-check/shots-final/`.

1. **plugin_check reports ok: MET, measured.** `arts-charts@2.0.0, files 6,
   checksum sha256-rV78n02W3Y_qXd2iMCiI5mjersF34SYSdM5sd9lt3xU, digest
   sha256-Lx8PVOEYhIk4I-qVWjzQf9LouqySDYHwaeYYcISD6Mg`, then `ok: the server
   would offer this version for approval`. FINOS approved, enabled and granted
   that digest.
2. **BTC-USD 1m with SMA and RSI, live for 5 minutes: MET, seen and
   measured.**
   - At t+1 min and t+5 min (`02`, `03`) the plot shows the whole fetch, fitted:
     candles from Sun Nov 29 to Fri Dec 4 23:00, volume, and a full-width RSI.
     The SMA line runs over the candles.
   - The last bar advanced from 23:46 to 23:50 EST. The newest bar's SMA and
     RSI are in the legend both times (44,603.06 / 52.17, then
     44,481.77 / 40.19).
   - Browser relay frames over 300 s: 2 candle snapshots, 1,396 candle changes,
     2 studies series and 65 studies deltas.
   - There were 3 socket opens, all within 10 s of the card being added: the
     default AAPL 1d view, then BTC-USD 1d and BTC-USD 1m as the toolbar fields
     were committed. There were 2 closes, both from those changes. No reconnect
     followed. The chart server logged no `arts_chart_ws` accepts between 04:46
     and 04:49.
3. **Interval switch 1m → 5m → 1m: MET, seen in screenshots** (`04`, `05`).
   Each was taken 30 s after the change.
   - At 5m the footer reads `5min · Extended` and the legend `5m @ 23:50`. The
     candles are visibly coarser and the RSI smoother.
   - Back at 1m the footer reads `1min · Extended` and the legend `1m @ 23:51`.
   - Both views have the full history from Sun Nov 29 to Fri Dec 4, with SMA,
     RSI and the newest values in the legend. There is no empty plot, and no
     bars of the other interval are visible.
   - The view was fitted to the new history each time.
   - Each change opened exactly one socket and closed the previous one.
4. **Reconnect keeps the view: NOT MET as written. There is no refit, but the
   range moves. Seen in screenshots, twice.**
   - The reconnect was forced by restarting the chart server container
     (`docker restart`). FINOS's API and relay were not touched, nor was the
     page.
   - The footer went `Disconnected` and returned to `Live` about 3 s later. The
     browser logged one failed open (502 from FINOS's relay) and then a
     successful one.
   - Zoomed by wheel (`06`), the view spanned about Wed Dec 2 08:00 to Fri Dec 4
     16:45, ending about 7 hours before the newest bar.
   - After the reconnect (`07`) the zoom width was the same, about 57 hours,
     with no fit to the whole history. But the window had moved right by about
     7 hours and now ended at the newest bar (23:51).
   - A repeat on a fresh page load (`10`, `11`) gave the same result.
   - The user's zoom level survives a reconnect, but a view scrolled back from
     the newest bar does not. The fit itself is not re-run: the seed effect is
     guarded (`client/src/components/renderers/ArtsChartsRenderer.tsx:2248-2268`).
     What moves the window was not found. A likely place is how the
     reconnect's candle snapshot replaces the series data and the time scale's
     offset from the last bar. Nothing was patched.
5. **Symbol round trip BTC-USD → ETH-USD → BTC-USD at 1m: MET, seen in
   screenshots** (`08`, `09`). Each was taken 30 s after the change.
   - ETH-USD shows its full fitted history (Nov 29 to Dec 4, about 1.3K–1.8K)
     with RSI. Its legend showed `SMA(20) —` and `RSI(14) —` for the newest bar
     at that moment. Studies for the newest bar arrive a little after the
     candle, as noted in the second run.
   - The returning BTC-USD view shows its full history fitted, with SMA and
     RSI values in the legend.
   - Each change opened one socket. "Fitted once" is from the settled state
     only; intermediate frames were not captured.

All 42 POST `/series` calls returned 200.

Findings:
- Reconnect moves a scrolled-back view to the newest bar (assertion 4); see
  above.
- The inline-script CSP violation from the first run is still logged on every
  load.

Not covered: FINOS relay or API restarts as a way to reconnect; market hours;
more than one card or user. Everything was torn down afterwards: both compose
projects with their volumes and networks, the five images built for the run,
and the secrets files. The screenshots and the FINOS reference clone were
kept.
