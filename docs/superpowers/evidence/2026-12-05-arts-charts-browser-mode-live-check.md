# Art's Charts in browser mode: live check (plan Task 7)

Date: 2026-12-05 (a Saturday). Plan: `docs/superpowers/plans/2026-12-05-arts-charts-browser-mode.md`.
Result: **the unchanged 2.0.0 package draws and streams in browser mode through the
real gateway, with no credential in the page and no periodic polling once candles
stream.** Runs 1 to 3 found that a chart card did not make its own symbol tick; the
chart server now leases the symbol while a chart socket is open, and runs 4 and 5
show a fresh stack with nothing pinned streaming on its own.

A Vercel-to-Funnel run is separate evidence and is not claimed here.

## Commits under test

| Run | This repo | openbq-docker | arts-charts |
|---|---|---|---|
| 1 | `d8e1a87a` | `49c1cb0` | vendored `d8fbc08` |
| 2 | `f1ad3c30` | `49c1cb0` | vendored `d8fbc08` |
| 3 | `6b3ee19e` | `34ed084` | vendored `6fa21bb` |
| 4 | `4430eaa9` | `1bb3703` | vendored `c3f7499`, with the uncommitted lease copied over |
| 5 | `2a6fcc4e` | `0b332e0` | vendored `736d9c4` (has the lease `f1a994f` and the study fix `c59b4ea`) |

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

## After the fixes (runs 4 and 5)

Finding 1 was fixed in the chart server (`f1a994f`): an open `/arts_chart_ws` with a
candle view takes a 120 s live-grid lease on its symbol before dialling the chart
stream and renews it each minute. Run 4 also found that one failed bar fetch left a
card polling studies every 60 s for good; `c59b4ea` sends a whole series on recovery.
Run 5 used committed code only, on a fresh stack with nothing pinned or leased:
BTC-USD (two cards), ETH-USD and AAPL at 1m, watched for 600 s.

| Check | Result | Evidence |
|---|---|---|
| Cards go live on their own | Pass | All three symbols leased within 5 s; first streamed candle 0 to 1.9 s after each socket opened |
| Lease renewed while open | Pass | Leased in every sample for 600 s; 60 lease calls, all 200, none refused |
| Lease lapses after closing | Pass | Still leased at 106 s, gone at 121 s |
| No periodic candle polling | Pass, with one retry | No `series` read from 125 s to 607 s; one extra read per card at 120 s (finding 4) |
| Studies recover from a bars failure | Pass | Three recoveries seen: a whole series followed each failure and study reads stopped until the next one |
| Two cards on one symbol | Pass | One lease; closing one card left the other streaming and the symbol leased |
| Reload | Pass | Cards and sockets back in under 2 s, no candle polling after |
| Frame sandbox, ticket rule, no credential | Pass | As run 2, at these commits; 146 requests and 9 sockets searched |
| Host manifest matches the served package | Pass | Checksum equal; the plugin installed |

4. **One extra candle read per card, 120 s after its first candle** (run 5 only, with
   four cards starting at once; cause inferred, not instrumented). The host times a
   plugin command out after 10 s; the first history asks took about 10.5 s under the
   start-up load, and the widget's one-shot history ask treats that as a failure and
   retries after twice its 60 s interval (`client/src/hooks/useSeriesBars.ts`). It did
   not happen after the reload. Not fixed.
5. **The bar provider intermittently refuses 1m history** (HTTP 400 from openbq-api's
   yfinance route for ETH-USD and AAPL; the same request usually succeeds). Each
   refusal costs one or two study reads until the next study cycle recovers. Not
   diagnosed; it is upstream of everything here.

Finding 2 no longer applies to a symbol the lease covers; finding 3 was the first
sighting of what `c59b4ea` fixes. The odd ETH-USD header price seen in run 4 was the
bar under a resting pointer, not a fault.

## Not checked

A refused lease on a live stack (the subscription cap, or a symbol the feed cannot
take); only unit tests cover it. The commits both repos moved to during run 5
(this repo `e8649df3`, openbq-docker `025d6b85`).


Equities and FX ticking (markets closed); the header-sandbox, ticket and
`web/local.mjs` checks at run 3's commits; a checksum mismatch in a real browser
(unit tests cover it); request headers by packet capture rather than through the
browser driver; any deployed run.

## Where the raw evidence is

`~/Developer/_builds/bmcheck/evidence` and `evidence-2` to `evidence-5` on the machine
that ran it: screenshots, `result.json`, `network.json` and `run.log` per run, with
the drivers beside them. They were searched for every generated secret and ticket
value before being kept; none was found.
