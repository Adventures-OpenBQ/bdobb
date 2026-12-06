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

## Fourth run (reconnect view fix)

Result: **the fix does not hold in FINOS.** After a chart-server restart, a
scrolled-back view is not put back. It collapses to the two newest bars, each
drawn about half the plot wide. The same happens to a live-edge view. The
history is still loaded; only the view is lost. Two more problems were seen:
extra SMA and RSI line segments appear once the chart server has been
restarted, and a zoomed live-edge view does not follow new bars.

Under test: arts-charts `07eeea9` (the package's plugin.json was byte-identical
to this repo's fixture, so it was not rebuilt), openbq-docker `c95a73d` (chart
server), this repo `1b596d4d`.

The method is the same as the third run:
- FINOS `688a52d` ran from its own compose. The package was pinned, approved,
  enabled and granted.
- The chart server was a direct connection with a Basic header, without the
  gateway.
- Headless Chromium came from this repo's Playwright install, with a
  1,600 × 1,000 viewport.
- Card: BTC-USD 1m, `sma:period=20,rsi:period=14`.

The run was 05:49 to 06:37 UTC on 5 December (Sat 00:49 to 01:37 EST); only
crypto was ticking. Screenshots are in `shots-reconnect/` next to this file.

How times were read: the legend shows the bar under the cursor. Hovering at the
price pane's left and right plot edges gives the visible start and end times
(time only). The date comes from the time-axis labels in the screenshot. At a
two-day zoom one pixel is about 2.5 minutes. In this file "restart" means
`docker restart` of the chart server container; FINOS and the page were not
touched.

1. **Sanity: MET.**
   - plugin_check, measured: `arts-charts@2.0.0, files 6, checksum
     sha256-xSdpnxioo9i7Ek9ZUEUSNmngJjIxgAz8XrW0mEZg-no, digest
     sha256-2uHRD66hu2o8dD9o0xW5bQIg39nd5IwdlhISy-lgD-s`, then `ok`.
   - Seen in `01`: the card is fitted from Sun Nov 29 to Sat Dec 5 00:50, with
     the SMA over the candles, volume, a full-width RSI and `Live`.
2. **The fix, scrolled-back view across a restart: NOT MET (measured, and seen
   in screenshots), twice.** The view was wheel-zoomed to about 40 hours,
   ending about 6.5 hours before the newest bar.

   | | Before restart | After "Live" + 30 s |
   |---|---|---|
   | Run A (`02A-*`) | Thu Dec 3 03:42 to Fri Dec 4 18:17 | Sat Dec 5 00:51 to 00:52 |
   | Run B, after a page reload (`02B-*`) | 02:15 to 18:05 | Sat Dec 5 00:52 to 00:53 |

   - After the restart the plot shows two candles, each about half the plot
     wide. The SMA and RSI are drawn only across those two bars.
   - Run B's dates were not checked against its axis; it used the same zoom as
     run A.
   - `Live` returned about 3 s after the restart each time.
   - A diagnostic repeat (`03-diag-*`) sampled the view every 0.5 s:
     - Disconnected for about 2 s.
     - Then `Live`, with the footer at `stream + /ta_snapshot`. The view showed
       the first two bars of the whole history, Sun Nov 29 19:00 to 19:01
       (`03-diag-restart+2s`), with `SMA(20) —` and `RSI(14) —`.
     - About 1.5 s later it jumped to the two newest bars and stayed there.
   - Zooming out afterwards shows the full history with SMA and RSI
     (`03-diag-zoomed-out-after-collapse`), so the data is intact.
   - The new restore block is
     `client/src/components/renderers/ArtsChartsRenderer.tsx:1747` (`sameView`)
     and `:1962-1978` (put-back, pending and dropped branches).
   - A likely path, not confirmed: the short bar set that arrives first on
     reconnect (the `/ta_snapshot` phase) leaves the library's range
     collapsed. The pending range is then dropped, either as "the user moved"
     (`:1751`) or as "wholly older" (`:1977`), so the full set never restores
     it.
3. **Longer outage (90 s stop): view NOT kept; bars across the outage
   present.**
   - The footer read `Disconnected` for the whole stop.
   - Before the stop: Thu Dec 3 02:38 to Fri Dec 4 18:12 (`04-outage-scrolled-back-before`).
   - After start, `Live` returned 12 s later. At +30 s the view was
     Sat Dec 5 00:57 to 00:58, again two bars (`04-outage-after-start`).
   - Gap check, measured: a cursor scan of the newest 30 minutes found every
     minute from 00:34 to 00:59 EST present. That includes 00:56 to 00:58,
     which the stop covered from about 00:56:50 to 00:58:37.
   - `04-outage-newest-30-min` shows the same 30 minutes. In it, extra SMA and
     RSI segments start about 00:48 (see Defects).
4. **Live edge across a restart: NOT MET as a view.**
   - Before: about 70 minutes, Sat 00:24 to 01:34, with the newest bar (01:34)
     at the right edge (`06-live-edge-before-restart`).
   - After `Live` + 10 s: 01:33 to 01:34 (`06-live-edge-after-restart`). The
     view is still at the live edge, but collapsed to two bars, as in item 2.
5. **Observation: a zoomed live-edge view does not follow new bars.** The
   page was untouched for 4 minutes and there was no reconnect.
   - Start: 00:20 to 01:29, newest bar 01:29 at the right edge
     (`05-live-edge-1h-start`).
   - After 4 minutes: 00:19 to 01:29, newest bar 01:33 (`05-live-edge-1h-after-4-min`).
   - The view stayed put. The four new bars, 01:30 to 01:33, went off the
     right edge.
   - A first attempt, whose view had empty space to the right of the newest
     bar, also kept its start time; new bars filled the space.
6. **Interval 1m → 5m → 1m: MET, seen in screenshots** (`07-interval-5m`,
   `07-interval-back-1m`).
   - Each view is fitted from Sun Nov 29 to Sat Dec 5, with SMA and RSI.
   - The footer reads `5min · Extended` and then `1min · Extended`, matching
     the legend.
   - The 5m candles and RSI are visibly coarser.

Defects (report only, nothing patched):
- **Reconnect collapses the view to two bars** (items 2, 3, 4). Line
  references are under item 2.
- **Extra study line segments after restarts.** Once the chart server had been
  restarted, the card draws an extra SMA segment and an extra RSI segment from
  about 00:48 to 00:50 EST onwards (`04-outage-newest-30-min`, its crop in
  `zoom/`, and `05-*`). One is nearly flat and ends at the legend's current
  SMA value. These persisted on fresh page loads while the chart server stayed
  up after a restart. Not checked: whether they come from the chart server's
  stream studies, which restart with a short history, or from the card.
  Screenshot `01`, before any restart, is too zoomed out to tell.
- **A zoomed live-edge view does not follow new bars** (item 5).
- Low confidence: in the 30-minute view after the outage, volume shows one tall
  bar at 00:46 and almost nothing for the other bars. This may be history
  volumes and stream volumes on different scales; not investigated.

Not covered: reconnects through FINOS's relay or API restart; market hours.
Everything was torn down afterwards: both compose projects with their volumes
and networks, the five images built for the run, and the secrets files. The
screenshots, this file and the FINOS reference clone were kept.

## Fifth run (reconnect view, reworked)

Result: **the reworked fix holds in FINOS.** Across chart-server restarts and a
90 s outage, a scrolled-back view keeps its start and end times. There is no
collapse and no visible jump while reconnecting. A live-edge view keeps its
width, and interval switches fit. A view chosen during an outage is kept.

Two defects remain:
- **A live-edge view stops following after an outage.** It follows new bars
  when nothing interrupts it, but not after a 90 s stop.
- **Extra SMA and RSI segments still appear after a restart.** They now appear
  after a single restart and stack with each further one.

Under test (local, nothing pushed):
- arts-charts `a3d33d7`. The package's plugin.json was byte-identical to this
  repo's fixture, so it was not rebuilt.
- openbq-docker `b5227dc` ("re-vendor arts-charts at a3d33d7"), the chart
  server.
- This repo `26cf4161`.

Method: the same as the fourth run.
- FINOS `688a52d` ran from its own compose on fresh volumes. The package was
  pinned, approved, enabled and granted.
- The chart server was a direct connection with a Basic header.
- Headless Chromium ran with a 1,600 × 1,000 viewport.
- Card: BTC-USD 1m, `sma:period=20,rsi:period=14`.

The run was about 07:45 to 08:35 UTC on 5 December (Sat 02:45 to 03:35 EST).
Times below are EST; only crypto was ticking. Screenshots are in `shots-fifth/`.

How times were read: hovering at the price pane's left and right plot edges
(x 352 and 1486) and reading the legend time. Dates come from the axis labels.
- **Hover accuracy at the two-day zoom:** about 40 h over 1,134 px, so about
  2.1 min per px. Readings are good to about ±2 min.
- **Live-bar flashes:** when a tick arrives, the legend briefly shows the live
  bar. That explains stray readings of the newest time (for example "02:50"
  during item 2).
- **Blank space past the newest bar:** hovering there also reads as the newest
  bar (see the note under item 3).

"Restart" means `docker restart` of the chart-server container; "outage" means
`docker stop`, a 90 s wait, then `docker start`.

1. **Sanity: MET.**
   - plugin_check, measured: `ok`, checksum
     `sha256-ahN29RnoZm5yJVHU49P3JEf7NNmUWipqCGLY2shywF0`, digest
     `sha256-WmvCEyDSdEdLplEkpDdDYOdwuPlR_gCUtPTsNDUxTLI`.
   - Seen in `01`: fitted from Sun Nov 29 to Sat Dec 5, with SMA, volume, RSI
     and `Live`; last bar 02:49.
2. **Scrolled-back two-day view across a restart: MET, twice (measured).**
   - Run A (Thu Dec 3 to Fri Dec 4): before **03:50 – 20:00**; after Live + 30 s
     **03:50 – 20:00**.
   - Run B, on a fresh page load: before **02:54 – 19:52**; after **02:54 –
     19:53**. The 1 min difference is within the ±2 min accuracy.
   - Sampled about every 0.3 s through restart A:
     - Status was `Disconnected` from 0.3 to 2.2 s and `Live` from 2.5 s.
     - Every sample read 03:50 | 20:00, except two right-edge readings of
       "02:50" (at +8.3 s and +16.3 s). Those are live-bar legend flashes, not
       view changes.
     - **No visible jump.**
   - Seen in `02A-during-reconnect` (+2 s): the same Fri Dec 4 range, with the
     footer `Disconnected /series + /ta_snapshot`. SMA and RSI read "—" and the
     RSI pane is empty while disconnected. No collapse.
   - Other screenshots: `02A/02B-before/after-restart`.
3. **90 s outage: MET (measured, and seen in screenshots).**
   - Same view, first run: before **04:35 – 20:08**; status `Disconnected` for
     the whole stop and `Live` 14 s after start; after Live + 30 s **04:34 –
     20:08**. Screenshots `03-outage-*`.
   - Same view, repeat: **06:06 – 20:39** before and after. Status `Live` 15 s
     after start. Screenshots `03b-outage-*`.
   - Gap check, on a separate page:
     - Set-up: a live-edge view of about 47 minutes, then a 90 s outage at
       03:28:02–03:29:33.
     - After Live + 60 s, the newest bar was pulled to the right edge and every
       2 px hovered across the plot.
     - **Every minute from 02:45 to 03:34 was present, including 03:28–03:30.**
       The out-of-order readings in the log are live-bar flashes.
     - Seen in `09`: continuous candles from 02:48 to 03:34.
   - Note on the earlier `03b` gap scan, which is discarded: my driver left
     blank space to the right of the newest bar, so the range read as 41 minutes
     while the bars filled only about 100 px. A 4 px scan then skipped every
     other bar. That was a driver artefact, not a gap. Its screenshot was
     replaced by the run above.
4. **Live-edge one-hour view across a restart: MET (measured).**
   - Before **01:51 – 03:00**, last bar 03:00; after Live + 30 s **01:51 –
     03:00**, last bar 03:00.
   - Seen in `04-live-edge-before/after-restart`: width kept, newest bar at the
     edge.
   - No new bar formed during this short restart. For a longer outage see the
     defect below.
5. **Following: MET for both halves (measured).**
   - Live edge, 4 minutes untouched: start **01:52 – 03:01** (last bar 03:01);
     after **01:56 – 03:05** (last bar 03:05). The view advanced with the new
     bars.
   - Scrolled back, 4 minutes untouched: **04:00 – 20:15** at start and at
     end, while the last bar moved from 03:06 to 03:10. It did not move.
   - Screenshots `05-*`.
6. **Interval switching: MET (measured, and seen in screenshots).**
   - 1m to 5m: **20:25 – 02:50**, footer `5min · Extended`.
   - Back to 1m: **20:30 – 02:52**, footer `1min · Extended`.
   - 1m scrolled back to **04:04 – 20:21**, then switched to 5m: **19:20 –
     02:50**, fitted. Seen in `06-5m-after-scrolled-back-1m`: Mon Nov 30 to
     Sat Dec 5.
7. **Placeholder-series regression: MET (seen in screenshots).**
   - There is no line at zero on any panel.
   - The scales match the fourth run's `01`: price 40000–64000, RSI 0–100, and
     volume.
   - Crosshair and legend values are normal on hover (`07-crosshair-*`). They
     match the server's bars, for example Nov 30 06:49Z O 59,989.72.
   - "Vol 0" does appear in the legend on many history bars. That is the
     source data, not a placeholder: 6,037 of the 9,113 Yahoo one-minute bars
     have volume 0.0. SMA and RSI never showed zero.
8. **Wheel zoom during an outage is kept: MET (measured).**
   - Pre-outage view: **03:55 – 20:06**.
   - Zoomed during the outage to **12:22 – 11:04** (about 23 h).
   - After Live + 30 s: **12:22 – 11:04**.
   - Screenshots `08-*`.
9. **Extra SMA/RSI segments after a restart: still present (observed).**
   - In `09` and `03c/03d`, a page that had one 90 s outage shows a second,
     flatter SMA line and a doubled RSI line over roughly the last 45 minutes.
   - In `04` and `05` the extra segments cover about the last 15–20 minutes.
   - In `03c` (one outage on that page) there are three SMA lines.

### Defects (reported, not fixed)

- **A live-edge view stops following after an outage.** This reproduced twice
  on fresh pages.
  - In `03c-after-outage-not-followed`, a live-edge view ended at 03:21 before
    the stop. At Live + 60 s it still ended at 03:21 while the newest bar was
    03:24, and at 03:26 in the screenshot.
  - In `03d-after-outage-not-followed`, the view ended at 03:28 before the stop.
    It still ended at 03:28 with the newest bar at 03:30, and at 03:32 in the
    screenshot.
  - It looks as if the view saved for the reconnect is put back as a fixed time
    range, so it stops following the live edge. Item 5 shows that following
    works when nothing interrupts it. File and line were not traced.
- **Extra SMA/RSI segments after a restart (item 9).** They are still present,
  appear after a single restart, and stack with further restarts. File and line
  were not traced.

## Sixth run (extra SMA/RSI lines measured, live-edge fix)

Result in numbers:
- **Live-edge fix: PASS.** After a 90 s outage the right edge kept following
  new bars for 5 minutes.
- **Extra lines: present in every run, including the baseline before any
  restart.**
  - The chart server's own answers already carry duplicate bar times. `/series`
    and `ta_snapshot` each have one backwards step, from the newest minute back
    to 13:55Z, and so does the first studies frame on a new socket.
  - The duplicate count grows by one per minute: 4 at 13:59Z, 15 at 14:10Z, 17
    at 14:12Z.
  - It was not reset by a chart-server restart.

Under test:
- Package: logging build `arts-charts@2.0.0`, built on arts-charts `a9c2e18`
  (with the live-edge fix).
  - Checksum `sha256-DpcLQeD_lJScgeMDy3My6JrJK-plFjQ9wKoeeh_6yH0`.
  - Pinned and approved by digest
    `sha256-2Z038WUd83KssdnrhNlrx02Dk2rC82xK-KNCvg1-Ru4`; plugin_check `ok`.
- Chart server: built from `git archive b5227dc` of openbq-docker, exported
  under the work dir. Not built from the working tree, which has another
  session's uncommitted changes.
- FINOS `688a52d` ran on fresh volumes.
- Card: BTC-USD 1m, `sma:period=20,rsi:period=14`. Headless Chromium,
  1,600 × 1,000.

The run was 13:58–14:13 UTC on 5 December (08:58–09:13 EST); the stack had
started at about 13:54Z.
- Logs (every `[acdbg]` line verbatim, plus `[acdbg-mark]` lines) are in
  `~/Developer/_builds/arts-charts-outage-2/logs/`.
- `summary-per-log.txt` there is the per-log tally.
- Screenshots are in `shots-sixth/`.

### Per run (studies frames per source and type, both columns identical)

Notation: n = points, rep = consecutive repeats, back = backwards steps,
uniq = unique times, inc = strictly increasing.

| Run | Studies frames: n / rep / back / uniq / inc | Panels 1 and 3 study series (drawn) | Candles (drawn) / volume | SMA lines seen |
|---|---|---|---|---|
| A baseline, no outage | stream series 9483 / 0 / 1 / 9479 / no. Deltas: 11 × n=1 and 1 × n=2, all increasing; 1 full delta 9483 / 0 / 1 / 9479 / no | 8043 points, 8040 unique, 1 back, not increasing | 8040, increasing, no repeats; vol max 13,303,963,648, non-zero 2,684 | Main line plus one short extra segment about 08:55–08:59 EST, RSI doubled there (`A-baseline-last-45-min`) |
| B after the 90 s outage | stream series 9493 / 0 / 1 / 9484 / no. Full deltas 9495/9485, 9497/9486, 9499/9487, 9501/9488, each 1 back, not increasing; 60 × n=1 and 6 × n=2 deltas increasing | 8061 points, 8049 unique, 1 back | 8049, increasing; vol max 13,303,963,648, non-zero 2,693 | Main line plus one extra segment from about 08:55, growing to 09:06 EST by +5 min; RSI doubled (`B-after-live-30s`, `B-after-live-5min`) |
| C fresh load, server up | stream series 9505 / 0 / 1 / 9490 / no. Deltas: 12 × n=1 and 1 × n=2, increasing | 8065 points, 8051 unique, 1 back | 8051, increasing; vol max 13,303,963,648, non-zero 2,695 | Main line, one return stroke and one second pass over about 08:54–09:09 EST (`C-reload-last-45-min`) |
| E after a second restart | ta_snapshot 9509 / 0 / 1 / 9492 / no; stream series 9509 / 0 / 1 / 9492 / no. Deltas: 11 × n=1 and 1 × n=2, increasing | 8069 points, 8053 unique, 1 back | 8053, increasing; vol max 13,303,963,648, non-zero 2,697 | Same shape as C over about 08:55–09:12 EST; no further stacking (`E-second-restart-last-45-min`) |

