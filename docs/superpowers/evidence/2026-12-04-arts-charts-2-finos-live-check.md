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
