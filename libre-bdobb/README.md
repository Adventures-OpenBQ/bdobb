# libre-bdobb

Run [Libre Terminal](https://github.com/samlazs/libre-terminal) in a container and use it as a
**BDOBB** backend, in place of an OpenBQ stack.

Libre Terminal brings the data: the OpenBB Platform with 1,000+ widgets, most of them keyless, plus
about 50 computed views of its own (comps, valuation bands, bond curves, CDS indices, policy paths,
option gamma). BDOBB brings the desktop: dashboards, Statement view, Pivot, linked tables and charts.

## Why a recipe is needed

Libre Terminal is built to answer only its own browser page on the same computer. Every request must
be addressed to `127.0.0.1` or `localhost` and carry either no `Origin` or Libre Terminal's own.
BDOBB's desktop app always sends its own origin (`tauri://localhost`, or `http://tauri.localhost` on
Windows), so Libre Terminal answers `403` to all of it.

This recipe puts a small **guard** in the same container. It applies the same kind of checks with
BDOBB's origins added to the allow-list, then forwards each request as a plain local client.

```
BDOBB ──► guard :7900 ──► Libre Terminal data backend  127.0.0.1:6900   (widgets.json, apps.json, /api/v1)
      └─► guard :7950 ──► Libre Terminal views server  127.0.0.1:6950   (widgets.json, apps.json, /x/*)
```

## Start

Needs Docker with Compose, about 3 GB of disk and an internet connection.

```sh
docker compose up -d --build        # first build: 5 to 10 minutes
docker compose ps                   # wait for "healthy" (about a minute after the build)
```

Then in BDOBB open **Connections** and add two backends:

| Name | URL | What you get |
|---|---|---|
| Libre data | `http://127.0.0.1:7900` | The OpenBB widgets, including financial statements |
| Libre views | `http://127.0.0.1:7950` | Libre Terminal's computed views |

Test each, then Add. Widgets appear in the Widget Library. For a first statement, add
`equity_fundamental_income_yfinance_obb`, type a symbol, and switch the card's **View** to Statement.

Stop with `docker compose down`. Your Libre Terminal state and keys live in named volumes and
survive; `docker compose down -v` removes them.

## Optional settings

Copy `.env.example` to `.env`.

- **API keys.** Free keys from FRED, EIA, BLS and Congress.gov add more U.S. data. Copy
  `api_keys.example.env` to `api_keys.env`, fill it in, set `LIBRE_API_KEYS_FILE=./api_keys.env`,
  and restart. The file is mounted read-only and never built into the image.
- **Widgets that open in a frame.** Some widgets are whole pages that BDOBB shows in a frame:
  TradingView Chart, Asset Info, Screener Builder, Relative Rotation Graph and the EIA browsers.
  They stay blank ("Blank? The site may refuse to be embedded.") unless you set
  `LIBRE_GUARD_FRAMES=1` and restart. It is off by default because a frame's request names no
  origin: the guard cannot tell BDOBB's frame from one on any other page open in a browser on this
  computer, so turning it on lets such a page frame these widgets too. That page cannot read what
  it framed, and the widgets only read data. Only a frame's own page load is admitted; a script's
  request without an allowed origin is still refused.
  Those pages then call back to the guard's own address, including over a WebSocket for their
  data; the guard relays both, under the same host and origin checks.
- **A shared secret.** Set `LIBRE_GUARD_TOKEN`. In the BDOBB Connection set header name
  `X-Libre-Token` and the same value. Widgets that BDOBB shows in a frame cannot carry the header
  and will not load while a token is set.
- **Other devices, over Tailscale.** Copy `ts.env.example` to `ts.env` and add an auth key. Set
  `LIBRE_GUARD_EXTRA_HOSTS` to this node's tailnet name (for example `libre.YOUR-TAILNET.ts.net`),
  then `docker compose --profile tailnet up -d`. The Connections become
  `https://libre.YOUR-TAILNET.ts.net` (data) and `https://LIBRE_PUBLIC_HOST:8443` (views).
  Tailscale's proxy passes the caller's `Host` and `Origin` through untouched, which is why the
  guard has to know the tailnet name.

## What the guard does and does not do

It refuses a request when:

- the `Host` is not one it was told to answer for (stops DNS-rebinding pages);
- an `Origin` is present and is not a BDOBB desktop origin (stops other web pages);
- there is no `Origin` but the browser marked the request cross-site;
- a token is configured and the request does not carry it.

Otherwise it forwards the request with a local `Host` and without `Origin`, `Referer` or
`Sec-Fetch-*`. Change the allowed origins with `LIBRE_GUARD_ORIGINS` (comma-separated).

This widens who Libre Terminal will answer, on purpose. Keep the published ports on `127.0.0.1`
as shipped, or behind your tailnet. Do not publish them to the internet.

It is plain request/response HTTP. WebSockets and streaming responses are not forwarded.

## Apps and Libre dashboards

Connect both ports, then open BDOBB Apps. The data connection publishes the provider apps. The
views connection publishes the built-in Libre dashboards, including **Markets Summary**. Its
adapter reads only the generated `local/dashboards.json` and translates entries with the
`app` source into the Workspace apps format. The original Libre dashboard API remains available. After
Libre rebuilds its dashboards, refresh connections and reimport a dashboard to pick up layout edits.

The adapter carries over tab order, card geometry, widget IDs, titles, saved inputs, group defaults
and membership, chart mode, column order and sorting. Cards that Libre marks as manual, missing
a key or waiting for a required selection keep those conditions. For a manual card, review its
message before setting **Load held Libre card** to **yes**. This setting persists with the card.
Configure keys only in Libre. The guard consults the generated layout's status each time a held
card requests data. It strips its card and load parameters before forwarding.