Panels per pass, after the studies arrive:
- Panel 1: spine, candlestick and one study series.
- Panel 2: spine and volume.
- Panel 3: spine and one study series.

There is never more than one study series per panel. The extra lines are one
series that steps backwards once, not added series.

### D: server-side truth (`server-summary.txt`; bodies not saved)

These were taken at 14:10:22Z, right after C's window.
- **`POST /series`**, the page's own request:
  - 8066 bars, 2026-11-30 00:00Z to 2026-12-05 14:10Z; not strictly
    increasing.
  - 15 duplicate times, 1 backwards step at **14:09Z → 13:55Z**; 866 bars on
    today's date.
  - Volume max 13,303,963,648, non-zero 2,700.
- **First studies frame on the page's new socket** (series, rev 0):
  - Candles, SMA and RSI each have n=9505 (from 2026-11-29), 15 duplicates and
    1 backwards step at 14:09Z → 13:55Z; 865 bars on today's date.
  - Candle volume: non-zero 3,213.
- **`GET /ta_snapshot`**, asked directly about one minute later (the page did
  not request it) with the card's params and the socket's default window:
  - n=9508, 16 duplicates, 1 backwards step at 14:10Z → 13:55Z, for candles,
    SMA and RSI alike.

13:55Z (08:55 EST) is where the extra segment starts in every screenshot.

### Live-edge fix (B): PASS

The view was one hour at the live edge: 07:55–09:01 EST, newest bar 09:01.
- Stop at 14:02:09Z; start at 14:03:39Z; `Live` at 14:03:55Z.

| Time | Right edge | Newest bar |
|---|---|---|
| Live + 30 s | 09:04 | 09:04 |
| Live + 1 min | 09:04 | 09:04 |
| Live + 3 min | 09:06 | 09:06 |
| Live + 5 min | 09:08 | 09:08 |

The width held at about 66 minutes. Times come from hovering at the plot
edges, good to about ±1 bar at this zoom.

### Defects (reported, not fixed)

- **The chart server answers with duplicate, out-of-order bars for the current
  day.** `/series`, `ta_snapshot` and the socket's first studies frame all hold
  the bars from 13:55Z on twice: the full list runs to the newest minute, then
  starts again at 13:55Z. The count grows by one per minute.
  - The client dedupes candles (drawn candles are strictly increasing), but the
    SMA and RSI series are drawn with the backwards step. That is the extra line.
  - 13:55Z is about when this stack started.
  - Not traced to a file or line.
- **The duplicates were not cleared by a chart-server restart** (E: 17
  duplicates after the restart).

## Seventh run (server overlap fix, live-edge fix)

Result: **the server overlap fix holds.**
- Every `/series`, `ta_snapshot` and new-socket answer had strictly increasing
  times, 0 duplicates and 0 backwards steps. That held before any restart,
  after restarts and after an outage.
- Each screenshot shows one SMA line and one RSI line.
- The live edge keeps following after a 90 s outage, and the reconnect
  behaviour is unchanged.

New findings:
- The 1d card's newest bar is not the server's daily bar.
- Volume units change at the history/live boundary.
- On some page loads the card first shows only live-grid's bars, with the
  history missing for 30–120 s.

Under test:
- arts-charts `d8fbc08`, package `sha256-W1TYcCpR0L1NR_QlLtxyTnqRrEgH5oePfaxyiwa7h64`.
  - Its plugin.json is byte-identical to this repo's fixture at `ba21803e`.
    The package was copied before use.
  - plugin_check `ok`, digest `sha256-UjKxjSmO_50dMyAY63HGkIRjjGC3OHYcupMrFoU8eTU`;
    pinned and approved by that digest.
- Chart server from `git archive 6d02188` of openbq-docker, not the working
  tree.
- FINOS `688a52d` on fresh volumes.
- Card: BTC-USD 1m, `sma:period=20,rsi:period=14`; headless Chromium at
  1,600 × 1,000.

Timeline: the stack started at 14:32:31Z, BTC-USD was subscribed at 14:34:37Z,
and live-grid's first BTC bar was 14:35Z (09:35 EST). Measurements began at
14:50Z, 15 minutes later.

Server values were taken outside the page with the chart server's Basic pair.
- Requests: `POST /series`; `GET /ta_snapshot` with start = today − 5 days and
  `warmup=auto`; and a direct new `arts_chart_ws` socket's first studies
  frame.
- Only summaries were kept. Times are UTC unless marked EST.
- Screenshots are in `shots-seventh/`.

