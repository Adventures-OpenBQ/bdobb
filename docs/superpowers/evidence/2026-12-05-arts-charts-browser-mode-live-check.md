# Art's Charts in browser mode: live check (plan Task 7)

Date: 2026-12-05 (a Saturday). Plan: `docs/superpowers/plans/2026-12-05-arts-charts-browser-mode.md`.
Result: **the unchanged 2.0.0 package draws and streams in browser mode through the
real gateway, with no credential in the page and no polling once candles stream. But
a chart card does not make its own symbol tick**: on a fresh stack the stream stays
empty until something else subscribes the symbol in live-grid, and the card polls
every 60 s meanwhile.

A Vercel-to-Funnel run is separate evidence and is not claimed here.

## Commits under test

| Run | This repo | openbq-docker | arts-charts |
|---|---|---|---|
| 1 | `d8e1a87a` | `49c1cb0` | vendored `d8fbc08` |
| 2 | `f1ad3c30` | `49c1cb0` | vendored `d8fbc08` |
| 3 | `6b3ee19e` | `34ed084` | vendored `6fa21bb` |

Working trees were clean before and after each run. No repo file was edited.

## Setup

Loopback only; no Tailscale, no Funnel, no real sign-in.

- The chart server image built from the stack, serving its package at
  `/plugin/arts-charts.zip`, and the funnel gateway from the same source with
  `charts: true` and a generated token. Runs 1 and 2 attached to an existing local
  stack's data services; run 3 stood up its own compose project (openbq-api, kdb,
  live-grid, the chart server, the gateway).
- The gateway refuses a `previewOrigin` with a port and requires its own origin to be
  a `*.ts.net` name (`funnel-gateway/config.mjs`), so plan Task 7 Step 1 cannot be
  done as written. The run mapped two host names to loopback in the test browser
  and put a TLS pipe in front of the gateway. No product change.
- Browser mode from `pnpm build:web`, with `PREVIEW_CHARTS` on, served by
  `createPreviewServer` in process with the smoke test's synthetic session, driven by
  headless Chromium. Run 2 also ran `web/local.mjs` as its own process.

## Results

| Criterion | Result | Evidence |
|---|---|---|
| Card draws candles and studies | Pass | AAPL 1d with SMA(20), volume, RSI(14); all four `POST /arts/series` ops 200 |
| Stream is live | Pass | Ticketed `/arts_chart_ws` socket opens in 1 to 6 s and stays open on its first ticket |
| No polling once the stream delivers | Pass (run 3) | BTC-USD and ETH-USD at 1m: about 1,500 frames each in 306 s; zero `series` and zero `ta_snapshot` reads from 2.8 s to 307.5 s |
| Reload brings the cards back | Pass | Package re-fetched (200, `application/zip`), cards remount, sockets reopen |
| A second card with other params | Pass | MSFT 1h beside AAPL 1d, each on its own socket |
| No credential in the browser | Pass | Up to 114 requests and 8 sockets per run searched for the token and the Basic pair: zero hits; no `Authorization` header |
| The frame makes no request of its own | Pass | Only its document, `blob:` module loads and the shell's CSP-blocked probe; origin `null` |
| `/plugin-shell` loads without a session | Pass | 200 with and without the cookie; the in-app request did carry it |
| Header sandbox (`f1ad3c30`) | Pass | A same-origin iframe with no `sandbox` attribute still gets origin `null`; cookies, storage and `parent.document` throw |
| Framing from another origin | Pass | A same-site sibling is blocked by `frame-ancestors 'self'`; a cross-site embed gets 403 from the server |
| Only the chart socket gets a ticket (`f1ad3c30`) | Pass | `/arts/ta_series_ws` 404; `/arts/arts_chart_ws` 200 |

Signed out, `/arts/widgets.json` and the package both answer 401.

## Findings

1. **A chart card does not subscribe its symbol.** The chart server reads coverage
   from live-grid's `GET /api/subscriptions` (`server/arts_charts/live_grid.py`,
   `covers`) and never takes a lease. On a fresh stack the first stream frame is
   `{"kind":"candles","type":"snapshot","candles":[],"complete":false}` and nothing
   follows. In run 3 the symbols were pinned by hand with `POST /api/subscriptions`;
   the feed started within 15 s and candles streamed. In browser mode only the
   active tab's cards mount, so the seeded Live quotes grid holds no lease while the
   Art's Charts tab is in front. Not fixed here; it is the chart server's behaviour.
2. **Without streamed candles the card polls at 60 s** while its status bar reads
   live. This is the widget's deliberate fallback; the label is what misleads.
   US markets were closed, so runs 1 and 2 saw only this path for equities.
3. **One late study read after the reload in run 3.** A `ta_snapshot` for BTC-USD
   answered 502 at 429 s, when the study stream sent an empty series and the chart
   server logged a refused yfinance 1m request. The same request answered 200 seven
   other times. Candle streaming was unaffected. Not investigated further.

## Not checked

Equities and FX ticking (markets closed); the header-sandbox, ticket and
`web/local.mjs` checks at run 3's commits; a checksum mismatch in a real browser
(unit tests cover it); request headers by packet capture rather than through the
browser driver; any deployed run.

## Where the raw evidence is

`~/Developer/_builds/bmcheck/evidence`, `evidence-2` and `evidence-3` on the machine
that ran it: screenshots, `result.json`, `network.json` and `run.log` per run, with
the drivers beside them. They were searched for every generated secret and ticket
value before being kept; none was found.