The eight provider references with same-provider replacements on the pinned install are updated
only when the original widget is absent and its replacement is served. This includes five TMX
history cards, ECB key rates, USDA circulars and Yahoo options chains. The USDA card offers the
commodity and circular selectors and posts selected documents using Libre’s existing route. TMX
bond trades and index profile, and Yahoo term structure, stats, smile, surface, straddle, strangle
and spreads have no matching widget on this install. Those nine placements retain their original
IDs so the importer can report them and resolve them if their backend is connected later.

Libre's compact layouts, source and dataset switchers, dynamic title/selector logic, date filters,
chart axis and series selection, and exact visible-column subsets belong to Libre's own interface.
BDOBB opens the selected widget and uses its own controls and renderer. The optional views
adapter also describes line sparklines and hides row-formatting metadata on Libre’s two quote boards.

The downstream adapter translates the public output of the pinned Libre release. The fiscal adapter reads the pinned issuer model from its own process. The image includes upstream components subject to their
original licenses. Preserve their copyright notices and account for applicable corresponding-source
obligations when distributing or offering the image. [Upstream release source](https://github.com/samlazs/libre-terminal/tree/e1efc34ca0a0683f4306125c0c91eec47a499348) · [Notices](NOTICE)

### Earnings Release on the Company dashboard

The Views catalog publishes an OpenBB iframe page for Earnings Release. It receives the card’s
symbol and report selection through OpenBB parameter updates and displays the filed SEC exhibit
as readable text with its source link. The original Libre JSON endpoint at
`/x/earnings_release` continues to serve its frame envelope. For HTTPS proxies or a different
public address, set `LIBRE_PUBLIC_VIEWS_URL` to the client-facing Views base URL, for example
`https://LIBRE_PUBLIC_HOST:8443`. Normal guard rules for framed widgets still apply.

## Known limits

- BDOBB v10 and later place Libre Terminal's Yahoo and SEC statement lines in sections natively.
  An older BDOBB files many of them under "Other".
- Libre Terminal run without the guard (the next section) refuses framed widgets itself, and has
  no setting for it.
- Libre Terminal supports Windows officially and calls Linux experimental. This recipe runs it on
  Linux in a container.

## Without the guard (Libre Terminal 1.1 and later, same machine)

Libre Terminal 1.1 added a setting that admits extra page origins. When Libre Terminal runs directly
on the machine BDOBB runs on, start it with BDOBB's origins and point BDOBB at its own ports
(6900 and 6950); no guard is needed:

```sh
TERMINAL_EXTRA_ORIGINS="tauri://localhost http://tauri.localhost" sh start.sh
```

Checked against 1.2.0: both origins are served and an origin not listed is refused on the data
port. The guard is still what makes it reachable from a container, another machine or a tailnet,
because Libre Terminal accepts only `127.0.0.1` and `localhost` as its host.

## Updating Libre Terminal

The earlier 1.2.0 recipe’s statement responses for the 36 requests (four companies, two providers)
BDOBB records were the same as those of 1.0.0.

The build is pinned to one commit. To move, change `LIBRE_VERSION` and `LIBRE_COMMIT` together in
the `Dockerfile` and rebuild. `guard/test_guard.py` runs offline:

```sh
cd guard && python -m unittest
```

## Credit

All market-data functionality here is [Libre Terminal](https://github.com/samlazs/libre-terminal),
used with its author's blessing. See [NOTICE](NOTICE). The
image fetches it from its own repository at build time and runs its own installer and launcher.


The installer removes Tornado 6.6.1’s public HTTPS test key after checking its exact wheel digest. Running Tornado’s own HTTPS test helpers requires the fixture from the original wheel. The same install step removes two scraped user-agent records containing a private-host URL or a token-like value. The remaining 326,131 records retain their original bytes and order.

## Fiscal and relative date compatibility

The recipe defaults to Libre v1.5.0 plus explicit reviewed compatibility repairs. Fiscal selection lives in the BDOBB guard. Libre retains its own issuer model, discovery, health checks, and dated report endpoints. The optional LIBRE_BDOBB_YAHOO_HISTORY=1 guard setting enables the labelled daily-chart fallback. No additional Python dependencies are needed.

- Treasury Fiscal Year uses September year end and accepts BDOBB FY0/FY-1. Empty keeps the source's latest-published default.
- SEC NPORT Quarter uses calendar quarters. A combined 2026-Q3 becomes year=2026 and quarter=3, superseding a legacy year. Saved numeric-quarter/year requests still work.
- Earnings Release offers FY0, FY-1, FQ0, FQ-1 and FQ-4 alongside dated IDs. Choices match verified published filings; unreported periods display an explicit empty state. The original shared Report group keeps the scorecard and release on the same verified selection, including an explicit empty state.
- Saved Libre @days:/@bday: defaults resolve on every request in New York. bday skips weekends and includes exchange holidays, matching Libre's own UI. They remain relative across restarts. Date fields also retain BDOBB's existing relative grammar.
- Earnings document text uses Canvas/CanvasText in light and dark mode.

Build and qualify the new image before changing an existing service. The regression walk keeps original examples, source/metadata hashes, date contracts, HTTP results and signed-native receipts separate.

### EODHD snapshots on the BDOBB quote card

To use EODHD for the original **Cboe Market Data → Options → Quote** table,
mount an authorized EODHD API token as a read-only backend secret and set
`LIBRE_EODHD_QUOTE_SECRET_FILE` to its in-container path. The guard uses the
EODHD delayed US stock/ETF snapshot. The table displays the source, the
documented 15–20 minute feed delay, and the provider timestamp in UTC. Outside
market hours the last available observation can be older. This setting applies
only to that quote widget. An unavailable EODHD quote reports an error.