1. **Sanity: MET.**
   - plugin_check `ok` (above).
   - Seen in `01b-fresh-load-fitted`: full history from Nov 30 to Sat Dec 5,
     with SMA, volume, RSI and `Live`.
   - Observation, seen in `01-BTC-USD-1m-full-history`: on the very first
     load, 60 s after the card was created (14:36Z), only two candles were
     drawn (09:35 and 09:36 EST, live-grid's bars). See the defects.
2. **Server fix: MET (measured).** Every source had strictly increasing times,
   0 duplicates and 0 backwards steps.

   | Round | Taken | n (all three sources) | First | Last | Bars today |
   |---|---|---|---|---|---|
   | 1, before any restart | 14:50:18Z | 9531 | 2026-11-29 00:00Z | 14:50Z | 891 |
   | 2, after the restart at 14:56:04Z | 14:56:41Z | 9537 | 2026-11-29 00:00Z | 14:56Z | 897 |
   | 3 | 15:00:23Z | 9541 | 2026-11-29 00:00Z | 15:00Z | 901 |
   | 4, `/series` only | 15:11:54Z | 9552 | 2026-11-29 00:00Z | 15:11Z | 912 |

   - Round 3 was 4 min 19 s after the 14:56:04Z restart, but only 37 s after a
     second restart at 14:59:46Z (item 6a's rerun).
   - Round 4 was 6.4 min after the outage's start at 15:05:30Z.
   - A three-source round exactly 5 minutes after a single, undisturbed
     restart was not taken.
3. **No extra lines: MET (seen in screenshots).** Each has one SMA line and
   one RSI line.
   - (a) `03a-last-45-min-before-restart`, 09:03–09:54 EST, before any
     restart.
   - (b) `03b-last-45-min-after-outage-plus-5-min`: the untouched one-hour
     view at Live + 5 min after the 90 s outage, 09:03–10:10 EST. This is the
     same image as `06b-live-edge-after-5-min`; the separate 45-minute zoom
     failed in my driver.
   - (c) `03c-last-45-min-fresh-load`, 09:24–10:13 EST.
4. **History/live boundary: MET (measured, and seen in a screenshot).**
   - Live-grid's first bar is 09:35 EST (14:35Z).
   - Hovering every 2 px over 09:06–09:53 EST read every minute once:
     … 09:32, 09:33, 09:34, 09:35, 09:36, 09:37 …
   - No gap and no doubled candle. In `04-boundary-live-grid-first-bar` the
     SMA and RSI run continuously across 09:35.
   - Observation: the volume units change at the boundary. The server's
     history bars up to 14:34Z carry 0 or hundreds of millions (14:31Z:
     517,185,536; 14:33Z: 237,027,328). Live-grid's bars from 14:35Z carry
     about 167–364 (14:35Z: 208.8). In the 45-minute screenshots the live
     volume bars look flat.
5. **Other intervals (measured; one screenshot each, `05-*`).** Each answer is
   strictly increasing, with 0 duplicates and 0 backwards steps.
   - **5m:** n=1619, 2026-11-30 00:00Z to 14:50Z, 179 today, with
     start = today − 5 days as the card sends.
     - Without `start`, the server defaults to a one-year window and answers
       502, because the bar source refuses one year of 5m bars.
   - **1h:** n=8774, 2025-12-05 to 2026-12-05 14:00Z, 15 today.
   - **1d:** n=366, 2025-12-05 to 2026-12-05, 1 bar today.
     - Newest bar at 14:50Z: O 45,419.41, H 45,419.41, L 41,185.41,
       C 43,144.59, V 109,869,621,248.
     - The last two daily volumes are Dec 4 95,890,660,337 and Dec 5
       109,869,621,248.
   - **1w:** n=53, newest 2026-11-30: O 59,959.48, H 61,417.13, L 41,185.41,
     C 43,144.59, V 428,292,937,489.
     - Daily volumes Nov 30 – Dec 5: 30,088,675,804 + 30,630,103,883 +
       23,911,390,138 + 137,902,486,079 + 95,890,660,337 + 109,869,621,248 =
       **428,292,937,489**. That equals the week's volume exactly.
     - Today appears once: one Dec 5 daily bar, counted once in the sum.
   - **1M:** n=12, newest 2026-12-01: O 59,535.66, H 61,417.13, L 41,185.41,
     C 43,144.59, V 398,204,261,685. That equals the Dec 1–5 daily sum
     exactly.
   - Card screenshots: `05-5m`, `05-1h`, `05-1d`, `05-1w`, `05-1M`. In the
     card, 1w and 1M match the server (1w Vol 430B and 1M 400B at
     15:17–15:18Z). For 1d, see the defects.
6. **Reconnect regression: MET (measured).**
   - Scrolled-back view across a restart: **08:47 – 02:50** before and after
     Live + 30 s (Thu Dec 3 to Sat Dec 5 on the axis), in `06a-*`.
     - A first attempt didn't count: its page had only live-grid bars at the
       time (see the defects).
   - Live edge across a 90 s outage (stop 15:03:58Z, start 15:05:29Z, `Live`
     15:05:46Z):

     | Time after Live | Right edge (EST) | Newest bar |
     |---|---|---|
     | +1 min | 10:06 | 10:06 |
     | +3 min | 10:08 | 10:08 |
     | +5 min | 10:10 | 10:10 |

     The width held at about 67 minutes.
   - Interval switching, in `06c-*`:
     - 1m to 5m: 20:35 – 09:55, footer `5min`.
     - Back to 1m: 19:21 – 09:54, footer `1min`.
     - 1m scrolled back to 08:05 – 02:57, then 5m: 19:20 – 09:55, fitted
       rather than the old range.
7. **Tall volume bar: still there (measured from the server).**
   - It sits at **2026-12-03 23:41Z** (Thu 18:41 EST), V 13,303,963,648.
   - Neighbours: 23:39Z 12,435,456; 23:40Z 0; 23:42Z 74,489,856; 23:43Z
     235,028,480.

### Defects (reported, not fixed; not traced to a file or line)

- **The 1d card's newest bar is not the server's daily bar.**
  - The card showed Dec 5 as O 43,379.30, H 43,408.10, L 42,284.23,
    C 42,495.28, Vol 10K, with the footer `stream + stream` (`05-1d`, 15:17Z).
  - The server's 1d bar for Dec 5 at 15:19Z was O 45,419.41, H 45,419.41,
    L 41,185.41, C 42,439.31, V 113,988,780,032.
  - The card's open matches live-grid's 14:36Z bar (O 43,378.65). So the live
    candle stream appears to replace the full day with a bar built from
    live-grid's data since the subscription, in its own volume units.
  - 1w and 1M use `/series + stream` and agree with the server.
- **Volume units change between history and live bars**, at 14:35Z in the
  server's 1m answer (item 4).
- **History is sometimes missing on page load.**
  - Three of nine page loads first drew only live-grid's bars: the first
    load at +60 s, item 6a's first attempt at +33 s, and the item 6b load
    for about 120 s.
  - In those loads the header change read about 1% instead of about 28%.
  - The other loads had the history within 8 s. The server's own `/series`
    always answered in full.
- **The 1M footer reads `1m · Extended`**, the same as 1-minute. The interval
  box shows `1M` and the chart is monthly.

## Multi-select symbol list (2026-12-05)

# Multi-select symbol list (task MS): live check, 2026-12-05

Heads: WIDGET 8e0ebfb, STACK b99e675, HOST 04d945f3. Everything was built from `git archive` exports. The widget package was built after 8e0ebfb, and its plugin.json is byte-identical to HOST's copy, including `"multiSelect": true` on `symbol`. FINOS ran from finos-workspace-ref 688a52df, with the plugin pinned, approved, enabled and granted. The BDOBB QA app was `com.artcashin.bdobb.qa.finoscheck.r20261205e`.

Screenshots are in `shots-multiselect/`. FINOS was driven headless with Playwright at 1600x1000. BDOBB was captured by window only.

## FINOS

**F1: PASS.** The default card shows AAPL 1d with candles, SMA(20), volume and RSI(14), plus "Live" and "4 series · 8 tools". Shot: `F1-default-card.png`.

**F2: PASS.** With Symbol set to `AAPL,MSFT` in FINOS's param box, the chart still draws AAPL. The readings are AAPL's (O/H/L/C 345.10, +64.56). The symbol button reads "AAPL,MSFT ▾" and the param box keeps `AAPL,MSFT`. Shot: `F2-symbol-AAPL-MSFT.png`.

**F3: FAIL.** I opened Chart settings, then Series, then "+ Add series", picked Performance with its defaults (Symbol `$ymbol`, Anchor `T-3m`), clicked Add to chart and pressed OK twice.
- The fan-out is right: two chips appear, `Performance($ymbol, T-3m)` and `Performance(list:2, T-3m)`.
- Both chips say `anchor "T-3m" does not resolve`, and no performance line is drawn.
- Shots: `F3-performance-selected.png`, `F3-after-add-to-chart.png`, `F3-performance-lines.png`.
- Extra check (F3b): the same steps with the anchor set to `now-3mo` draw two lines. AAPL is grey and MSFT is blue, each with its own chip, legend entry and axis tag (MSFT -9.0%). On 1d the legend reads AAPL 9.13 and MSFT "—" at the newest bar, the same way SMA and RSI read "—" on that stub Dec 5 bar. On 5m (F4) both have values (-3.76 and -9.62). Shots: `F3b-anchor-now-3mo.png`, `F3b-performance-lines.png`, `F3b-zoom-lines.png`.
- So the per-entry fan-out works. Only the default anchor fails.

**F4: PASS.** Inside the chart I changed the interval from 1d to 5min and pressed OK.
- FINOS's Interval box read `5m` after 5 s and still did after 20 s.
- The chart showed "5m @ 19:55" and "5min · Extended".
- Both still showed 5m after a page reload.
- The Symbol box stayed `AAPL,MSFT`, so the widget's array write-back was accepted and not reverted.
- Zero `invalid_args` in the console. The only console errors are FINOS's own CSP canary probes (`ws-canary.invalid`), present on every load.
- I did not change a study separately. The widget did rewrite the Studies param itself (to `rsi:period=14:source=local,sma:period=20:source=local`) when the layout was applied, and that write was also kept.
- Shots: `F4-settings-5min.png`, `F4-after-5min.png`, `F4-after-reload.png`.

**F5: FAIL.** I set Symbol to `AAPL`, removed the old Performance chips and added Performance with its defaults. Exactly one chip was added, `Performance($ymbol, T-3m)`, which is correct. But it shows the same `anchor "T-3m" does not resolve` note and draws no line. Shots: `F5-performance-selected.png`, `F5-after-add-to-chart.png`, `F5-performance-lines.png`.

## BDOBB

**B1: PASS.** One seeded default card (AAPL, 1d, `sma:period=20,rsi:period=14`) draws candles, SMA(20), volume and RSI(14). It shows "Live", "4 series · 8 tools" and the same AAPL readings as FINOS. Shot: `B1-default-card.png`.

**B2: NOT MEASURED.** **B3: NOT MEASURED.** The access request for "BDOBB QA Finos Check" timed out with no answer. I asked once, as the brief allows, and did not retry.

## Defect

**FINOS: a Performance series added with the palette's default anchor never draws.** The default anchor is `T-3m` (`client/src/components/renderers/arts-charts/SeriesPalette.tsx:193`). The FINOS plugin host's date grammar (`client/plugin/entry.tsx:42`) only accepts `now|S|E|earliest|latest` with the units `mo|d|h|min`. So `resolveInstant` returns null, and the renderer leaves the series off with "does not resolve". This hits single-entry and multi-entry lists alike. It is not caused by the multi-select change.

## Observation (not established as a defect)

In FINOS, the pane layout changes once the layout editor has been applied:
- RSI sits directly under the price pane, and volume moves below it with its own second time axis.
- The price scale is stretched (about 100 to 400), so the candles look flattened, most visibly on 5m.

Compare `F1-default-card.png` with `F3-performance-lines.png` and `F4-after-reload.png`. I did not check whether the Performance series sharing the price pane's right scale (P1·R) causes this.

## Re-check at 736d9c4

This re-check was in FINOS only. Heads: WIDGET 736d9c4, STACK 0b332e0, FINOS 688a52df.
- The widget package was built at 15:20:33, after the 15:18:49 commit, from a clean tree at 736d9c4.
- STACK's vendored `client/plugin/entry.tsx` is identical to WIDGET's.
- plugin_check: "ok", digest `sha256-ZZcskb9UJeRbXqLO1NLjs6LwOu9G4jIbBFKqG0X4N0k`, which was pinned, approved, enabled and granted.

Shots are in `shots-recheck/`. The console shows zero `invalid_args`. The only console noise is FINOS's own CSP canary probes and an "urls.ai is empty" warning.

**R1: PASS.** I set Symbol to `AAPL,MSFT` and added Performance with all defaults (`$ymbol`, `T-3m`).
- Two entries appear, `Performance($ymbol, T-3m)` and `Performance(list:2, T-3m)`, with no "does not resolve" note.
- Two lines draw from about early September: AAPL in grey and MSFT in blue.
- Legend: AAPL 9.13, MSFT "—" at the newest stub bar (Dec 5), the same as SMA and RSI there.
- Shots: `R1-0-before-AAPL-MSFT.png`, `R1-performance-selected.png`, `R1-performance-lines.png`.

**R2: PASS.** With Symbol `AAPL`, I removed the R1 entries and added Performance with defaults. Exactly one entry appears, `Performance($ymbol, T-3m)`, with no note, and one grey line draws (axis tag 9.0%). Shots: `R2-0-performance-removed.png`, `R2-performance-lines.png`.

**R3: PASS.** On an AAPL card at 5min, I applied the range chips from Chart settings.
- Default range: Nov 30 to Dec 4. Shot: `R3-0-5min-default-range.png`.
- 1D: the footer reads "5min · 2026-12-04 to 2026-12-05" and the chart shows Dec 4 only. The hero change is -0.35 (0.10%). Dec 5 is a Saturday, so one trading day back is Friday Dec 4. Shot: `R3-1D-applied.png`.
- 5D: the footer reads "5min · 2026-11-30 to 2026-12-05" and the hero change is -10.51 (2.96%). Shot: `R3-5D-applied.png`.
- Neither chip returned an empty chart or an error.

**R4: CONFIRMED.** The layout change is real. It is triggered by adding any series through the layout editor, not by an apply with no change, and not only by Performance.
- **Before any series is added, there is no change.** On a default AAPL 1d card, Chart settings → OK with no change leaves the panes as they were: price, a slim volume strip, RSI, one time axis, price scale about 240–380. Chart settings → Series → OK → OK with no change also leaves them as they were, and so does a reload. The Studies param stays `sma:period=20,rsi:period=14` throughout. Shots: `R4-0-before.png`, `R4-1-after-settings-ok-nochange.png`, `R4-2a-layout-editor-open.png`, `R4-2-after-layout-ok-nochange.png`, `R4-3-after-reload.png`.
- **Steps that cause it:** Chart settings → Series → "+ Add series" → pick a series → Add to chart → OK (layout) → OK (settings). After that:
  - the price scale stretches to 0–400 (candles flattened);
  - RSI draws in the lower part of that band, under the price;
  - volume drops into its own pane below, with a second time axis.
- **It happens with Performance:** compare `R1-0-before-AAPL-MSFT.png` with `R1-performance-lines.png`.
- **It happens with a non-Performance series:** I added EMA(50) on a fresh card in a new dashboard. Compare `R4-4-fresh-card-before-EMA.png` with `R4-5-EMA-performance-lines.png` (the file names come from the shared step; this is EMA, not Performance).
- **It persists:** after the added series is removed again, the stretched layout stays (`R2-0-performance-removed.png`), and it survives reloads.
- **Co-occurs (not diagnosed):** the same apply rewrites the Studies param to the `…:source=local` form.

## Re-check at 29096e4

This re-check was in FINOS only. Heads: WIDGET 29096e4, STACK 025d6b85, FINOS 688a52df.
- The widget package was built at 16:07:44, after the 16:05:09 commit, from a clean tree at 29096e4.
- STACK's vendored `client/plugin/entry.tsx` and `SeriesPalette.tsx` are identical to WIDGET's.
- plugin_check: "ok", digest `sha256-RwxWTgDPQtZWhNpoUoCqgW6nJmSYescchZ0SQkknWZY`, which was pinned, approved, enabled and granted.
- FINOS ran on a fresh database (new volumes), so every card is new. L1–L5 used one new dashboard with one default card.

Shots are in `shots-recheck-2/`.

**L1: PASS.** Steps: fresh default AAPL 1d card → Chart settings → Series → + Add series → EMA → Add to chart → OK → OK.
- Layout: price with SMA(20) and EMA(50), then volume, then RSI, with one time axis under RSI.
- The price scale fits the candles (about 240–380).
- The same after a reload.
- Shots: `L1-0-fresh-default.png`, `L1-EMA-applied.png`, `L1-2-EMA-after-reload.png`.

**L2: PASS.** Removing EMA(50) brings back the default layout, and it stays after a reload. Shots: `L2-1-EMA-removed.png`, `L2-2-after-reload.png`.

**L3: PASS.** With Symbol `AAPL,MSFT`, I added Performance with defaults.
- Two entries appear, `Performance($ymbol, T-3m)` and `Performance(list:2, T-3m)`, both on P1·L (panel 1, left).
- The left percent scale runs about -9% to +16%. Both lines are readable: AAPL in grey (tag 9.0%) and MSFT in blue (tag -9.0%).
- The candles stay on the right price scale (about 240–380) and are not flattened.
- Volume and RSI panes are still in order, with one time axis.
- The same after a reload.
- Shots: `L3-0-AAPL-MSFT-before.png`, `L3-Performance-selected.png`, `L3-Performance-applied.png`, `L3-2-after-reload.png`.

**L4: PASS.** Removing both Performance entries brings back the default layout, with the left scale gone. It stays after a reload. Shots: `L4-1-performance-removed.png`, `L4-2-after-reload.png`.

**L5: PASS.** Changing the interval inside the chart from 1d to 5min makes FINOS's Interval box read `5m` within 8 s. The chart shows "5m @ 19:55", and both still show 5m after a reload. Over the whole run (L1–L5) the console has zero `invalid_args` and zero `out_of_scope`. Shots: `L5-1-5min.png`, `L5-2-after-reload.png`.

**L6: NOT MEASURED.** I found no save-to-server control on the card. A search of the card's buttons and labels for save, chart id, load or share found nothing. A search of the widget source labels found only "Save layout as a macro" and the favourites. The brief allowed skipping L6 unless it was cheap, so I did not go further.

## Overnight run 1 (2026-12-06): data fixes at widget df87809

# Overnight FINOS live check 1, 2026-12-06

Heads: WIDGET df87809, STACK 5274d552, FINOS 688a52df.
- The widget package was built at 01:23:41 EST, after the df87809 commit (01:17:59), from a clean tree.
- STACK's vendored copies of the six changed widget source files are identical to WIDGET's.
- plugin_check: "ok", digest `sha256-LB01xvBU4_TVfEQWY3Q9-JTI_ps2BWD6O6M4nNgoXsk`, which was pinned, approved, enabled and granted.
- FINOS ran on a fresh database, and every item used a new dashboard with a new card.
- It is Sunday, so BTC-USD was used for live items and AAPL for history-only items.
- Card times are EST; the server's times are UTC.
- "Server" below means the arts-charts `/series` GET answer, queried with curl on the loopback port.

Shots are in `shots-overnight-1/`. Nothing needed approval.

## N1, today's 1d bar: PASS (no double count)

A fresh BTC-USD 1d card was opened at 06:51Z and left open about 11 min. Then I stopped arts-charts for 40 s and started it again; the card was live again about 20 s after the start.

The card's open, high and low match history and the server. The close updated at every sample. Volume below is read from the card's volume axis tag (10M resolution).

| Moment (UTC) | Card O / H / L | Card volume | Server today O / H / L, volume |
|---|---|---|---|
| 06:51 open | 43,019.67 / 44,387.29 / 42,935.33 | 67.34B | 43,019.67 / 44,387.29 / 42,935.33, 67,339,649,024 |
| 07:01 (+10 min) | same | 67.39B | same, 67,339,649,024 |
| 07:02 before outage | same | 67.39B | same, 67,339,649,024 |
| 07:02:52 during outage | same; SMA and RSI read "—" | 67.34B | (server down) |
| 07:03:33 after recovery | same | 66.51B | same, 66,503,786,496 |
| 07:05:33 recovery +2 min | same | 66.51B | same, 66,503,786,496 |

- The card's volume grew by about 50M while streaming. After recovery it equals the server's figure, not the server's figure plus the roughly 50M streamed, so the old double count is gone.
- **Server-side change:** the server's own figure for today dropped by about 836M (-1.2%) across the arts-charts restart, and the card followed it.
- **Missing day:** the server's BTC-USD 1d history has no 2026-12-05 bar (Dec 4 is followed by Dec 6), and the card has none either.

Shots: `N1-00-open.png` through `N1-08-recovery-plus-2min.png`.

## N2, volume units: FAIL (step at the seam remains)

The units now match, both shown as compact quote-currency figures (M/B, no unit label). But the size still steps at the seam, because history volume is mostly zero with sparse large bars, while live volume is small and steady. The server answer shows the same split: its cache says `live_volume: venue`.

**1m card** (opened 06:34Z):
- Last 5 history bars (06:26–06:30Z): 0, 41.1M, 561.3M, 0, 0. Mean 120M, median 0.
- First 5 live bars (06:31–06:35Z): 3.92M, 2.64M, 2.58M, 2.42M, 7.66M. Mean 3.8M.
- The card's own readings agree (for example 01:31 EST 3.9M and 01:33 EST 2.6M).
- The volume pane's scale is 10B, so live bars are barely visible.
- Shot: `N2-1m-after-12min.png`.

**5m card** (opened 06:34Z):
- Last 5 history bars (06:10–06:30Z): 1.35B, 934M, 228M, 602M, 271M. Mean 677M.
- First live bars (06:35–06:55Z): 19.7M, 23.6M, about 23M, 21.9M, 20.2M. Mean about 21M.
- That is roughly a 30x step.
- Shots: `N2-5m-opened.png`, `N2-5m-after-32min.png`.

**AAPL 1d** (history only): the server's daily volumes are shares (Dec 1–4: 38.5M, 30.8M, 33.5M, 34.4M), the same scale as in earlier runs.

**Intermittent gap:**
- One of three reloads of the 5m card (07:08Z, five minutes after the outage) drew history only up to 19:30 EST Dec 5, then the live 02:05 bar. That is about 6.5 h of today's bars missing.
- The server's answer for the same window at 07:09Z had all 86 of today's bars and no gaps.
- Two later reloads were complete.
- I viewed the shot of the gap, but a later reload overwrote it, so it is not kept.

## N3, history on first load: PASS

I loaded a BTC-USD 5m card 9 times by page reload.
- History (SMA(20) numeric on a 5m bar) showed on 9 of 9 loads, at about 2.0 s each, with no reload needed.
- The note "History unavailable, retrying" never appeared.
- Each load sent 6 POST /series requests through FINOS's API-source proxy:
  - `op=series` twice, with identical arguments (BTC-USD 5m, 2026-12-01..2026-12-06, about 275 KB each);
  - `op=ta_snapshot` twice (windows from 2026-12-01 and from 2026-11-27);
  - `op=ta_registry` once;
  - `op=symbol_meta` once.
- Shots: `N3-setup.png`, `N3-load-1.png` through `N3-load-9.png`.

## N4, monthly footer: PASS

On a fresh AAPL card:
- 1d footer: "1d", no "session:" corner, and no "Extended" anywhere.
- 1w footer: "1w", no "session:".
- 1M footer: "1mo", no "session:". The bars are monthly: 12 candles, Jan–Dec 2026, with the Dec bar partial (Dec 1–5, volume 170.71M).
- 5m footer: "5min · Extended" and "session: extended hours" are present.
- The header legend on the monthly card reads "1M @ Dec 1", not "1mo".

Shots: `N4-AAPL-1d.png`, `N4-AAPL-1w.png`, `N4-AAPL-1M.png`, `N4-AAPL-5m.png`.

## N5, regression: PASS (with one defect found)

- A default AAPL 1d card draws price, volume and RSI. Shot: `N5-0-default-AAPL-1d.png`.
- Changing the interval inside the chart from 1d to 5min: FINOS's Interval box reads `5m` after 8 s and after a reload. Shot: `N5-1-5min-after-reload.png`.
- With `AAPL,MSFT`, Performance with defaults draws two lines on panel 1's left percent scale (P1·L): -2.40 and -8.43. The candles are unflattened on the right scale. Shot: `N5-2-Performance-applied.png`.
- The console had zero `invalid_args` and zero `out_of_scope` all run. Its only errors are the WebSocket refusals during the planned outage, plus FINOS's CSP canary probes.
- **Defect found:** once the interval has been changed inside the chart, an edit of FINOS's own Interval box no longer reaches the chart. I typed `1d` and the box reverted to `5m` within 3 s; the chart stayed on 5m. The cause is likely that the card's saved state wins over the param (`client/src/components/renderers/ArtsChartsRenderer.tsx:562`, `const interval = state.interval ?? params.interval ?? "1m"`). Before an in-chart change, Interval box edits work (N4). Shot: `N5-3-param-box-interval-1d.png`.

## Other observations

- On the AAPL 1d card the newest bar is dated Sat Dec 5 (O=H=L=C 345.10, Vol 1). The server's AAPL 1d history ends Fri Dec 4.
- The BTC-USD intraday cards show "session: extended hours" in the corner, as the AAPL 5m card does.
- The server's 5m `/series` with no start date (a one-year window) returns no bars, with cache error "HTTP 400" from the upstream provider. The card asks for a short window and is not affected.

## Teardown

- Both stacks are down with their volumes removed.
- The five images and the build folders are removed.
- STACK is clean at 5274d552 and the FINOS clone at 688a52df.
- WIDGET's branch moved to 706c3ecf during the run (another session) and its tree is clean. This run's package and the vendored copy are from df87809.
- The Funnel still points at port 18091.


# Overnight live run 2 (2026-12-06, Sunday, 07:53–09:20 UTC)

Heads under test: WIDGET d01a3d2, STACK 77c789c2, HOST 584156d1, FINOS 688a52df. Everything was built from `git archive` of those heads. The widget package was built at 02:48:04, after the d01a3d2 commit at 02:46:02. plugin_check passed with digest `sha256-VDZUutaZ7wdn-_cLlgdfXK5CT7163_uem0esfo0ra3Q`, which was pinned, approved, enabled and granted. FINOS ran on fresh volumes, and each item used a new dashboard and card.

During the run, WIDGET HEAD moved to 630f648 (2eabba3, dc14d64, 630f648), committed by another session. Those commits were not tested.

Shots are in `shots-overnight-2/` and raw answers in `overnight-run-2-raw/`. For each history item, the raw folder holds the card's `op: series` request and its response, plus the chart server's own answer to the same query. Those answers are `*-server-*.json`, fetched inside the stack.

## Part A: FINOS

**A1: PASS.**
- Chart 1d → 5min: the box reads `5m` after 8 s.
- Typed `1d` in the box: per-second readings over 10 s were `1d/5m` and then `1d/1d` nine times. Still 1d after a reload.
- Chart → 15min: the box read `15m/15m` at every second for 15 s, with no ping-pong. Still 15m after a reload.

**A2: FAIL.**
- The first shot, at 6 s, already has a full year of bars. The header price shows.
- The last bar is Saturday **Dec 5**: O=H=L=C 345.10, Vol 1. The footer says "last bar Dec 5 EST". Friday Dec 4 (345.87, 34M) comes just before it.
- The card's history answer (`A2-AAPL-1d-series-01.json`) ends on Dec 4, and so do the server's GET and POST.
- The stub comes from the stream. The first `arts_chart_ws` frame is a candle snapshot holding one candle at time 1796428800 (Dec 5 00:00 UTC) with volume 1.0 (`A2-AAPL-1d-stream-frames.json`).
- Cause: defect D1. The 9190d54 filter needs an exchange calendar, and the card never gets one.

**A3: PASS on 3/3 loads.** Each load made series ×1, ta_snapshot ×1, ta_registry ×1 and symbol_meta ×1. All three answers had 1536 bars, from 12-01 00:00 to the current bar, with no gaps or duplicates.

**A4: Mixed.** The card was BTC-USD 1m. The chart server was stopped for 90 s after 5 min.
- Kept during the outage: the bars, the right edge and the header. The header kept describing the last drawn bar (03:10, Vol 1.1M at +20 s and +80 s). The footer read "last bar 03:10 EST".
- **SMA(20) and RSI(14) vanished** during the outage. Their readings showed "—" and the RSI pane emptied (D2).
- Recovery: no gap and no duplicate. Candle frames from 08:20 to 08:28 have no missing minute. The reconnect snapshot covered 07:53–08:27, across the 08:25:49–08:27:20 outage (A4c).
- The view followed the live edge: 03:12 at +30 s, then 03:13.
- The card made exactly one history read during the outage, a 502 at stop time. It made **none after recovery**. "History unavailable, retrying: the data connection could not be reached" stayed on screen for 90 s or more while the card read Live (D3).
- Scrolled back (second pass): the range was kept during the outage. After recovery the view re-zoomed: the empty margin on the left was gone and the bar spacing changed (D4).
- Shots: `A4-{live,back}-{t-10s,t+20s,t+80s,recovery+30s,recovery+90s}`, `A4c-*`.

**A5: PARTIAL.**
- Setup: the chart server was stopped and the page reloaded, so the card mounted with the server down. The server was started again 20 s later.
- During the outage the card showed only "Disconnected" with empty readings. **The "History unavailable, retrying" note never appeared.**
- History was drawn 11–12 s after the upstream returned (series read at +11 s, HTTP 200).
- The studies came back wrongly laid out, and were still wrong at 90 s:
  - RSI was drawn inside the price pane on a 0–400 scale, so the price was flattened.
  - Volume had its own pane with a second time axis.
  - The SMA and RSI chips were missing, and the card read "2 series" (D5, `A5-1-upstream-back-90s.png`).

**A6: PARTIAL.**
- Performance anchors on AAPL 5m:
  - `Q-1` resolves (reads −2.40).
  - `T@14:00` is accepted with no refusal. It reads "—", because 14:00 today is after the last bar.
  - `session_open` shows **anchor "session_open" does not resolve** (D1).
- On BTC-USD, `session_open` is refused with that same note, which is the expected PASS.
- Range dialog: its hint lists `now-5d`, `T-1mo`, `session_open`, `Q-1`, an ISO date and `today-7d .. today`.
  - Five apply, giving footers 12-01, 11-06, 07-01 (with "Range limited to 2026-07-14 at this interval"), 11-02 and 11-29, each "to 2026-12-06".
  - `session_open` gives "not a date" and Apply stays disabled on AAPL (D1).

**A7: PARTIAL.** The viewport was 1400×900 and the FINOS card was resized to 329×410, about BDOBB's 10×14 card, since FINOS has no 10×14 unit. The price was changed to Line (Change → Line), and P1 was dragged below P3. The editor then listed P1 Volume, P2 RSI, P3 Line.
- The price pane was never the one hidden; volume and RSI went first.
- With the pills off, the status bar says "1 pane hidden: card too small" at heights 340, 300 and 260. At 250 it says "2 panes hidden".
- The time axis was byte-identical before hiding and after the pane returned (md5 9a4197fbdc both times).
- The dragged scale stayed after a resize. My drag landed on the RSI scale, not the price scale; that scale stayed squashed (`A7-9`, `A7-10`).
- **The price line is still drawn at the top**, although its chip reads P3·R and the editor lists it last (D7, `A7-2-big-line-price-bottom.png`).

**A8: PASS.**
- EMA(50) add and remove: the chips after removal were identical to the default set.
- `AAPL,MSFT` + Performance: two lines on the left % scale, with tags 9.0% and −9.0%. They are still there after a reload.
- Today's BTC 1d bar on the card was O 43,019.67, H 44,387.29, L 42,935.33. The server at the same time gave the same values. The close was live: 43,966.79 on the card against 43,958.62 two minutes later on the server.
- invalid_args or out_of_scope across the whole console log: 0.

**A9: PASS.**
- BTC-USD 1d has a 2026-12-05 bar on both the card and the server: O 45,358.29, C 43,018.34, 84.4B.
- After the outages, I made six 5m answers: the first load and 5 reloads. All six end at the current 5-minute bar (08:45, then 08:50), with a largest gap of 5 min and zero duplicates. None ends early.

## Part B: BDOBB browser mode

Browser mode came up in about 15 minutes, following the setup of the 2026-12-05 evidence doc:
- `pnpm build:web` with an existing wasm-bindgen 0.2.128, `PREVIEW_CHARTS=true` and `createPreviewServer` in process.
- A synthetic session and the stack's own funnel-gateway, run with its own settings on loopback port 18191, not 18091.
- A TLS pipe on loopback port 10000, and two `.test`/`ts.net` names mapped to loopback in headless Chromium.
- The test wrote no repo files and did not touch Tailscale or the Funnel.

**B1: PASS.** The card drew BTC-USD 1m with price, SMA, volume and RSI and read Live. 138 candle frames arrived in 30 s, then 225 by 50 s.

**B2: FAIL.** The in-chart change to 5min does not stick. At 2.5 s through 15 s the chart and the box both still read 1d, and after a reload too. The 5m socket was closed before it connected, the frame was reloaded, and there were 10 `series` POSTs in 21 s (D8). The host box changing it back could not be tested.

**B3: PASS.** The chart draws AAPL and the box keeps `AAPL,MSFT`, also after a reload.

**B4: PASS.** EMA(50) adds to P1 and the Studies box gains `ema:period=50`. Removing it brings back the original chips and Studies value.

**B5: PASS.** Two Performance lines on the left % scale, with tags 9.0% and −9.0%.

**B6: Mixed.**
- Removing Volume with its × chip works.
- At a height of 200, RSI hides and its chip reads "hidden: card too small". At 530 it comes back with the same time axis (md5 equal).
- **The scrolled-back view is NOT kept across a reload.** The axis md5 was 1ac5…, then 709a… after scrolling, then 1ac5… again after the reload, which is the default range.

## Defects

- **D1 (STACK): no exchange for the card.** The chart server answers `op: symbol_meta` with `[]` every time (`v12/arts-charts/source/server/arts_charts/query.py:52-55`, marked "shortcut"). live-grid's `/symbol_meta` has no `asset` field either (`live-grid/app/main.py:652-659`). As a result `exchangeFor` returns null and the calendar is null. That leads to:
  - The 9190d54 closed-day filter is skipped (`ArtsChartsRenderer.tsx:777`), so the Saturday AAPL stub stays.
  - `session_open` is refused for AAPL, both as a Performance anchor and as a range end.
  - The header shows no name or logo.
- **D2 (WIDGET):** during a chart-server outage, the SMA and RSI lines and their readings disappear.
- **D3 (WIDGET):** after recovery, history is not read again for at least 90 s, and the "History unavailable, retrying" note stays up while the card reads Live.
- **D4 (WIDGET):** a scrolled-back view is re-zoomed when the stream recovers.
- **D5 (WIDGET):** a card that mounts during an outage comes back with RSI in the price pane, the price flattened, and a second time axis. Untested commit 2eabba3 ("the study registry read gives up after 30 s") may be related.
- **D6 (WIDGET):** the "History unavailable" note does not show while history fails at mount.
- **D7 (WIDGET):** the price is still drawn at the top after the layout editor moves it to P3.
- **D8 (BDOBB browser mode):** an in-chart interval change is reverted to the box's value.

Also seen (not defects for this brief):
- Changing params during setup reads the same `series` twice (AAPL 1d and BTC 1d). A steady load reads it once.
- 1m history volume is still mostly 0 with occasional bursts (N2).
- B6's reload resets the view; whether it should be kept is for you to decide.

## Not measured

- A4: duplicates were checked from the stream data, not from drawn pixels; the wheel zoom anchored away from the live edge.
- A7 was run on a FINOS card of about 10×14 size, not a BDOBB card.

## Teardown

Teardown is done:
- Zero finoscheck containers, volumes and images remain.
- The stack, FINOS and host exports, the build folders and the TLS key are deleted.
- `bm/` keeps the driver (`bm.mjs`), its run log and the console log, with no secrets.
- The Funnel still points at 18091.

At the end of the run all three repos were clean, but other sessions had moved their HEADs: WIDGET to 630f648, STACK to b0f3fb99 and HOST to f3518d94. None of those commits were tested.

Controller note: the three widget commits named above as untested (2eabba3, dc14d64, 630f648) are batch ON-5 of the same overnight work. They are packaged but have had no live run.


# Overnight run 3: outage re-check (2026-12-06, 11:30–12:05 UTC)

Heads: WIDGET 630f648, STACK b0f3fb99, FINOS 688a52df. HOST f3518d94 was not used, since this run is FINOS only.

All three were built from `git archive` of those exact shas:
- The widget package was built from the archive with `pnpm build:plugin`.
- plugin_check passed with digest `sha256-DR6Iw52rPdAMzCUk2T8_Wc-7NyuAXo-tferlDgWxTyg`, which was pinned, approved, enabled and granted.
- FINOS ran on fresh volumes, and each item used a new dashboard and card.

Shots are in `shots-overnight-3/` and raw files in `overnight-run-3-raw/`. The raw folder holds the card's `series` bodies (`R1-series-*`, `R2-series-*`) and the R2 console log.

Result: none of D2–D7 changed with the 2eabba3, dc14d64 and 630f648 batch.

## Verdicts

- **D2: FAIL.** R1 used a BTC-USD 1m card, live for 5 min, then scrolled back; the chart server was stopped for 90 s.
  - At t−5 s the readings were SMA(20) 45,074.31 and RSI(14) 56.56.
  - At t+20 s and t+80 s both read "—", the SMA line was gone and the RSI pane was empty.
  - The candles, the header bar (06:52) and the right edge held.
  - Both studies were back 30 s after recovery (SMA 45,089.44, RSI 49.95).
  - Shots: `R1-t-5s`, `R1-t+20s`, `R1-t+80s`.
- **D3: FAIL.**
  - Requests from the stop on: `series` 502 and `ta_snapshot` 502 at 11:52:40, the moment of the stop, then `ta_snapshot` 503 at 11:53:40. That is **zero `series` reads after the 11:54:10 restart**, through to +175 s.
  - "History unavailable, retrying: the data connection could not be reached" was **absent during the outage**. It **appeared after recovery** and was still showing at +30, +90 and +175 s, while the card read Live and drew live bars.
  - The log line "cleared by +0 s" is a sampling artefact: the note had not appeared yet at the first sample.
- **D4: FAIL.**
  - The time-axis strip md5 was 9f4c… when scrolled back at t−5 s, 3bbd… during the outage and 98b2… after recovery, unchanged from +30 s to +175 s.
  - Before the stop, the bars start a third of the way in, with empty space to the left: "Dec 2026" sits at x≈403 and the right edge is about Dec 4 16:00.
  - During the outage the view is the same apart from a small shift, because the RSI pane emptied.
  - After recovery the view is re-zoomed: Dec 1 is at the left edge ("Dec 2026" at x≈118), the margin is gone and the bar spacing changed.
  - The view did not jump to the live edge.
  - Shots: `R1-t-5s`, `R1-t+80s`, `R1-recovery+90s`.
- **D5: FAIL.** R2: the card was mounted while the chart server was down (page reload), and the server was started 20 s later. At +15, +30, +60, +90 and +120 s the card looked the same:
  - RSI was drawn **inside the price pane**, on a 0–400 price scale, so the candles were flattened into the top band.
  - Volume sat in its own pane with a **second time axis**, making two in total.
  - Chips present: Candlestick (P1·R) and Volume (P2·R) only, with no SMA or RSI chip, and the card read "2 series". The SMA line was drawn anyway.
  - Read order after the reload:
    - At 11:58:03–04, everything failed: `series` 502 twice, `ta_snapshot` 502 and 503, `ta_registry` 502, `symbol_meta` 502.
    - After the 11:58:23 start, the only read was `series` at 11:58:34, which returned 200.
    - **`ta_registry` was never asked again**, and there was no `ta_snapshot` for 120 s.
  - The console logs "ta_registry unavailable from Art's Charts: the data connection could not be reached" once, at 11:58:04.529 (`R2-console.log`).
  - The likely cause is the registry read failing at mount with no retry, so the studies are placed without the registry. That is inferred from this request order, not instrumented.
- **D6: FAIL.** The "History unavailable" note was sampled every 2 s for the 20 s outage and was empty every time. The card showed only "Disconnected" with empty readings (`R2-1-outage-20s`).
- **D7: FAIL.** R3 used the layout editor:
  - Before the move it lists P1 Price (Candlestick, SMA(20)), P2 Volume, P3 RSI(14).
  - After dragging P1 below P3, it lists P1 Volume, P2 RSI(14), P3 Price (Candlestick, SMA(20)), and the chips read P1·R Volume, P2·R RSI(14), P3·R Candlestick and SMA(20).
  - The price is still drawn at the **top**, with volume and RSI below it.
  - After a reload the editor list and the chips are identical, and the price is still drawn at the top.
  - Shots: `R3-1-editor-after-drag`, `R3-2-applied`, `R3-3-after-reload`, `R3-4-editor-after-reload`.

## Not measured

- The cause of D5 is inferred from the read order and console. The widget was not instrumented.
- No duplicate or gap check this time; run 2 showed none.
- D1 (STACK `symbol_meta`) was not re-checked, though AAPL cards still showed the Saturday Dec 5 stub.
- Browser mode was out of scope.

## Teardown

Teardown is done:
- Zero finoscheck containers, volumes and images remain.
- The stack, FINOS and widget exports and the build output are deleted.
- The Funnel still points at 18091.
- A scan of the outputs found zero secrets and zero IP addresses.

At the end of the run all three repos were clean. Other sessions had moved WIDGET to affa445 and HOST to 3db5494c; neither was tested. STACK was still at b0f3fb99.


# Live run 4: D1–D8 fix check (2026-12-06, 13:05–13:58 UTC)

Heads: WIDGET 9863921, STACK 0838f52d, HOST 5c456ae7, FINOS 688a52df.

All four were built from `git archive` of those exact shas:
- Every build exited 0: widget `build:plugin`, the four stack images, FINOS web and api, and HOST `build:web`.
- plugin_check passed with digest `sha256-fYVd0uj7tLGE7WkDWXLFltzEqiD4jbKNJtk7gSblCkQ`, which was pinned, approved, enabled and granted.
- FINOS and the stack ran on fresh volumes, and every item used a new dashboard and card.
- Browser mode used the kept `bm/` driver with the run 2 setup.

Shots are in `shots-overnight-4/` and raw files in `overnight-run-4-raw/`. The raw files are the step logs, the `series` and `symbol_meta` bodies, the V2 stream frames and the BDOBB console and socket logs.

Result: D1–D8 all pass. There is one new defect, N1, which brings D1's symptom back when the card mounts during an outage.

## Verdicts by defect

- **D1: PASS.**
  - AAPL 1d ends on the Dec 4 (Friday) bar, with no Saturday stub.
  - The header shows "Apple Inc." and the logo.
  - The `symbol_meta` answer for AAPL is `{symbol, asset:"us", name, logo_url}`. `logo_url` is a `data:image/png;base64` URI (4,646 chars), and no `http(s)` URL appears in any answer.
  - BTC-USD answers `asset:"crypto"` with `logo_url:null`. ES=F and EURUSD=X answer `{symbol}` only, with no exchange, and both cards draw.
  - Timing:
    - Cold, the frame mounted at 13:08:10 and the answer came at 13:08:12.07, about 2 s. The request itself took about 1 s, sent 13:08:11 and answered 13:08:12.
    - Warm (reload), the answer came 74 ms after the first request.
- **D2: PASS.** At t−5 s the readings were SMA 46,627.66 and RSI 53.40. They were identical at t+20 s and t+80 s, and the RSI pane stayed drawn (`V2-t+80s`).
- **D3: PASS.**
  - The server was restarted at 13:22:45, and the first `series` read was at 13:23:00 (+14.7 s), status 200.
  - "History unavailable, retrying…" showed during the outage and cleared between +15 and +20 s.
  - The stream showed no missing minutes from 13:16 to 13:24, and the drawn bars had no duplicates.
  - Today's 1d volume on the card is 51.33B, read from the axis label; the server says 51,330,150,400. It is not double counted.
- **D4: PASS.**
  - The axis md5 when scrolled back (bf53085039) is the same at +30, +90 and +175 s, and the edge bars stayed at 08:21 .. 16:23.
  - The md5 differed only during the outage (4abca202bc), because the footer gained a "last bar" line. The edges were unchanged.
- **D5: PASS.** In V3 the card mounted with the server down.
  - `ta_registry` was retried with backoff: 13:28:04 502, :06 503, :10 503, :18 502, then :34 200 (server started 13:28:23).
  - From +30 s on, RSI sits in its own pane on 0–100, there is one time axis, and all four chips show with "4 series".
- **D6: PASS.** "History unavailable, retrying: the data connection could not be reached" showed from +2 s through the 20 s outage (`V3-1-outage-20s`).
- **D7: PASS (wording).**
  - The grips read "Renumber P1/P2/P3", and the editor note says "Dragging a grip renumbers panels; where a panel is drawn is set by its Dimensions."
  - After moving P1 below P3, the list reads P1 Volume, P2 RSI(14), P3 Price (Candlestick, SMA(20)), and the chips read P1·R Volume, P2·R RSI(14), P3·R Candlestick and SMA(20).
  - The price is still drawn on top, which the note now says is expected. All of this is the same after a reload.
- **D8: PASS** (BDOBB, W1).
  - After the in-chart change to 5min, the box and chart both read 5m at 2.5 s and 15 s, and 5m after a reload. There was 1 `series` POST in the first 20 s.
  - The host sent one message carrying `params` during the change: `{"t":"echo","traits":{"params":{"symbol":"BTC-USD","interval":"5m"}}}`. There were zero frame document loads, so the frame was not reloaded.
  - Typing 1d in the host box sent one `{"t":"push",…"interval":"1d"}`, and the chart followed.

## Verdicts by item

- **V1: PASS, with a note.** `session_open` on AAPL is accepted, both as a Performance anchor (no refusal) and as a range end. On BTC-USD it is refused: the chip reads `anchor "session_open" does not resolve`, and the range dialog greys out Apply with "not a date".
  - Note: on this Sunday, AAPL `session_open` resolves to Mon Dec 7 09:30, which is in the future. The range end shows `2026-12-07T09:30`, and the Performance line is empty, reading "—". This was not judged a defect; it needs a decision.
- **V2: PASS** (D2–D4 above).
- **V3: PASS** for D5 and D6, but see N1.
- **V4: PASS** (D7 above).
- **V5: PASS.**
  - A1: after the in-chart change to 5m, the box follows. Then box 1d drives the chart to 1d within 1 s with no ping-pong, and holds after a reload. Chart 15m follows for 15 s and after a reload.
  - EMA(50) add and remove left the chips identical to the default.
  - `AAPL,MSFT` Performance draws two lines on the left scale (9.38 and −8.90) and survives a reload.
  - The console shows 0 invalid_args and 0 out_of_scope.
- **V6: the host never gave up within 5 min.**
  - With the server stopped for 300 s, the card held "History unavailable, retrying…" and "Disconnected" the whole time, and never showed a stale or closed state.
  - The socket reopened every 15 s, `ta_snapshot` was retried every 60 s and `series` at +2 min.
  - After the start, `series` returned 200 at +15 s and the note cleared by +30 s.
- **W1: PASS** (D8 above).
- **W2: PASS from the host side, FAIL from inside the frame.**
  - Setting `iframe.src = iframe.src` on the host gave a second handshake (`t:"load"`), the four reads, and the card drew (`W2B-host-frame-reload`).
  - Calling `location.reload()` inside the plugin frame got a 403, and Chrome blocked the error page because of `frame-ancestors 'none'`. The host then removed the iframe and the card read "Not responding" with no recovery in 25 s (`W2-frame-reloaded`).
  - This is the path DevTools "Reload frame" would take. The `/plugin-shell` route is at `host-src/web/server.mjs:371`. Which earlier check returned the 403 was not traced.
- **W3: PASS.**
  - B1: BTC-USD 1m is Live, with one socket and 239 candle frames after 50 s.
  - B3: AAPL,MSFT draws, before and after a reload.
  - B4: EMA(50) add and remove leaves the chips the same as before.
  - B5: Performance draws two lines.
  - The AAPL header shows "Apple Inc." and the logo as a `data:image/png` URI.
  - The console shows 0 invalid_args and 0 out_of_scope.

## New defect

- **N1: `symbol_meta` is never retried after a failure at mount.**
  - In V3, `symbol_meta` returned 502 at 13:28:04 and was never asked again. After recovery the AAPL card had no name or logo (an "A" placeholder).
  - Without an exchange, the card drew the Saturday "1d @ Dec 5" stub (O=H=L=C 345.10, Vol 1), with SMA and RSI reading "—" (`V3-2-recovery+120s`). That is D1's symptom again.
  - Cause: `widget-src/client/src/components/renderers/ArtsChartsRenderer.tsx:1602-1629`. The catch (1620-1623) sets meta to null, and the effect depends only on `[backend, symbol, widget.id]`, so nothing re-runs it. `ta_registry` now has a retry, but this read does not.

## Minor observations

- In W1, a stale 5m `series` result (id 6) reached the frame 70 ms after the 1d push. The chart stayed on 1d, so it did no harm.

## Not measured

- The cold symbol_meta timing is taken from the frame's first console line, not an instrumented mount mark.
- D4 bar spacing was compared by axis md5 and edge bars only. The edge bars show time of day without a date.
- The D2 SMA line was not checked by eye during the outage at that zoom. Its reading held.
- The cause of the W2 403 was not traced.
- The DST and holiday behaviour of `session_open` was not exercised.

## Teardown

Teardown is done:
- `down -v --remove-orphans` ran for the gateway, the stack and FINOS. Zero finoscheck containers, volumes and images remain, including the `finoscheck-workspace-*:local` images.
- The stack, stack-src, widget-src, host-src and finos folders and the widget logs are deleted, as are `bm/key.pem`, `bm/cert.pem` and `bm/gateway-config`.
- A scan of this report and the 54 raw files found zero secrets (7 checked: the gateway, chart and OpenBB values and the admin password) and zero IP addresses.
- The repos are clean and at the tested heads: WIDGET 9863921, STACK 0838f52d, HOST 5c456ae7.
- `tailscale funnel status` still shows :18091. The FINOS ref clone is kept.
- The kept `bm/bm.mjs` driver gained four steps: W1 instrumentation (a frame-load and MessagePort `params` log), W2, W2B and W3H.


# Live run 5: N1 fix check, FINOS only (2026-12-06, 14:05–14:35 UTC, Sunday)

Heads: WIDGET 4915ca9, STACK 2bc52db5, FINOS 688a52df. HOST 25880cba was not used, since this run is FINOS only.

All three were built from `git archive` of those exact shas:
- Every build exited 0: widget `build:plugin`, the three stack images, and FINOS web and api.
- plugin_check passed with digest `sha256-IuZIee7U72KsjGj3BqaaBxp7cRTjlJUJZlnKDwpI7sk`, which was pinned, approved, enabled and granted.
- FINOS and the stack ran on fresh volumes, and every item used a new dashboard and card.

Shots are in `shots-overnight-5/` and raw files in `overnight-run-5-raw/`. The raw files are the step logs, the `series` and `symbol_meta` bodies, the X3a stream frames and the console log.

It is Sunday, so the last AAPL trading day is Friday Dec 4. The server's AAPL 1d also ends on 2026-12-04.

Result: X1, X2 and X3 pass. There are two observations; neither is a defect at the end state.

## Verdicts

- **X1 (N1): PASS.** The default AAPL 1d card (SMA(20), RSI(14)) was mounted by a page reload with the chart server down. The server was started 20 s later, at 14:13:24.
  - `symbol_meta` reads: 14:13:05 502, :07 503, :11 503, :19 502, then 14:13:36 200. That is a retry at +2, +4, +8 and +16 s.
  - After recovery, with no reload:
    - The last bar is "1d @ Dec 4" (345.87, Vol 34M), with no weekend stub, and the footer reads "last bar Dec 4 EST".
    - The header shows "Apple Inc." and the logo as a `data:image/png` URI.
    - SMA(20) reads 351.12 and RSI(14) 46.95.
    - RSI sits in its own pane on 0–100, there is one time axis, and all four chips show with "4 series" (`X1-3-final`, and from +60 s on).
  - The note showed from +2 s through the outage and cleared by +30 s.
- **X2: PASS.** An AAPL 1d card, live, had the server stopped for 90 s and then started (14:16:12 to 14:17:43).
  - Sampled every 10 s during the outage and every 15 s after: the bar stayed "1d @ Dec 4", the name and logo stayed, the footer kept "last bar Dec 4 EST", and the SMA (351.12) and RSI (46.95) readings stayed. No stub appeared at any sample.
  - The history was re-read: the first `series` after the start came at 14:17:58 (+14.6 s), status 200. The note cleared by +15 s.
- **X3: PASS.**
  - BTC-USD 1m outage hold, the same as run 4's V2:
    - SMA 45,996.37 and RSI 44.24 held from t−5 s through t+80 s.
    - The first `series` came at +14.8 s, and the note cleared between +15 and +20 s.
    - The axis md5 (44dc2f25b3) and the edge bars (09:25 .. 17:07) were the same before and after recovery.
    - The stream had no missing minutes from 14:20 to 14:29, and there were no duplicates.
    - Today's 1d volume is 48.82B on the card's axis label and 48,815,742,976 on the server, so it is not double counted.
  - AAPL fresh load:
    - Cold, the frame mounted at 14:11:21 and `symbol_meta` answered at 14:11:22.31, about 1.3 s.
    - Warm (reload), the answer came 54 ms after the first request.
    - The answer's keys are `symbol, asset, name, logo_url`, with no http(s) URL in it.
  - The console log for the whole run (X3b, X1, X2, X3a) has 0 invalid_args and 0 out_of_scope.

## Observations

- **O1: X1 shows D5's old layout briefly after recovery.**
  - `ta_registry` was still answering 503 at its +16 s retry (14:13:35), even though `symbol_meta` got 200 in the same second. The next retry came 32 s later, at 14:14:07, and got 200.
  - Until then the card read "2 series": no SMA line, no RSI pane, and Volume in its own pane with a second time axis (`X1-2-recovery+15s`, `X1-2-recovery+30s`).
  - It was correct from +60 s on. The gap is the retry backoff doubling while the server's registry was still starting.
  - In run 4 the registry answered at the +16 s retry, so this did not show.
- **O2: X3a at +175 s, the header reads "—" for SMA and RSI.** The newest bar, 1m @ 09:30 (Vol 22K), had just opened. The axis tags still carry SMA 45,978.63 and RSI 43.00, and both lines and panes are drawn. This is consistent with the study update for a brand-new bar not having arrived yet; run 4 did not sample at a minute rollover.

## Not measured

- The cold timing is taken from the frame's first console line, not an instrumented mount mark.
- No trading-day check, since it is Sunday.
- O2 was not re-sampled a few seconds later to confirm the readings come back.
- Why `ta_registry` returned 503 at 14:13:35 (O1) was not traced in the server.

## Teardown

Teardown is done:
- `down -v --remove-orphans` ran for the stack and FINOS. Zero finoscheck containers, volumes and images remain, including the `finoscheck-workspace-*:local` images.
- The stack, stack-src, widget-src and finos folders and the widget logs are deleted.
- A scan of this report and the 36 raw files found zero secrets (7 checked) and zero IP addresses.
- The repos are clean and at the tested heads: WIDGET 4915ca9, STACK 2bc52db5, and HOST 25880cba, which was untouched.
- `tailscale funnel status` still shows :18091.
- The FINOS ref clone and the `bm/` driver are kept.


# Live run 6: the checks never measured, FINOS only (2026-12-06, 15:25–16:20 UTC, Sunday)

Heads: WIDGET 4915ca9, STACK 2bc52db5, FINOS 688a52df. HOST 25880cba was not needed.

All three were built from `git archive` of those exact shas:
- Every build exited 0: widget `build:plugin`, the three stack images, and FINOS web and api.
- plugin_check passed with digest `sha256-IuZIee7U72KsjGj3BqaaBxp7cRTjlJUJZlnKDwpI7sk`, which was pinned, approved, enabled and granted.
- FINOS and the stack ran on fresh volumes.

Shots are in `shots-overnight-6/` and raw files in `overnight-run-6-raw/`: `Y1.log`, `Y1-A-spec.json`, `Y1-server-doc.json`, `Y3*.log` and `Y3-*.json` (the per-process CPU samples), and `console.log`.

## Y1, saved-chart restore: PASS for opening a saved chart; the FINOS card itself cannot save one

**How the widget saves in FINOS.** The plugin build gives the renderer no `chartsFetch`, so `useChartDocument` is off. A FINOS card never creates or updates a `charts/<uuid>` document; it can only open one, through its "Saved chart ID" param, which reads `charts/<id>` (`widget-src/client/plugin/entry.tsx:165-196`). There are two other ways card state persists:
- **The card's own state.** Every edit is saved by FINOS's dashboard sync (`POST /app/dash/sync`, 17 posts over the run).
- **Edit layout → "Save as macro…"** (dialog button "Save macro"). The macro is written into the card's own `state.files` (`chart-layouts.json`) and travels in the dash/sync body: 3 posts carried "Y1" and `chart-layouts`. No chart-server traffic results.

**Card A** (AAPL 1d):
- I added EMA(50), changed the interval in the chart to 1h, dragged the chart and set P1's height from 70% to 60% in the layout editor's Dimensions tab, which accepted it. Then I saved the macro "Y1".
- After a page reload, everything was kept: Interval 1h, Studies `ema:period=50,rsi:period=14,sma:period=20`, the five chips with EMA(50) on P1, the same axis md5 (f1a092fcc4) and edges (1h 07:00 .. 17:00), and "Y1" in the Layout list.

**Card B** (a new card on a new dashboard):
- Its Layout list is only `<Chart Specific>`, so the "Y1" macro is not there. Macros live per card in FINOS, not in a shared library.
- To test opening a saved chart, I posted a `chart/1` document straight to the chart server (`POST /charts`, revision 1), built from card A's "{ }" spec. This is the same body shape BDOBB or Rita would save; the FINOS card can't.
- Setting B's "Saved chart ID" to that uuid made one `charts/<uuid>` read. Restored:
  - symbol AAPL, interval 1h;
  - all five series with their params: SMA(20), EMA(50) and RSI(14) at their periods, and volume;
  - the panel layout, including P1 at 60%;
  - the axis md5 f1a092fcc4, identical to card A (`Y1-B1-opened-saved-chart`).
- After a reload, B is unchanged.

**Not restored:**
- The visible scroll position. The document has no field for it, and its `range` was null.
- My drag on card A didn't visibly change the edges (A before and after, and B, all show 07:00 .. 17:00), so whether a real scroll survives is not shown.

**Symbol differs (card C).**
- With MSFT in the Symbol box, opening the saved chart replaced the box with AAPL and drew AAPL 1h with the saved layout.
- Retyping MSFT afterwards kept the saved interval and studies on MSFT.
- So the saved symbol wins over the card's box, unless the box is group-bound. None was bound here.

## Y2, Rita chat: NOT MEASURED (nothing to run it against)

Spec acceptance item 2 ("a Rita snapshot answered in chat as a reference, with the saved chart opening in a card") is a **BDOBB** check: Rita is BDOBB's assistant, relayed by HOST's `relayRita`. In the FINOS build under test:
- **The assistant is off.** Our compose override leaves out the `agent` services, `fc.sh` sets `AI_COPILOT_ENABLED=false`, and the console reports "urls.ai is empty — AI/copilot features will fail".
- **No model is configured.** `agent/.env` has every model setting empty: `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OLLAMA_BASE_URL` and `DEFAULT_MODEL`. I added no credentials.
- **No tool for it.** Even with a model, FINOS's agent has no tool for Art's Charts (no `snapshot_chart`, no `charts/<id>` reference). `snapshot_chart` is a chart-server tool that Rita calls (`stack-src/v12/arts-charts/source/server/arts_charts/snapshots.py`, `chart_tools.py`).

To run this in FINOS, three things would be needed:
1. The agent and agent-mcp services started, with `AI_COPILOT_ENABLED=true`.
2. One provider key or an Ollama URL, plus `DEFAULT_MODEL`.
3. The chart server's MCP endpoint (`/charts/mcp`) registered as a FINOS MCP connection, so the agent has `snapshot_chart`.

Otherwise run it in BDOBB with Rita.

## Y3, CPU: MEASURED

**Method.** This follows the eleventh BDOBB run: CPU seconds over 180 s, starting 60 s after the cards are up, as a percent of one core.
- The process set is the headless Chromium tree, meaning every descendant of the Playwright driver, split by Chromium `--type` from `ps` cputime deltas. There are 5 processes: two of type browser (Chromium's main process and a helper with no `--type` flag), plus GPU, utility and renderer.
- The plugin frames share the renderer process, so a per-frame split isn't available.
- Containers come from three `docker stats` samples, 60 s apart.

The eight-card dashboard needed a 1600×5400 viewport, because FINOS mounts only the cards that are on screen. At 1600×1000 only 2 of 8 iframes existed.

| Set | Chromium total | Renderer | GPU | Browser | Utility |
|---|---|---|---|---|---|
| 1 card AAPL 1d | 0.6% | 0.1% | 0.0% | 0.2% | 0.2% |
| 1 card BTC-USD 1m (crypto only) | 15.1% | 13.0% | 1.5% | 0.3% | 0.2% |
| 8 cards 1d: AAPL, MSFT, TSLA, BTC-USD, ETH-USD, AAPL, MSFT, TSLA | 17.8% | 13.8% | 3.4% | 0.4% | 0.2% |

- It is Sunday, so the equity cards are idle. The AAPL figure is an idle card. In the eight-card set only BTC-USD and ETH-USD tick, so the ticking load there is crypto only.
- Containers (mean of the three samples):
  - One AAPL card: live-grid 8.5%, kdb 1.6%, arts-charts 0.3%.
  - One BTC 1m card: live-grid 5.8%, kdb 16.0%, arts-charts 0.7%.
  - Eight cards: live-grid 12.6%, kdb 31.9%, arts-charts 1.4%.
  - The FINOS api, worker, mysql and valkey were each under 2%.
- For comparison, the eleventh BDOBB run's eight 1d cards used 18.4% of a core across the app's processes, and the spec's client limit is 46%.
- The console for Y1 and Y3 has 0 invalid_args and 0 out_of_scope.

## Not measured

- Whether a real scroll position survives a reload or a restore. My drag didn't move the edges, and the document has no range or scroll field.
- Y2, for the reasons above.
- Per-frame CPU (all plugin frames share one renderer), and CPU at a 1600×1000 viewport with eight cards, where FINOS mounts only two.
- Ticking equities (Sunday).

## Teardown

Teardown is done:
- `down -v --remove-orphans` ran for the stack and FINOS. Zero finoscheck containers, volumes and images remain, including the `finoscheck-workspace-*:local` images.
- The stack, stack-src, widget-src and finos folders and the widget logs are deleted, which also removes the test chart document.
- A scan of this report and the 9 raw files found zero secrets (7 checked) and zero IP addresses.
- `tailscale funnel status` still shows :18091.
- No repo was edited. All three repos are clean, but other sessions moved their HEADs during the run, to WIDGET 5c64d6d, STACK 8e889499 and HOST c797e5a0. Those commits were not tested; this run used the archived shas above.


# Overnight live run 7: Art's Charts 2.0.0 in FINOS and BDOBB browser mode

Run on Sunday Dec 6 2026, about 11:40 to 13:10 EST.

Heads under test, exported with `git archive`:
- WIDGET 5463950
- STACK e19ccd41 (includes the merge of the stack's main branch)
- HOST 351ed1da
- FINOS 688a52df

Plugin digest: `sha256-MhWaQBfc4TljvQEgpTEJZb6_P9IPjV68-NkUhAWIxc4`. It was pinned with `WIDGET_PLUGINS_REQUIRE_PINS=true`, and plugin_check said the server would offer it for approval.

Shots are in `shots-overnight-7/` and raw output in `overnight-run-7-raw/`. Each item ran on a new dashboard and card.

**Result: everything passes except Z1's session_open anchor on a 1d chart (an empty line).** Three smaller observations are listed at the end.

## Merged stack health: PASS

- **Builds:** all exit 0. That covers the four stack images (kdb derived from the chart-647d7df base, funnel-gateway with the lanes context, live-grid, arts-charts), FINOS web and init, the widget, and the host web build.
- **Services:** openbq-api, openbq-kdb, live-grid and arts-charts all came up (openbq-api `(healthy)`, and live-grid-perms exited 0).
  - arts-charts and live-grid logged "Application startup complete".
  - kdb logged no errors.
  - Both HTTP ports answer 401 without auth.
- **Gateway:** the merged funnel-gateway started `(healthy)` in browser mode.

## Part A: FINOS

### Z1 calendar: PASS, except session_open as an anchor on 1d (FAIL)

**symbol_meta for AAPL: PASS.**
- The answer has the keys symbol, asset, exchange (`XNYS`), calendar (`{data, years:[2025,2026,2027]}`), name and logo_url.
- The calendar is 2812 bytes. The whole answer is 7644 bytes from the server (AAPL plus BTC-USD) and 7565 bytes in the card.
- Timing:
  - Server cold read 0.93 s, warm 7 ms.
  - Card cold: 12.2 s from the card's first request to the answer, with the symbol_meta call itself taking 53 ms.
  - Card warm: 74 ms.
- No http(s) URL anywhere in the answer; the logo is a `data:` URI.

**2025 holidays on AAPL 1d: PASS.**
- The server's 1d bars for 2025 have no bar on any Official holiday in the calendar: Jan 1, Jan 9, Jan 20, Feb 17, Apr 18, May 26, Jun 19, Jul 4, Sep 1, Nov 27 and Dec 25. There are no weekend bars (250 bars in 2025).
- The drawn chart over 2025-11-17 to 2026-01-09 shows Nov 26 then Nov 28, and Dec 24 then Dec 26, with no weekend stubs.

**Nov 27 2026 early close: PASS.**
- The calendar marks Nov 27 as `EarlyClose 13:00`.
- On a 15m chart with Regular · XNYS, the card draws 14 bars from 09:30 to 12:45. The footer reads "15min · 2026-11-27 to 2026-11-28 · Regular · XNYS".
- The server agrees: regular session 09:30 to 12:45, and the extended session runs to 16:45.

**session_open as a range end: PASS.** It resolves to 2026-12-04T09:30-05:00, Friday's open (the run day was Sunday). The last drawn 5m bar is 09:30, so nothing is in the future.

**session_open as a Performance anchor: PASS on 5m, FAIL on 1d.**
- 5m: the line has values on 48 bars, from Dec 4 09:45 (−0.29) to 19:55 (−1.37). Bars before the anchor show "—".
- 1d: the line is empty. The legend shows "—" on every bar, Dec 4 included, because the 09:30 anchor falls after the Dec 4 daily bar's timestamp. The brief asks for a non-empty line.

**BTC-USD: PASS.**
- No exchange and no calendar (a 79-byte answer).
- As a Performance anchor, session_open is refused with the chip text `anchor "session_open" does not resolve`.
- As a range end, it is refused as "not a date".

**Re-ask when the first answer lacks the calendar: PASS.** Test setup, with no repo files touched:
1. Paused openbq-api (the calendar source) and restarted arts-charts so it had no cached calendar.
2. Mounted the card. The first answer at 17:03:53 had no calendar.
3. Unpaused openbq-api and restarted arts-charts, which clears its 5-minute outage memory.

The card asked once more at 17:04:03, exactly 10 s later, and that answer had the calendar. The frame loaded only once, so there was no remount.

A first attempt used stop and start in place of pause. The card re-asked on time at +10.0 s, but openbq-api took about 30 s to come back, so that second answer also lacked the calendar. Not a product defect.

### Z2 re-stack: PASS

**Drag Price below RSI:**
- The default card has Price, Volume and RSI(14). After dragging the Price grip ("Move P1") onto RSI, the list reads `P1 · Volume, P2 · RSI(14), P3 · Price`.
- The spec matches: candlestick and SMA on P3, volume on P1, RSI on P2.
- The drawn order matches top to bottom: P1 at 107 px, P2 at 174 px, P3 at 240 px.
- Heights moved with the rows: Price keeps its 70% and goes to the bottom.
- There is one time axis, on the bottom pane.

**Save and reload:** identical spec, drawing and list.

**Alt+↓ twice:** the focused P1 row moved twice (Volume went P1, then P2, then P3). The applied drawing followed: Price is drawn in the middle with one time axis.

**Small card:** I forced the iframe to 240 px tall in the host page (test setup). For Price at P3, P1 and P2, exactly one pane was hidden each time, always Volume. Price was never hidden, there was one time axis, and the card showed "1 pane hidden: card too small". At 420 px nothing needed hiding.

### Z3 outage: PASS

**Z3a, AAPL card mounted while the chart server was down, server started 20 s later:**
- While waiting, the card drew a clean Price + Volume chart with one time axis and the note "History unavailable, retrying: the data connection could not be reached".
- The first good read came 11.1 s after start. ta_registry answered 200 a second later.
- The full layout with SMA and RSI was drawn by the +15 s sample, and samples every 5 s to +90 s stayed clean. Run 5 had about 43 s of broken layout here.

**Z3b, BTC-USD 1m live:**
- **Legend on a just-opened bar:** at +2 s and +10 s after each of three new bars (17:18, 17:19, 17:20), SMA(20) and RSI(14) show values and there is no "—".
- **90 s outage:** "Showing data held from 12:20" appears under "History unavailable, retrying…" (shot `Z3B-1-outage+30s`). Study readings held at SMA 46,690.43 and RSI 42.34.
- **Recovery:** after the server started, the first series read came at +14.5 s, and both notes were gone from +20 s.

### Z4 retry bound: PASS

With only `AAPL,ZZZZQQ` in the box, the card charts AAPL and never reads ZZZZQQ: in 5 minutes it made one series read and one ta_snapshot read. A Performance series is what puts the second symbol into play.

With Performance added, the failing `series ZZZZQQ 1d` read (502) happened twice in 5 minutes, at +6 s and +126 s. That is about one read per two minutes, not every few seconds. AAPL's reads made one call each.

### Z5 regression: PASS

- **Interval:** after an in-chart change to 5m, a box change to 1d, a reload, and an in-chart change to 15m, the box and chart agree within 1 s, with no ping-pong.
- **EMA:** EMA(50) add and remove returns to the default chips.
- **`AAPL,MSFT` Performance:** two lines on the left scale (+9.1% and −9.0%), and they survive reload.
- **Saved chart opened by ID:** card A (MSFT + EMA) was saved as a server document via POST /charts. Opening it by ID on card B shows MSFT and EMA(50).
- **Console:** 0 invalid_args and 0 out_of_scope across all FINOS runs (168 lines).

## Part B: BDOBB browser mode

### W1: PASS

- An in-chart switch to 5min made one series POST and one ta_snapshot, with no frame reload. The box followed to 5m.
- 5m stuck across a page reload.
- Setting the box to 1d made the chart follow.

### W2: PASS

| In-frame reload | At | Result |
|---|---|---|
| #1 | +0 s | Host reloaded the frame (2 loads); card drawn again after 18 s |
| #2 | +75 s | Same; drawn again after 18 s |
| #3 | +150 s | "Not responding" from +18 s, never drawn again |

On the third reload the user sees only the card header and the plain text "Not responding", with no retry control (shot `W2X-3`). A page reload restored the card in 20 s.

### W3: PASS

- **Name and logo:** AAPL header shows "Apple Inc." and a 200×200 `data:` logo.
- **Calendar:** the BDOBB symbol_meta answer for AAPL has XNYS and calendar years 2025 to 2027 (7341 bytes, no URLs); MSFT likewise. The Session buttons appear only on intraday intervals (`exchange={intraday ? exchange : null}`, ArtsChartsRenderer.tsx:3769), so the 1d settings panel has none. That is by design.
- **Re-stack by drag:** with both rows on screen, dragging Price onto RSI gave `P1 · RSI(14), P2 · Price, P3 · Volume`.
  - In the first attempt the RSI row had to be scrolled into view during the drag. The drop then moved Volume rather than Price, but the drawn order still followed the list.
  - The Price grip is 133 px tall, matching its row (which lists four series).
  - I count the first attempt as inconclusive (probably my harness), not a defect.
- **B1:** BTC-USD 1m is live, with the socket receiving candles (134, then 223 frames).
- **B3:** `AAPL,MSFT` survives reload.
- **B4:** EMA add and remove are clean.
- **B5:** Performance draws two lines.
- **Console:** 0 invalid_args and 0 out_of_scope.

## Findings

1. **Defect: session_open as a Performance anchor on 1d draws an empty line.** The anchor resolves to Dec 4 09:30, which is after the Dec 4 daily bar's timestamp, so no bar qualifies. It works on 5m.
2. **Observation: a list symbol that fails gives no reason on its chip.** In Z4, `Performance(list:2, T-3m)` for ZZZZQQ shows "—" in the legend and nothing on the chip.
3. **Observation: an over-long custom range on 15m reports a raw 502.** Leaving a year-long custom range in place and switching to 15m makes yfinance refuse with a 400. arts-charts returns 502, and the card says "History unavailable, retrying: the endpoint answered 502", which doesn't name the cause.
4. **Observation: "Not responding" in BDOBB has no retry control.** A page reload is the only way back. This matches the cap of 2 recoveries in 5 minutes.

## Not measured

Nothing. Two items were measured with test setups, both noted above: the Z1 re-ask (openbq-api paused) and the Z2 small card (iframe height forced).

## Teardown

See the end of this file.

Teardown status: complete.
- `down -v --remove-orphans` run for browser mode, the stack and FINOS.
- The `:finoscheck` and `finoscheck-workspace-*:local` images were removed (6 untagged).
- The stack, FINOS, widget and host exports, the widget logs, and the browser-mode cert, key and gateway-config were deleted.
- Checks after teardown:
  - 0 finoscheck containers, volumes and images.
  - Other sessions' containers untouched (5 still running).
  - All three repos and the FINOS ref clone are clean at the run heads (WIDGET 5463950, STACK e19ccd41, HOST 351ed1da, FINOS 688a52df).
  - Funnel :18091 count 1.
  - The secrets and IP scan of this report and `overnight-run-7-raw/` found nothing.


# Overnight live run 8 (short, FINOS only): daily-bar anchor and Custom-range fixes

Run on Sunday Dec 6 2026, about 13:20 to 13:45 EST.

Heads under test, exported with `git archive`:
- WIDGET dc04b22
- STACK 6ad15f6d
- FINOS 688a52df
- HOST 8bbf1e3d was not needed and not built.

Plugin digest: `sha256-NOb04DVGROqD29BioCeMj_ewxO_dX1yupaeVQjFlqlo`, pinned with `WIDGET_PLUGINS_REQUIRE_PINS=true`.

Every build exited 0: the widget, the kdb, live-grid and arts-charts images, FINOS web and init, and plugin_check. The stack came up healthy (openbq-api `(healthy)`, the rest up).

Shots are in `shots-overnight-8/` and raw output in `overnight-run-8-raw/`. Each item ran on a new dashboard and card.

**Result: the anchor fix and two of the three daily Custom-range cases pass.** Two things fail:
- A same-day Custom range on 1d shows two bars, not one.
- A Performance line rebased on the newest bar draws as a lone point, with no value tags on the scale.

## Q1: `AAPL,MSFT` Performance anchored at `session_open`: the anchor fix PASSES, tag values FAIL

Run on Sunday. session_open is Fri Dec 4 09:30.

| Interval | Base bar | $ymbol (AAPL) | list:2 (MSFT) | Bar before the base |
|---|---|---|---|---|
| 1d | Fri Dec 4 | 0.00 | 0.00 | Dec 3: "—" |
| 1w | week of Nov 30 | 0.00 | 0.00 | Nov 23: "—" |
| 1M | Dec 1 | 0.00 | 0.00 | Nov 2: "—" |
| 5m | unchanged from run 7 | −1.37 at Dec 4 19:55 | −2.17 | before the open: "—" |

**Anchor fix: PASS.** Both lines are non-empty in the legend and rebase on the bar that contains the anchor. In run 7 the 1d line was empty.

On 5m, AAPL reads −1.37, identical to run 7. The scan found 63 bars with a value, against 48 in run 7; this run's scan used a finer 3 px step (run 7 used 4 px), so that count is not a regression.

**Tag values: FAIL.** On 1d, 1w and 1M the base is the newest bar, so each line is a single point. All the chart draws is a dash a few pixels wide at Dec 4 (shot `Q-1-1d-session_open`). The left scale has no value tags and reads "0.0% / 0.0% / 0.0% / −0.0%". The two values can only be read from the legend (0.00 and 0.00). The legend does work as designed: it shows the value at the newest bar.

## Q2: anchor on a holiday (Thanksgiving 2026-11-26), 1d: PASS

- **Base bar:** Fri Nov 27 (0.00 / 0.00), the next trading day. Wed Nov 25 shows "—".
- **Line length:** 6 bars, from Nov 27 to Dec 4. At Dec 4, AAPL reads −3.53 and MSFT −8.69.

## Q3: Custom range on AAPL 1d: (a), (b) and 5m PASS, (c) FAIL

The first and last visible bars were found by sweeping the crosshair across the plot.

| Case | Range | Result |
|---|---|---|
| (a) end mid-day on a past Wednesday, later bars loaded | 2026-11-16 to 2026-12-02T12:00-05:00 | **PASS.** Last visible bar is Wed Dec 2 (12 bars from Nov 16; no Thu Dec 3) |
| (b) start Wednesday 14:00 | 2026-11-25T14:00-05:00 to 2026-12-04 | **PASS.** First visible bar is Wed Nov 25 (7 bars, to Dec 4) |
| (c) start and end on the same day | 2026-12-02T10:00 to 15:00 -05:00 | **FAIL.** Two full bars are drawn, Tue Dec 1 and Wed Dec 2, though the footer reads "1d · 2026-12-02 to 2026-12-02" (shot `Q3-1d-c-same-day`) |
| 5m Custom range | 2026-12-03 10:00 to 12:00 | **PASS.** 25 bars from 10:00 to 12:00, footer "5min · 2026-12-03 to 2026-12-03" |

In (c) the snapped range is a single bar, and the chart seems to need a span wider than one bar to draw it. The preset 1D chip on 1d shows the same two-bar pattern (see Q4).

## Q4: quick regression: PASS

- **Default AAPL 1d:**
  - Name "Apple Inc.", logo 200×200 `data:` URI.
  - symbol_meta: exchange XNYS, calendar years 2025 to 2027, no URLs.
  - Last bars Dec 4, Dec 3, Dec 2 and Dec 1, with no weekend stub.
- **BTC-USD 1m live:** 341 candle frames in 75 s, and the newest bar moved from 13:40 to 13:41.
- **Preset ranges on 1d:**

  | Chip | Visible bars |
  |---|---|
  | 1D | 2 (Dec 3 to Dec 4) |
  | 5D | 4 (Dec 1 to Dec 4) |
  | 1m | 19 (Nov 9 to Dec 4) |

  The presets weren't part of this round of fixes. The 1D chip showing two bars matches Q3(c).
- **Console:** 0 invalid_args and 0 out_of_scope (38 lines).

## Findings

1. **FAIL, Q3(c):** on 1d, a Custom range whose start and end fall in the same day draws that day and the day before.
2. **FAIL, Q1 tags:** a Performance line rebased on the newest bar of a 1d, 1w or 1M chart draws as a lone dash with no value tags on the scale. The two values are visible only in the legend.

## Not measured

Nothing.

## Teardown: complete

- `down -v --remove-orphans` run for the stack and FINOS.
- The `:finoscheck` and `finoscheck-workspace-*:local` images were removed (5 untagged).
- The stack, FINOS and widget exports and the widget logs were deleted.
- Checks after teardown:
  - 0 finoscheck containers, volumes and images.
  - Other sessions' containers untouched (5 still running).
  - The repos are clean. Their HEADs had moved to this run's heads (WIDGET dc04b22, STACK 6ad15f6d, HOST 8bbf1e3d); the FINOS ref clone is at 688a52df.
  - Funnel :18091 count 1.
  - The secrets and IP scan of this report and `overnight-run-8-raw/` found nothing.


# Overnight live run 9 (short, FINOS only): one-bar views and axis tags

Run on Sunday Dec 6 2026, about 14:00 to 14:30 EST. Because it is still Sunday, the expected counts from the brief stand: 1D = 1 bar, 5D = 4, 1M = 20.

Heads under test, exported with `git archive`:
- WIDGET 9aa4357
- STACK a2bb5124
- FINOS 688a52df
- HOST 60ef2aef was not needed and not built.

Plugin digest: `sha256-5TdY8Uqt5J48uyWTHtrZmyVD4zSnPKuw-A8TxHaaYXU`, pinned. Every build exited 0 and the stack came up healthy.

Shots are in `shots-overnight-9/` and raw output in `overnight-run-9-raw/`. Each item ran on a new dashboard and card.

Tags are counted by reading the price-axis canvases inside the card and finding filled label boxes, with the mouse moved away so no crosshair label is drawn. The counter found all four tags on a default card (SMA, candle, volume, RSI).

**Result: the same-day Custom range, 1M preset, tag persistence, multi-point tags and regression pass.** Two things fail:
- The 1D preset draws one bar, but it's Thursday's, not Friday's.
- 5D shows five bars, not four.

The session_open tags can't be fully confirmed, because the two lines overlap exactly.

## P1: one-bar views on AAPL 1d: Custom PASS, 1M PASS, 1D FAIL, 5D FAIL

| View | Expected | Measured |
|---|---|---|
| Custom 2026-12-02 10:00 to 15:00 | 1 bar, Dec 2 | **PASS.** 1 bar, Dec 2 (run 8 drew Dec 1 and Dec 2) |
| 1D preset | 1 bar, the last session (Fri Dec 4) | **FAIL.** 1 bar, but it's **Thu Dec 3**. The axis reads "Thu, Dec 3" and the tag shows Dec 3's close, 346.85, while the footer says "1d · 2026-12-04 to 2026-12-06" and the legend shows Dec 4 (shot `P1-1d-1D`) |
| 5D preset | 4 bars | **FAIL as specified.** 5 bars, Nov 30 to Dec 4; footer "2026-11-30 to 2026-12-06". The 5D range now opens on Mon Nov 30, so it covers five sessions |
| 1M preset | 20 bars | **PASS.** 20 bars, Nov 6 to Dec 4; footer "2026-11-06 to 2026-12-06" |
| 5m 1D preset | unchanged | Dec 4, 04:00 to 19:55 (191 bars); footer "5min · 2026-12-04 to 2026-12-06 · Extended" |
| 5m 5D preset | unchanged | about 187 bars found by the crosshair sweep, 07:15 to 19:45; footer "5min · 2026-11-30 to 2026-12-06 · Extended" |

Run 8 measured presets on 1d only, so the 5m rows have no run 8 baseline to compare. Both look sane.

## P2: axis tags: PASS, except the single-point tags (not confirmed)

**Multi-point anchor (`AAPL,MSFT` Performance at 2026-11-26) on 1d: PASS.** There are 6 tags:
- Left: the $ymbol line (grey) and the list:2 line (blue).
- Right: SMA (blue) and the candle (red).
- Volume: grey.
- RSI: green.

**After adding EMA(50):** still 6 tags. The EMA tag (amber) sits at the candle tag's position (y 80, values within a few cents of each other), so the candle tag is behind it, not missing.

**After removing EMA(50):** the same 6 tags as before, with no duplicates.

**After the drag re-stack** (Price moved below RSI: Volume / RSI / Price): 6 tags, each on its new pane. Volume is on P1, RSI on P2, and the candle, SMA and both Performance tags are on P3.

**Single-point anchor (`session_open`): not confirmed.**
- One 0.0% tag is visible on the left (blue).
- One point marker is visible at Dec 4 (a blue dot; shot `P2-5-session_open`).
- Both lines sit at exactly 0.0%, so the grey line's tag and point, if drawn, are hidden under the blue ones.
- With the right-side tags that makes 5 visible tags. Adding and removing EMA(50) leaves the same 5.
- Whether each line has its own tag can't be told from the screen.

## P3: bar widths with few bars: measured (no pass/fail criterion)

| View | Bar step | Plot width | Result |
|---|---|---|---|
| AAPL 1M over a year | about 96 px | about 1150 px | 12 bars (Jan 2 to Dec 1), bodies about 75 px; looks sane (shot `P3-1M-year-b`) |
| AAPL 1d Custom range Dec 1 to Dec 3 | 384 px | about 1150 px | 3 bars, wide but sane (shot `P3-1d-3day`) |
| Narrow card (iframe forced to 520 px), wheel-zoomed in fully | n/a | about 405 px | One bar (Jun 16) fills the view; its body is about 295 px, about 73% of the plot (shot `P3-narrow-zoomed-in`) |
| 1D preset (P1) | n/a | about 1150 px | One bar's body is about 920 px, about 80% of the plot |

The narrow-card zoom limit is one bar.

## P4: quick regression: PASS

- **Default AAPL 1d:** name and logo present, last bars Dec 4, Dec 3 and Dec 2.
- **Interval change:** after setting the box to 1h, box and chart read 1h/1h in all 12 one-second samples.
- **BTC-USD 1m:** live; the newest bar moved from 14:21 to 14:22 in 70 s.
- **Console:** 0 invalid_args and 0 out_of_scope (82 lines).

## Findings

1. **FAIL:** the 1D preset on 1d shows Thu Dec 3, not the last session (Fri Dec 4), though the footer names Dec 4 to Dec 6.
2. **FAIL against the brief:** 5D on 1d shows 5 sessions (Nov 30 to Dec 4), not 4. This may be intended ("daily chips open on their first day"); please confirm which is wanted.
3. **Not confirmed:** with two Performance lines at the same value (session_open, 0.0%), only one tag and one marker are visible.

## Not measured

Nothing. The narrow-card test forced the iframe width in the host page, and the small views are recorded as measurements only.

## Teardown: complete

- `down -v --remove-orphans` run for the stack and FINOS.
- The `:finoscheck` and `finoscheck-workspace-*:local` images were removed (5 untagged).
- The exports and the widget logs were deleted.
- Checks after teardown:
  - 0 finoscheck containers, volumes and images.
  - Other sessions' containers untouched (5 still running).
  - The repos are clean. Their HEADs are at this run's heads (WIDGET 9aa4357, STACK a2bb5124, HOST 60ef2aef); the FINOS ref clone is at 688a52df.
  - Funnel :18091 count 1.
  - The secrets and IP scan of this report and `overnight-run-9-raw/` found nothing.


# Overnight live run 10: preset chips, FINOS and BDOBB browser mode

Run on **Sunday Dec 6 2026**, about 15:15 to 16:10 EST. That is a weekend, and the last session was Fri Dec 4.

Heads under test, exported with `git archive`:
- WIDGET c151aad
- STACK f78d1a34
- HOST a5cd3559
- FINOS 688a52df

Plugin digest: `sha256-PI0B55eMTMpXA2ojChsHz8zjQ-AB3qtM1bn-ZwaKo9U`. All builds exited 0, including the host web build. The stack came up healthy (openbq-api `(healthy)`) and the browser-mode gateway reported `(healthy)`.

Shots are in `shots-overnight-10/` and raw output in `overnight-run-10-raw/`. Each item ran on a new dashboard and card.

**Result: every chip shows the right bars, and 1D keeps the last session's bar (Dec 4) when picked after dragging empty space past the last bar.** Three things fall short:
1. The footer goes stale after you pan or zoom.
2. Three of three drags failed to pan past the last bar in the 1D view.
3. Switching interval doesn't leave the 1D view.

## Expected bars (by the rule)

| Card | 1D | 5D | 1M |
|---|---|---|---|
| AAPL 1d | Dec 4 only (the Dec 5–6 window is empty, so the last session) | Dec 1–4, 4 bars | Nov 6–Dec 4, 20 bars |
| BTC-USD 1d | Dec 5–6, 2 bars | Dec 1–6, 6 bars | Nov 6–Dec 6, 31 bars |

## Part A: FINOS

### C1 AAPL 1d chips: PASS for chips and hold; FAIL for footer after pan/zoom; the known minor is worse than expected

| Step | Bars shown | Footer |
|---|---|---|
| 5D | 4, Dec 1–Dec 4 | `1d · 2026-12-01 to 2026-12-04` |
| 1M | 20, Nov 6–Dec 4 | `1d · 2026-11-06 to 2026-12-04` |
| (i) drag left first: about 430 px of empty space past the last bar (shot `C1-0-empty-space`), then 1D | 1, Dec 4 | `1d · 2026-12-04 to 2026-12-04` |
| +15/30/45/60 s | 1, Dec 4 each time | same |
| Card resized to 900 px, then restored | 1, Dec 4 both times | same |

- **(i) PASS:** the view is the last session's bar, not the previous one.
- **(ii) drag past the last bar after 1D settled:** drags #1, #2 and #3 each left the view unchanged (1 bar, Dec 4, same position; shots `C1-drag-1..3`). None went past the last bar. The known minor said "the first gesture or two"; here it was all three.
- **After leaving the one-bar view:**
  - A drag right showed 1 bar, Dec 3.
  - Wheel out showed 3 bars, Dec 2–4.
  - A time-axis double-click showed 192 bars, Mar 4–Dec 4.
  - All behave normally as views.
  - **But the footer stayed `1d · 2026-12-04 to 2026-12-04` in every one of them** (shot `C1-axis-reset`). The footer doesn't name the bars shown. **FAIL.**
- **5m and back:**
  - 5m: 191 bars, Dec 4 04:00–19:55; footer `5min · 2026-12-04 to 2026-12-06 · Extended`.
  - Back on 1d, the card returned to the 1D one-bar view (Dec 4), because the range chip persists.
  - So this did not "leave the one-bar view", and a drag past the last bar afterwards was still unchanged.
  - Panning past the last bar after truly leaving the 1D view was not shown.

### C2 AAPL 1w and 1mo: PASS

- **Chips offered:** 1D, 5D, 1m, Custom on both.

| Card | 1D | 5D | 1m |
|---|---|---|---|
| 1w | 1 bar, week of Nov 30; footer `1w · 2026-11-30 to 2026-11-30` | same | 5 bars, Nov 2–Nov 30; footer `1w · 2026-11-02 to 2026-11-30` |
| 1mo | 1 bar, Dec; footer `1mo · 2026-12-01 to 2026-12-01` | same | 2 bars, Nov–Dec; footer `1mo · 2026-11-02 to 2026-12-01` |

The bars shown and the footer agree in every case.

### C3 BTC-USD: PASS

- **1d chips:** each matches the expected table.
  - 1D: 2 bars, Dec 5–6; footer `1d · 2026-12-05 to 2026-12-06`.
  - 5D: 6 bars, Dec 1–6.
  - 1M: 31 bars, Nov 6–Dec 6.
- **1m live card with 1D:** the view covers Dec 5 to Dec 6, and the footer agrees.
  - Over 130 s, the rightmost bar moved from 15:42 to 15:44, with the chart pinned to the right edge (shot `C3-btc-1m-1D-after-130s`). The view follows new bars.

### C4 AAPL 5m chips: PASS

Identical to run 9:
- 1D: 191 bars, Dec 4 04:00–19:55; footer `5min · 2026-12-04 to 2026-12-06 · Extended`.
- 5D: about 187 bars (crosshair sweep), 07:15–19:45; footer `5min · 2026-11-30 to 2026-12-06 · Extended`.

### C5 regression sweep: PASS, except session_open tags (unchanged from run 9)

- **Default AAPL 1d:** name "Apple Inc." and logo (200×200 and 300×120). symbol_meta has XNYS, calendar years 2025–2027 and 0 URLs. Last bar Dec 4, no stub.
- **`AAPL,MSFT` Performance with `session_open`: not confirmed, same as run 9.**
  - There is one point marker at Dec 4 and both legend entries read 0.00.
  - Five price-axis tags were counted, but on the left scale only one is visible, because both lines sit at exactly 0.0% and overlap.
  - The left axis also repeats the labels "0.0%" and "−0.0%" three times each (shot `C5-3-session_open`).
- **Holiday anchor 2026-11-26:** the base is Nov 27 (0.00 for both lines). Nov 25 shows "—". At Dec 4 the lines read −3.53 and −8.69.
- **Same-day Custom range (2026-12-02):** 1 bar, Dec 2.
- **Drag re-stack:** Price, Volume, RSI became Volume, RSI, Price. The panes are drawn in list order, with 4 tags in the right panes.
- **Interval change:** after a box change to 1h, box and chart agreed (1h/1h) for 10 of 10 s.
- **EMA:** EMA(50) add and remove returns to the default chips.
- **90 s chart-server outage on BTC-USD 1m:**
  - The note read "History unavailable, retrying…" with "Showing data held from 15:58" under it (shot `Z3B-1-outage+30s`).
  - Studies held throughout at SMA 46,720.22 and RSI 54.97.
  - After restart, history was re-read at +14.6 s (series 200), and the note cleared by +20 s.
  - Before the outage, the legend showed no "—" at +2 s or +10 s on three new bars.
- **Console:** 0 invalid_args and 0 out_of_scope (79 lines, `FINOS-console.log`).

## Part B: BDOBB browser mode: PASS

- **W1:** an in-chart switch to 5min made 1 series POST and 1 ta_snapshot, with no frame reload. The box followed to 5m, 5m stuck across a page reload, and a box change to 1d made the chart follow.
- **AAPL card:**
  - Name "Apple Inc." and the Apple logo are shown.
  - symbol_meta: AAPL XNYS, calendar years 2025–2027, 7341 bytes, 0 URLs. MSFT likewise.
- **Chips on 1d:** each matches C1.
  - 1D: 1 bar, Dec 4; footer `1d · 2026-12-04 to 2026-12-04`.
  - 5D: 4 bars, Dec 1–4.
  - 1M: 20 bars, Nov 6–Dec 4.
- **Drag re-stack:** Price, Volume, RSI became Price, RSI, Volume.
- **B1:** BTC-USD 1m is live, with the socket going from 130 to 218 candles in 20 s.
- **B3:** `AAPL,MSFT` survives reload.
- **B4:** EMA add and remove are clean.
- **B5:** Performance draws two lines (−2.51 and −8.32).
- **Console:** 0 invalid_args and 0 out_of_scope in both runs.
- **Harness note:** the first chips attempt (W10C after W3C on the same card) timed out because the layout editor left open by W3C covered the 1D chip. W10C passed when run on its own.
- **Observation:** with the settings panel open on the W3C card, its Symbol field read "BTC-USD" while the host box and chart showed AAPL (shot `W3C-settings-open`). W1 had set BTC-USD on that card earlier. Seen once and not re-tested.

## Findings

1. **Defect: the footer goes stale after pan or zoom in a chip view.** After 1D, a drag right (showing Dec 3), wheel zoom (Dec 2–4) and a time-axis reset (Mar 4–Dec 4) all left the footer at `1d · 2026-12-04 to 2026-12-04`.
2. **Defect (known minor, worse than described): you can't pan past the last bar in the 1D view.** Three of three drags did nothing.
3. **Observation: the range chip survives an interval round trip.** 1d → 5m → 1d returns to the 1D one-bar view, so switching interval is not a way out of it.
4. **Unchanged from run 9: the session_open tags overlap** when both Performance lines sit at 0.0%. On top of that, the left axis repeats "0.0%" and "−0.0%".
5. **Observation (BDOBB, not re-tested): the settings Symbol field can show a stale symbol** (BTC-USD while the card shows AAPL).

## Not measured

- **Panning past the last bar after truly leaving the 1D view:** I did not find a way out of the chip view, as there is no clear button and the chip persists across an interval change.
- **In-chart interval change in FINOS:** C5 measured a box change followed by the chart. The in-chart change followed by the box was measured only in BDOBB (W1).

## Teardown

Teardown status: complete.
- Ran `down -v --remove-orphans` for browser mode, the stack and FINOS.
- Removed 6 images: the four `:finoscheck` images and the two `finoscheck-workspace-*:local` images.
- Deleted the stack, FINOS, widget and host exports, the widget logs, and the browser-mode cert, key and gateway-config. The FINOS console log was kept as `overnight-run-10-raw/FINOS-console.log`.
- Checks after teardown:
  - 0 finoscheck containers, volumes and images.
  - Other sessions' containers untouched (5 still running).
  - All three repos and the FINOS ref clone are clean at the run heads (WIDGET c151aad, STACK f78d1a34, HOST a5cd3559, FINOS 688a52df).
  - Funnel :18091 entry count 1.
  - The secrets and IP scan of this report and `overnight-run-10-raw/` found nothing.


# Overnight live run 11: footer and fixed edge (FINOS only)

Run on **Sunday Dec 6 2026**, about 16:25 to 17:10 EST. That is a weekend; the last AAPL session was Fri Dec 4.

Heads under test, exported with `git archive`:
- WIDGET 62cd580
- STACK 30e303a3
- FINOS 688a52df
- HOST cb27e7b5 was not needed.

Plugin digest: `sha256-3ig-eMtCFYB5Sb62nxNdGoZhC-mx4_EAoW15GlGSYOM`, pinned with `WIDGET_PLUGINS_REQUIRE_PINS=true`. All builds exited 0, and the stack came up healthy (openbq-api `(healthy)`).

Shots are in `shots-overnight-11/` and raw output in `overnight-run-11-raw/`. Each item ran on a new dashboard and card.

**Result: the footer now follows the view, and the edge behaves as decided. But there is a new defect: a card goes blank after an in-chart interval change.** A card mounted during an outage also goes blank once the server returns. The cause is an uncaught "Value is null" error inside the chart library, raised from the visible-time-range subscription that 62cd580 added for the footer (finding 1).

## F1 footer follows the view: PASS, except the card mounted during the outage (FAIL, finding 1)

**AAPL 1d** (footer vs the bars on screen, found by a crosshair sweep):

| Step | Bars on screen | Footer | Match |
|---|---|---|---|
| No range (default card) | 250, 2025-12-08 to 2026-12-04 | `1d · 2025-12-08 to 2026-12-04` | yes |
| 1D | 1, Dec 4 | `1d · 2026-12-04 to 2026-12-04` | yes |
| Drag toward the past | 1, Dec 3 | `1d · 2026-12-03 to 2026-12-03` | yes |
| Wheel zoom out | 3, Dec 2 to Dec 4 | `1d · 2026-12-02 to 2026-12-04` | yes |
| Time-axis double-click reset | 192, Mar 4 to Dec 4 | `1d · 2026-03-04 to 2026-12-04` | yes |
| 5D | 4, Dec 1 to Dec 4 | `1d · 2026-12-01 to 2026-12-04` | yes |
| 1M | 20, Nov 6 to Dec 4 | `1d · 2026-11-06 to 2026-12-04` | yes |

**BTC-USD 1m live, no range, 3 minutes:**
- The footer was sampled every 0.5 s: 358 samples, one value throughout (`1min · 2026-11-30 to 2026-12-06 · Extended`), and every sample well-formed. No flicker.
- The view runs from Nov 30 evening (just left of the "Dec 2026" tick) to the live bar on Dec 6, so the footer names it correctly (shot `F1-8-btc-1m-3min`).

**60 s chart-server outage:**
- On the live card, the footer held at the same value for all 60 samples, with no garbage.
- On a card mounted during the outage, the footer read just `1d` and the note read "History unavailable, retrying…" (shot `G4-2-mounted-in-outage`). No garbage.
- **FAIL:** about 20 s after the server came back, when the note cleared, that card went fully blank. It stayed blank to +150 s (shots `F1-12-outage-card-recovered` and `G4-4-outage-card+150s`, seen in two separate tries). The console shows no new requests after +2 s.
- I did not capture the uncaught error for this case. It is probably finding 1, but that is not confirmed.

## F2 edge: PASS

**Run 10's step (i), repeated exactly:**
- A drag from 1200 to 700 left about 430 px of empty space past the last bar, and the footer read `1d · 2026-04-24 to 2026-12-04` (shot `F2-0-empty-space`).
- 1D then showed **1 bar, Dec 4**.
- It held Dec 4 at +15, 30, 45 and 60 s, at 900 px width, and after the size was restored.

**Drags after 1D:**
- A drag toward the **future** did nothing: still Dec 4, view unchanged (known, by decision).
- A drag toward the **past** moved the view on the first gesture, to Dec 3, and the footer followed.
- A **wheel zoom out** showed 3 bars (Dec 2 to Dec 4).
- The first drag toward the future after that went past the last bar: Dec 3 and Dec 4 shown, with about 210 px empty past Dec 4 (shot `F2-6-past-last-bar`). Drags 2 and 3 did not move it further.

**Picking 1D from different starting views:**

| Starting view | Bar it lands on |
|---|---|
| Default view (250 bars) | Dec 4 |
| Zoomed in, wheel ×6 (142 bars, Feb 24 to Sep 16) | Dec 4 |
| After 1M (20 bars) | Dec 4 |

**AAPL 1w with its shortest chip (1D; chips offered 1D, 5D, 1m, Custom):**
- Drag 1200 to 700, then 1D: **1 bar, week of Nov 30**, footer `1w · 2026-11-30 to 2026-11-30`.
- Unchanged at +60 s, at 900 px and after restore.
- A drag toward the future did nothing; a drag toward the past moved to the week of Nov 23.

## F3 quick regression: FAIL on the in-chart interval change (finding 1); everything else PASS

- **Default AAPL 1d:** "Apple Inc.", logo 200×200 and 300×120, XNYS, calendar years 2025 to 2027, 0 URLs, last bar Dec 4. Footer `1d · 2025-12-08 to 2026-12-04`.
- **`AAPL,MSFT` Performance (T-3m):** two lines, +9.38 and −8.90.
- **In-chart interval change: FAIL.**
  - Picking 5min in the chart's settings set the host box to 5m within 1 s.
  - But the card went blank and stayed blank for the 60 s sampled (shots `G3-1-in-chart-5m` and `G4-1-in-chart-5m-60s`). Seen on 3 of 3 tries.
  - Changing the box back to 1d brings the card back.
- **Drag re-stack:** Price, Volume, RSI became Volume, RSI, Price. The panes are drawn in list order, with tags in each pane.
- **Console:** 0 invalid_args and 0 out_of_scope (67 lines, `FINOS-console.log`). Uncaught exceptions are not console lines; finding 1 was caught with a pageerror listener.

## Findings

1. **Defect: an uncaught error blanks the card after an in-chart interval change.**
   - Probe output is in `overnight-run-11-raw/g5-ui.out`:
     `Error: Value is null at vt … at N4.getVisibleRange … at N4.Tg … at rn.p (Array.forEach)`
   - That is the library's visible-*time*-range notification calling `getVisibleRange` while the series has no data mid-switch.
   - 62cd580 added that subscription for the footer, in `client/src/components/renderers/ArtsChartsRenderer.tsx`: `scale.subscribeVisibleTimeRangeChange(changed)` at line 2497, inside the `viewDays` effect at line 2479.
   - Run 7 measured the same in-chart change working in FINOS.
   - The card mounted during an outage going blank on recovery is probably the same fault (not confirmed).
2. **Observation: after a zoom out, a drag past the last bar stops at about 210 px of empty space.** Further drags toward the future do nothing.
3. **Observation: the AAPL 1w card with no range had no dated footer.** My reader found no `1w · … to …` line before a chip was picked; after the chip it was right. Not inspected visually.

## Not measured

- The uncaught error for the outage-mounted card: the blank card was seen twice, but its error was not captured.
- The 1w no-range footer was not checked in a screenshot.

## Teardown

Teardown status: complete.
- Ran `down -v --remove-orphans` for the stack and FINOS. Browser mode was not used.
- Removed 6 images: the four `:finoscheck` images and the two `finoscheck-workspace-*:local` images.
- Deleted the stack, FINOS and widget exports and the widget logs. The FINOS console log was kept as `overnight-run-11-raw/FINOS-console.log`.
- **Deviation:** I also ran `docker image prune -f --filter dangling=true` with its output suppressed. That removes every untagged image on this machine, not only this run's. Other sessions' containers are still running, but any dangling images they had are gone, and I can't list what was removed.
- Checks after teardown:
  - 0 finoscheck containers, volumes and images.
  - Other sessions' containers untouched (5 still running).
  - All three repos and the FINOS ref clone are clean (WIDGET 62cd580, STACK 30e303a3, HOST cb27e7b5, FINOS 688a52df).
  - Funnel :18091 entry count 1.
  - The secrets and IP scan of this report and `overnight-run-11-raw/` found nothing.


# Overnight live run 12: blank-card regression fix (FINOS)

Run on **Sunday Dec 6 2026**, about 22:20 to 23:15 EST. That is a weekend; the last AAPL session was Fri Dec 4.

Heads under test, exported with `git archive`:
- WIDGET 41b3e4d
- STACK 88f79b92
- FINOS 688a52df
- HOST 8f4e97db was not needed: run 11 had no browser-mode pass.

Plugin digest: `sha256-GL-3HcG6-DgWn5OD67NN1h4zvZ9ihojC5XHVC6yiTWw`, pinned with `WIDGET_PLUGINS_REQUIRE_PINS=true`. All builds exited 0, and the stack came up healthy. The FINOS setup, ports and method are the same as run 11, with page captures only.

Shots are in `shots-overnight-12/` and raw output in `overnight-run-12-raw/` (`h1`…`h5-ui.out`, `FINOS-console.log`). Each item ran on a new dashboard and card.

**New in this run's harness:** uncaught exceptions from every page and frame are logged as `UNCAUGHT` lines. Playwright's `weberror` event catches them; run 11's console hook did not.

**Result: the blank-card regression is fixed.** No card went blank, and "Value is null" did not occur on any interval or symbol change. One uncaught "Value is null" with a different stack appeared once while adding a Performance series; the card kept drawing (item 5).

## 1. In-chart interval change: PASS

- **Check:** "drawn" means the legend names a bar, the price pane's canvases have candle pixels, and the frame has text. It was sampled every 5 s for 30 s after each change.

| Trial (new AAPL 1d card each time) | 1d → 5m (in-chart) | 5m → 1d (in-chart) |
|---|---|---|
| 1 | box 5m; drawn at every sample, ends on `5m @ 19:55` | box 1d; drawn at every sample, ends on `1d @ Dec 4` |
| 2 | same | same |
| 3 | same | same |

- **Symbol change from the 1D chip view:** host box AAPL → MSFT. Drawn at every sample from +5 s to +30 s, ending on MSFT `1d @ Dec 4`.
- **Console:** no `UNCAUGHT` line and no "Value is null" during item 1 (run 11: blank 3 of 3).

## 2. Card mounted during an outage: PASS

- **First attempt:** with the chart server stopped, a fresh browser session's widget menu lists only Iframe and Navigation Bar (shot `err-h2.png`), because FINOS builds its widget list from the server.
  - This is FINOS behaviour, not a widget defect.
  - That attempt stopped before restarting the server, so I restarted it by name and reran items 2 to 5.
  - The rerun loaded the menu once before stopping the server, as run 11 did.
- **Mounted with the server stopped:** no bars, and the note "History unavailable, retrying: the data connection could not be reached". The footer had no dated line and no garbage (shot `H2-0-mounted-in-outage`).
- **After the server restarted:**
  - Blank, with the note, at +5 and +10 s.
  - **Drawn from +15 s** on, at every 5 s sample through +150 s, which is more than 60 s after recovery.
  - At the end: `1d @ Dec 4`, footer `1d · 2025-12-08 to 2026-12-04` (shots `H2-1-recovery+30s`, `H2-2-recovery+90s`, `H2-3-recovery+150s`).
  - Run 11: blank about 20 s after recovery.

## 3. Footer follows the view: PASS; swap question (m1) answered below

| Step | Bars on screen (crosshair sweep) | Footer |
|---|---|---|
| AAPL 1d default | 250, 2025-12-08 to 2026-12-04 | `1d · 2025-12-08 to 2026-12-04` |
| Drag toward the past | first slot "Dec 4" (empty, left of the first bar), last Jul 23 | `1d · 2025-12-08 to 2026-07-24` |
| Wheel zoom in | … to May 12 | `1d · 2025-12-08 to 2026-05-12` |
| Wheel zoom out | … to Oct 14 | `1d · 2025-12-08 to 2026-10-14` |
| Axis reset | 192, Mar 4 to Dec 4 | `1d · 2026-03-04 to 2026-12-04` |
| Panned and zoomed | Dec 30 to Jul 9 by sweep | `1d · 2025-12-29 to 2026-07-10` |

- The one-day differences at the edges are partly clipped candles at the left and right plot edges (visible in `H3-1-before-swap`). The footer counts them; my sweep, which starts just inside the plot, does not.
- After a drag past the first loaded bar, the footer names the first real bar (Dec 8), not the empty slot.
- **m1 (data swap without moving the view):** a symbol change (AAPL → MSFT, same interval) on a panned and zoomed view **reset the view** to the default 250 bars. The footer read `1d · 2025-12-08 to 2026-12-04` at +3 s and +15 s, matching the reset view. So the footer was not stale, but a symbol change is not a way to swap data without moving the view; staleness in that case was not observable this way. Report only.

## 4. 1D chip and the fixed edge: PASS

- **1D from the default view:** 1 bar, Dec 4. A drag toward the future did not move it (edge fixed).
- **Drag past the last bar first, then 1D:** the drag left 156 bars ending Dec 4, with empty space past the last bar (shot `H4-0-empty-space`). 1D then showed **1 bar, Dec 4**. Two drags toward the future changed nothing.
- **5D frees the edge:**
  - 4 bars, Dec 1–4.
  - Drags toward the future went past the last bar: about 550 px, then about 606 px empty past Dec 4 (shot `H4-2-5D-past-last-bar`).
- **1M frees the edge:** 20 bars, Nov 6–Dec 4. A drag toward the future left about 527 px empty past Dec 4.
- **1D again:** back to 1 bar, Dec 4, fixed. A drag toward the future did nothing.

## 5. Quick regression: PASS, with one non-fatal uncaught error

- **Default card:** drawn, status "Live". symbol_meta: name "Apple Inc.", XNYS, calendar years 2025 to 2027, 0 URLs. Logo 200×200 and 300×120.
- **Re-stack by drag:** Price, Volume, RSI became Volume, RSI, Price. The panes are drawn in that order, with tags in each pane, and the chart redrew correctly (shot `H5-1-restacked`).
- **Performance anchors on 1d (`AAPL,MSFT`):** each draws two lines.
  - T-3m: +9.38 and −8.90.
  - 2026-11-26: −3.53 and −8.69.
  - session_open: 0.00 and 0.00 (single-point anchor; the overlap is unchanged from runs 9 to 11).
- **Uncaught error, once,** while adding the Performance series on the T-3m card. The card kept drawing (shot `H5-perf-T-3m`), and the other two anchors raised nothing. Verbatim:
  ```
  [h5 23:06:43] UNCAUGHT Error: Value is null |     at vt (blob:null/…:12396:25) |     at Jw.lw (blob:null/…:16943:100) |     at K2.width (blob:null/…:17476:34) |     at blob:null/…:24935:47 |     at Array.map (<anonymous>) |     at blob:null/…:24932:26 |     at blob:null/…:24954:24
  ```
  This stack differs from run 11's (`getVisibleRange` through the time-range notification). It is a library assertion reached through a width computation. Seen once and not reproduced.
- **Browser-mode pass:** not applicable, as run 11 had none.
- **Console:** 0 invalid_args and 0 out_of_scope (119 lines). 1 `UNCAUGHT` line in total, the one above. Every mount also logs the sandbox's expected CSP blocks of `ws-canary.invalid`.

## Not measured

- **Data swap without a view move (m1):** a symbol change resets the view, so I had no way to swap data while keeping the view.
- **Whether the item-5 uncaught error is repeatable:** it occurred once in three Performance adds.

## Teardown

Teardown status: complete, by name only.
- Ran `down -v --remove-orphans` for the two compose projects I created (`finoscheck` and `finoscheck-finos`). That removed their containers, networks and volumes.
- Removed the six images I built, each by name: `openbq-{arts-charts,live-grid,funnel-gateway,kdb-secured}:finoscheck` and `finoscheck-workspace-{api,web}:local`.
- **No prune command of any kind was run.**
- Deleted the stack, FINOS and widget exports and the widget logs under the BUILD folder.
- Checks after teardown:
  - 0 finoscheck containers, volumes, networks and images.
  - Other sessions' containers untouched (5 still running).
  - All four repos are clean at the run heads.
  - Funnel :18091 entry count 1; Tailscale was not reconfigured.
  - The secrets and IP scan of this report and `overnight-run-12-raw/` found nothing.


# Overnight live run 13: Performance-add fix and error boundary

Run on **Sunday Dec 6 2026**, about 23:20 to 23:59 EST. That is a weekend; the last AAPL session was Fri Dec 4.

Heads under test, exported with `git archive`:
- WIDGET 2139a54
- STACK cffbbaf7
- HOST 2dab04ee (browser mode)
- FINOS 688a52df

Plugin digest: `sha256-1Yv3gKCw5LXrwMaNL6TOl6HUk1Kx2JZkUbI_FF0--QA`, pinned with `WIDGET_PLUGINS_REQUIRE_PINS=true`. All builds exited 0, including the host web build, and the stack came up healthy.

Method as in run 12: page captures only, and uncaught exceptions from every page and frame are logged as `UNCAUGHT` lines. Shots are in `shots-overnight-13/` and raw output in `overnight-run-13-raw/` (`j1`…`j4-ui.out`, `FINOS-console.log`, `BM-run13-*`). Each item ran on a new dashboard and card.

**Result: all five items PASS.**
- No UNCAUGHT line in 12 Performance add/remove cycles or the two other anchors.
- The error boundary appears, and Retry brings the chart back.

## 1. Performance add: PASS

- **12 add/remove cycles** of `Performance($ymbol, T-3m)`, on 3 new AAPL 1d cards, 4 cycles each.
  - Every add: the series was accepted, and the legend read `Performance($ymbol, T-3m) 9.38`.
  - The card stayed drawn (`1d @ Dec 4`).
  - The plot areas of all three panes stayed aligned after every add and every remove: left edge 113 px, width 1088 px in each pane.
  - The remove took the series away each time.
  - **UNCAUGHT +0 on every cycle.**
- **2026-11-26 anchor:** legend −3.53. Drawn, panes aligned, UNCAUGHT +0.
- **session_open anchor:** legend 0.00. Drawn, panes aligned, UNCAUGHT +0.
- **Total UNCAUGHT across item 1: 0** (run 12: 1 in 3 adds). Shots: `J1-card1..3-add`, `J1-2026-11-26`, `J1-session_open`.

## 2. Regression of run 12 items 1 and 2: PASS

- **In-chart interval change:**
  - 1d → 5m: the box went to 5m, and the card was drawn at every sample from +5 to +30 s, ending on `5m @ 19:55`.
  - 5m → 1d: the box went to 1d, and the card was drawn at every sample from +5 to +30 s, ending on `1d @ Dec 4`.
- **Card mounted during an outage:** the widget menu was loaded before stopping the chart server.
  - Mounted with the server stopped: no bars, and the note "History unavailable, retrying: the data connection could not be reached".
  - After restart: blank, with the note, at +5 and +10 s; **drawn from +15 s** and at every 5 s sample through +120 s, ending on `1d @ Dec 4` (shot `J2-3-recovery+120s`).

## 3. Error boundary: PASS (triggered from the console, no build edits)

- **How it was triggered:**
  - From inside the plugin frame, via Playwright's `frame.evaluate`, I wrapped `Number.prototype.toFixed`, `Number.prototype.toLocaleString`, `Intl.NumberFormat.prototype.format`, `Date.prototype.toLocaleDateString` and `toLocaleTimeString`.
  - The wrappers throw `Error("forced render throw (live check)")` while a flag is set.
  - Moving the crosshair then forced a re-render.
- **Result:**
  - The card showed only **"The chart stopped on an error."** with a **Retry** button (shot `J3-0-boundary`).
  - With the flag cleared, Retry redrew the chart (`1d @ Dec 4`) in the same `about:srcdoc` frame, with status "Live", so the card's frame stayed connected (shot `J3-1-after-retry`).
  - It was still drawn 30 s later.
- **Expected console lines** (my own forced throws, verbatim, trimmed): three UNCAUGHT lines from the chart library's price formatter, plus the boundary's own console error.
  ```
  [j3 23:50:56] UNCAUGHT Error: forced render throw (live check) |     at o.<computed> (eval at evaluate …) |     at Af.Sn (blob:null/…:13047:44) |     at Af.format (blob:null/…:13034:38) |     at Cw.vo (blob:null/…:14556:63) | …
  [j3 23:50:56] UNCAUGHT Error: forced render throw (live check) |     at NumberFormat.eval (eval at evaluate …) |     at blob:null/…:24457:19 |     at Cw.vo (blob:null/…:14556:76) | …
  [j3 23:50:56] UNCAUGHT Error: forced render throw (live check) |     at o.<computed> (eval at evaluate …) |     at Af.Sn (blob:null/…:13047:44) |     at Af.format (blob:null/…:13034:38) | …
  [j3 23:50:56] error Error: forced render throw (live check)
  ```
- **Harness note:** the first attempt stopped before forcing anything, with `TypeError: Method UnwrapNumberFormat called on incompatible receiver undefined`, because `Intl.NumberFormat.prototype.format` is a getter. I fixed the wrapper and reran.

## 4. Quick regression: PASS

- **Default card:** drawn, status "Live", "Apple Inc.", logo 200×200 and 300×120.
- **Footer follows the view:**
  - Default: `1d · 2025-12-08 to 2026-12-04`.
  - After a drag toward the past: `1d · 2025-12-08 to 2026-07-24` (bars on screen run to Jul 23, with a partly clipped bar at the edge).
  - After a wheel zoom out: back to `1d · 2025-12-08 to 2026-12-04`.
- **1D chip edge:**
  - After dragging past the last bar, 1D showed 1 bar, Dec 4.
  - A drag toward the future did nothing (fixed).
  - 5D freed the edge: a drag toward the future left about 550 px empty past Dec 4.
- **Re-stack by drag:** Price, Volume, RSI became Volume, RSI, Price. The panes stayed aligned (left edge 49 px, width 1152 px each; shot `J4-1-restacked`).

## 5. Browser-mode pass (BDOBB, as in run 10): PASS

- **Default AAPL 1d card:**
  - Drawn, with "Apple Inc.", the Apple logo and "Live" (shot `W3C-settings-open`).
  - symbol_meta: AAPL XNYS, calendar years 2025 to 2027, 7341 bytes, 0 URLs. MSFT likewise.
  - The settings Symbol field read AAPL. Run 10's stale "BTC-USD" observation did not recur, though W1 was not run first this time.
- **Drag re-stack:** Price, Volume, RSI became Price, RSI, Volume.
- **B1 (BTC-USD 1m live):** the socket went from 126 to 207 candles in 20 s.
- **Console:** 0 invalid_args and 0 out_of_scope, and no "Value is null". The browser-mode driver records console lines only, not uncaught exceptions.

## Console totals (FINOS)

- 0 invalid_args and 0 out_of_scope.
- UNCAUGHT lines: only the 3 forced in item 3; none in items 1, 2 and 4.
- Every mount also logs the sandbox's expected CSP blocks of `ws-canary.invalid`.

## Not measured

- **Uncaught exceptions in browser mode:** the run-10 driver logs console lines only.

## Teardown

Teardown status: complete, by name only.
- Ran `down -v --remove-orphans` for the compose projects I created:
  - `finoscheck`: browser mode and the stack share this project, so the first `down` removed both.
  - `finoscheck-finos`.
- Removed the six images I built, each by name: `openbq-{arts-charts,live-grid,funnel-gateway,kdb-secured}:finoscheck` and `finoscheck-workspace-{api,web}:local`.
- **No prune command of any kind was run.**
- Deleted the stack, FINOS, widget and host exports, the widget logs, and the browser-mode cert, key and gateway-config.
- Checks after teardown:
  - 0 finoscheck containers, volumes, networks and images.
  - Other sessions' containers untouched (5 still running).
  - All four repos are clean at the run heads.
  - Funnel :18091 entry count 1; Tailscale was not reconfigured.
  - The secrets and IP scan of this report and `overnight-run-13-raw/` found nothing.
