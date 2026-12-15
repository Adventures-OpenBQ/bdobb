---
type: Note
tags: [bdobb, help, examples, apps-json]
---

# Example Dashboards

The openbq-docker API serves sixteen example dashboards on its own `/apps.json`, next to its provider apps. Twelve are BDOBB's own: **Built-in widgets**, **Demo providers**, **Video Library**, **V4 core tools**, **Parameters**, **V5 Statement Example**, *Example Dashboard - Version 5.0.0 - Treasury Auctions*, *Example Dashboard - Version 6.0.0*, *Example Dashboard - Version 7.0.0*, *Example Dashboard - Version 8.0.0*, *Example Dashboard - Version 8.0.0 - Pinned Cards* and *Example Dashboard - Version 9.0.0 - Calendars*. A thirteenth BDOBB example, *Example Dashboard - Version 10.0.0 - Live Grid*, is served by the live-grid service's own `/apps.json` (below). Each is an ordinary `apps.json` entry (see [[importing-dashboards|Importing Dashboards]]) that you open from the rail's **Apps** list like any other backend-served app. Every example up to 8.0.0 opens with nothing entered: no key, no sign-up, no configuration. The 9.0.0 example is the first that needs a provider key: EODHD's public demo token, which openbq-docker ships, answers its two price cards and its income card, and its economic and earnings calendars need a real `EODHD_API_KEY`. The 10.0.0 example's cards are live-grid's own widgets, so they resolve once the stack's live-grid service is connected too. The other four are OpenBB Workspace's own dashboards (CFTC Commitment of Traders, BLS, Analysis Dashboard and IMF Explorer), rebuilt for this stack (see **OpenBB Workspace dashboards** below). The TemporalDB service separately serves *Example Dashboard - Version 11.0.0 - TemporalDB* on its own `/apps.json` (below).

BDOBB 10.0.0 pairs with **openbq-docker v10** (Adventures-OpenBQ/openbq-docker, tag `v10.0.0`; see [[openbq-docker-stack|The openbq-docker Stack]]). Every openbq-docker release serves one combined `apps.json` of every BDOBB example from v3 up to its own version, and has from v3 on: openbq-docker v3 serves Built-in widgets, Demo providers and Video Library, its API carrying the `openbb-videos` and EconDB extensions those need, and each later release adds its own version's examples. Both the base compose and the Episode 3 overlay serve them. Built-in widgets, V4 core tools, Parameters, the 6.0.0 and 7.0.0 examples and the 8.0.0 Pinned Cards hold only built-ins, so they need no data from a backend; the others read widgets the stack serves.

The file names `v3.1.0-*` and `v3.2.0-*` record the BDOBB sub-release that introduced each of those examples; they are not renamed.

**Every example names the BDOBB it needs** in its description, usually at the end, as *Opens in BDOBB 4.0.0 or later.* or the like — the description is what the Apps catalogue shows beside **Open**. An example whose dashboard carries BDOBB's own extension needs at least the version that extension belongs to: the Treasury example's Calendar views ride the v4 extension, the V5 Statement Example's Statement view rides the v5 one, both 8.0.0 examples ride the v8 one, which an earlier BDOBB refuses rather than half-imports, and the 9.0.0 example rides the v5 one (its Statement card) but names 9.0.0, the release it was made for.

**No example carries locked widgets.** Locked widgets are one set per install, and importing a file that carries them replaces yours (after asking, when yours hold anything). An example that did would offer every reader that choice, so locked widgets are shared only as their own file, on purpose — see [[locked-and-pinned-widgets|Locked and Pinned Widgets]].

## How they get there

The source of every example is `docs/examples` in the `BDOBB` repository, one `*.apps.json` file per version line (and `v5-financial-demo/apps.json`, with its fixture beside it), and `src/lib/appsJson.examples.test.ts` parses and imports each one exactly as opening it would, so a broken example fails BDOBB's own gate. `pnpm apps:sync` writes them all into openbq-docker's one combined file, `examples/bdobb/apps.json`; on this line the command is `EPISODE=10 pnpm apps:sync`, which keeps the examples of episodes up to 10. Every example under `docs/examples` must be listed in the script's `SERVED` table, and a file it cannot route fails the sync rather than being skipped. On this line the live-grid example also goes, as it is, into openbq-docker's `live-grid/apps.json`, which the live-grid service still reads and serves at its own `/apps.json`. The diff is committed in openbq-docker: its image bakes the file in, and the stack's lanes hook appends it to the API's `/apps.json`.

Each example card carries the BDOBB logo. Its image address is `/openbq/bdobb-logo.svg` on the same backend, which openbq-docker's lanes hook serves without Basic auth, because BDOBB shows only http(s) card images and an image request carries no credential.

## Built-in widgets

One dashboard, six tabs: **Note**, **Markdown**, **Clock** (shown in both the vertical and horizontal layouts), **Website** (framing the OpenBB Workspace docs), **RSS** (a public business-news feed), and **Grouping** — two **Parameter echo** cards sharing one Ticker group, so the chain-link, the numbered badge and the Groups menu are all visible on the same tab without touching a real backend. Every card on this dashboard is a built-in (see [[built-in-widgets|Built-in Widgets]]); none needs data from a backend at all.

## Demo providers

One dashboard, one card per OpenBB provider that answers on openbq-docker v3 with no sign-up of your own, and a seventh card, the Video Library (see below):

| Provider | Key | What the card shows |
|---|---|---|
| EIA | public demo key | Short-Term Energy Outlook (`commodity_short_term_energy_outlook_eia_obb`) |
| Congress.gov | public demo key | Congressional bills of the 119th Congress |
| BLS | none | A named economic series (`CUUR0000SA0`, CPI-U), through BLS search |
| CFTC | none | Commitment of Traders |
| EconDB | none | An economic indicator (real GDP) |
| Nasdaq | none | Historical EPS for `IBM` (`equity_fundamental_historical_eps_nasdaq_obb`). Earlier releases used Alpha Vantage here, whose demo key answers only its own example calls; Nasdaq needs no key at all |

The demo keys come from openbq-docker's committed `credentials.demo.env`, which holds public demo keys (EIA, Congress.gov and EODHD); Compose loads it before `credentials.env`, so your own keys there override them. The demo keys are rate-limited (api.data.gov's `DEMO_KEY` allows 30 requests an hour and 50 a day per IP address). Nothing here is app state, and BDOBB itself carries no provider keys; its Provider API Keys panel only reads and writes the stack's (see [[provider-keys|Provider Keys]]). The full survey of which providers answer keyless and why is in the reference-validation testing notes the app repository carries alongside the reference backend.

## OpenBB Workspace dashboards

Four dashboards from OpenBB Workspace's own gallery, each keyed to the widget ids openbq-docker serves. With the OpenBB domain extensions installed, openbq-docker serves a provider's standard commands on the standard routes (`economy_survey_bls_search_bls_obb`) rather than under the provider's own name (`bls_search_bls_obb`); a dashboard saved with the older ids still opens, because BDOBB maps each old id to its new one. All but the Analysis Dashboard use providers that need no key.

| Dashboard | Cards |
|---|---|
| **OpenBB Workspace - CFTC Commitment of Traders** | Stock-index futures from the COT search, beside 52 weeks of changes in one market's legacy futures positions |
| **OpenBB Workspace - BLS** | BLS search over the nonfarm-payrolls survey, beside one series (`CES0000000001`, total nonfarm employment) since 2016 |
| **OpenBB Workspace - Analysis Dashboard** | Eleven tabs that follow a trading desk from analyst and fundamentals through bull and bear researchers, traders, risk and a backtest gate: EODHD price history for NVDA, AAPL, MSFT and QQQ (one NVDA tab at 5 minutes), and AAPL's annual balance sheet and cash flow. Needs the openbq-eodhd extension and an EODHD key; served from 9.0.0 |
| **OpenBB Workspace - IMF Explorer** | Three tabs: available indicators and indicator data, direction of trade, and PortWatch chokepoint and port volumes, with port information |

OpenBB Workspace's IMF Explorer had two more tabs, built on OpenBB-hosted widgets (`imf_utils_*`) that openbq-docker does not serve; those are left out. Its chokepoint-volume card is a server-side table (`ssrm_table`), which BDOBB draws from 4.0.0; on 3.0.0 the dashboard ships without it. Workspace's own tab strip (`navigation_bar`) is not carried over either, since BDOBB draws its own tabs.

## Video Library

The third example holds one **YouTube** card, the Video Library: pick one of two sample videos and the card plays it. The same card is the seventh on the Demo providers dashboard. The widget (`videos_video_custom_obb`) is served by openbb-api itself, from the `openbb-videos` extension that openbq-docker serves from v3 on, and needs no key; its endpoint answers a bare watch URL and the card frames it. A stack whose openbb-api does not carry that extension has no such widget, and an imported card then reads *Widget videos_video_custom_obb is not on any connected backend.*

In the desktop app the card frames a small page the app serves itself on `127.0.0.1`, which embeds the video; YouTube refuses an embed framed straight from the app's own pages. The web preview frames `youtube.com` directly.

## V4 core tools

The Built-in widgets tabs, plus two for this version's parameter work: **Date expression**, a set of **Date expression** cards showing `T`, `T-5bd`, `T-1m`, `M-1`, `FQ-4` and `Y-1` resolving against the `XNYS` calendar (see [[date-expression|The Date Expression Card]]), and **Period controls**, a **Period echo** card. No credentials are needed.

## Parameters

The v4 parameter features on their own tabs: **Groups** (one value propagated to many cards), **Period pickers** (day, week, month, quarter, fiscal year, date-time and time) and **Dynamic expressions** (relative dates). See [[card-parameters|Card Parameters]].

## V5 Statement Example

Open **Apps → V5 Statement Example → Cash flow** to try a synthetic statement without a provider key. The **Operating** and **Investing** sections each show three details and a total. Operating cash flow is 12 for FY2026-Q3 and 33 for FY2026-TTM. Investing cash flow is −7 and −22.

In builds with **Presentation**, the example opens with **Horizontal lines → Every row** and the preset reads **Custom**. Try **Sections and totals** to remove the dividers between details. **Collapse all** keeps both totals visible. **Expand all** restores the six detail rows. Exports include all eight line items.

The example opens in BDOBB 5.0.0 or later. To apply the standard Statement preset on a grouped table, choose **Pivot → Presentation → Preset → Statement**. See [[statement-view|Statement View]].

openbq-docker serves the `synthetic_cash_flow` widget from v5 onward. The README in `docs/examples/v5-financial-demo/` explains how to serve the same example locally.

## Version 5.0.0 — Treasury auctions

Episode 5's example uses the **Calendar** view (from v4): a table whose rows carry a date can be drawn as a calendar grid instead of rows and columns. The dashboard, *Example Dashboard - Version 5.0.0 - Treasury Auctions*, has two cards, each opened in the Calendar view on a month grid, with one event per auction on its `auction_date`, titled by `security_term` (for example *17-Week*) and grouped by `security_type` (Bill, Note, Bond):

| Card | What it shows |
|---|---|
| Upcoming Treasury auctions | The auctions the Treasury has announced but not yet held |
| Treasury auction results, last six weeks | Held auctions from `T-6w` to `T` — a relative start date, so the window moves with every render instead of freezing on the day the dashboard was built |

Both widgets (`ustreasury_upcoming_auctions_us_treasury_obb` and `ustreasury_auction_results_us_treasury_obb`) are served by the API itself, from the `openbb-government-us` extension openbq-docker's base image installs, and need no API key. The file is `docs/examples/v5.0.0-treasury-calendar.apps.json`.

## Example Dashboard - Version 6.0.0

Rita's stage, and the one example whose name is its version rather than its subject. One dashboard, one tab, three built-in cards: a **Markdown** card explaining what to ask for, a **Clock** on New York, London and Tokyo, and a **Note** to scratch in. Nothing needs a backend or a key — the point is Rita working the board rather than the data.

It ships as `docs/examples/v6.0.0-rita.apps.json`, an ordinary `apps.json` (see [[importing-dashboards|Importing Dashboards]]), and uses built-ins only: open it from the API's apps list, or import it from the file.

Set the **Rita URL** and turn **Context sharing** on in **AI Library ▸ Agents** first, or Rita sees no cards at all (see [[rita-chat|Rita (AI Chat)]] and [[rita-ai-agent-setup|Setting Up the Rita AI Agent]]). Everything the Markdown card invites works: adding a note, renaming the dashboard or a card, moving the clock, adding a tab, and finding a widget that is on no board yet. The **build-dashboard** skill is what tells Rita to do the work herself rather than sending you to add a widget by hand.

## Example Dashboard - Version 7.0.0

The iPad touch showcase. One dashboard, one tab, three built-in cards, each chosen so a touch gesture has something to act on: a **Note** that lists the gestures (tap the rail to open it and tap outside to close it, pinch to zoom, drag to scroll, tap `⋯` for the card menu, double-tap a header's empty background to maximize), a four-zone **Clock** that reflows, and a long **Markdown** card to scroll and pinch.

It ships as `docs/examples/v7.0.0-touch.apps.json` and uses built-ins only, so it works with no backend connected once opened or imported. Open it on an iPad, or on the desktop to see the same board with a pointer.

## Example Dashboard - Version 8.0.0

The News widget on its own: one full-size **News** card in the vertical layout, subscribed to fourteen feeds under **Wires**, **Substack**, **Seeking Alpha** and **Satire** tabs, with *Fed* highlighted. The card opens asking for its server — enter your rss-ticker URL in **Parameters** (on the companion stack, `https://openbq.<your-tailnet>.ts.net:8088`) and the feeds start; change them from the card menu's **Configure feeds…**. The feeds travel in BDOBB's v8 extension, so the file opens in BDOBB 8.0.0 or later. It ships as `docs/examples/v8.0.0-news.apps.json`. See [[news-widget|The News Widget]].

## Example Dashboard - Version 8.0.0 - Pinned Cards

The pinned cards: a **Note** pinned to the top of the tab and a **Clock** pinned to the bottom, with a long **Markdown** card in the grid between them to scroll while the two bands stay put. The Markdown card walks through **Pin widget ▸**, the swap, Maximize and where a pin travels. Built-ins only, so no backend is needed; the pins ride BDOBB's v8 extension, so it opens in BDOBB 8.0.0 or later. It ships as `docs/examples/v8.0.0-pinned.apps.json`. See [[locked-and-pinned-widgets|Locked and Pinned Widgets]].

## Example Dashboard - Version 9.0.0 - Calendars

Episode 9's example, and the first built on **EODHD** data (see [[eodhd-data-provider|EODHD Data]]). One dashboard, two tabs:

| Tab | Card | What it shows |
|---|---|---|
| Markets | EODHD price history, twice | AAPL daily bars, once as a table and once in the **Chart** view; both cards share one **Symbol** and one **Interval** group, so changing either moves both |
| Markets | EODHD income statement | AAPL's last twelve quarters in the **Statement** view, on the same Symbol group |
| Calendars | U.S. economic calendar | EODHD's economic events for `US` as a **Paged** month with even rows; the Source → Release → Statistic filter works on it, because each row carries its publisher and release |
| Calendars | Treasury auction results | The keyless U.S. Treasury results widget as a **Vertical** scroll of weeks, titled by term and grouped by security type, as in the Episode 5 example |
| Calendars | Earnings, seven names | EODHD's earnings calendar as a **Horizontal** day ribbon, filtered by its `symbol` column to AAPL, MSFT, NVDA, AMZN, GOOGL, META and TSLA, each event led by its EODHD stock logo |

Paged, Vertical and Horizontal move a card's `start_date` and `end_date` to the window you scroll to and save that window, so these three cards keep the dates you last looked at (see [[calendar-view|Calendar View]]); the two EODHD calendars open on relative ranges, `T-1mo` to `T+2mo` for the economic calendar and `T-MON` to `T+1m` for earnings, so their first request is bounded.

The EODHD cards (`eodhd_equity_price_historical_eodhd_obb`, `eodhd_equity_fundamental_income_eodhd_obb`, `eodhd_economy_calendar_eodhd_obb` and `eodhd_equity_calendar_earnings_eodhd_obb`) are the `openbq-eodhd` extension's widgets, which openbq-docker v9's API serves, and need `EODHD_API_KEY` set on the stack. Without the extension each EODHD card reads *Widget … is not on any connected backend.*; without a key the backend answers with an error, which the card shows. The Treasury card (`ustreasury_auction_results_us_treasury_obb`) needs no key. The card states, the Calendar modes and the Statement view travel in BDOBB's own extension, so the file names 9.0.0, the release it was made for (its description ends *Opens in BDOBB 9.0.0 or later.*). It ships as `docs/examples/v9.0.0-calendars.apps.json`, carried from the development line's v9.6.2 calendars example and rewritten for this line's widget ids and extension.

## Example Dashboard - Version 10.0.0 - Live Grid

Episode 10's example, and the first whose cards come from a backend other than openbq-api (the API does not list it, since it serves none of its widgets; live-grid's own `/apps.json` does): every card is a widget of the stack's **live-grid** service, which runs in openbq-docker's opt-in `live` compose profile. Add that service as a connection first; until then each card reads *Widget … is not on any connected backend.* One tab, **Live**:

| Card | Widget | What it shows |
|---|---|---|
| Live quotes | `live_grid` | A live grid over AAPL, MSFT, NVDA, TSLA, BTC-USD, ETH-USD and EURUSD: the snapshot, then each quote ticking in place, with each symbol's logo and day and 52-week ranges drawn as bars (see [[tables|Tables]], Live grids) |
| Subscriptions | `subscriptions` | live-grid's own page for the list of symbols it streams, in a frame. live-grid always publishes this widget; a frame needs an absolute address, so live-grid names its own page by `LIVE_GRID_PUBLIC_URL` when the stack sets it and otherwise by the address the request came in on. Through the stack's gateway, the widget's frame points at the gateway's own `/grid/subscriptions`, the one `/grid` page served without the token; the page then asks BDOBB for the connection's credential, so the card draws and edits the watchlist. On a connection straight to live-grid, the frame is live-grid's own page at that connection's address. |
| Tick History | `kdb_ticks` | The last 200 trades for AAPL from the kdb+ tick cache, as a table |
| Day Chart | `day_chart` | AAPL, MSFT and NVDA in a horizontal strip of session-based intraday lines, with source and date labels |
| Live Chart | `live_chart` | AAPL at one-minute bars, drawn as candles and volume: seeded from live-grid's `/series`, then each trade folded into the newest bar over the live grid's socket (see [[charts|Charts]]) |
| Cached Price Chart | `kdb_cache_chart` | AAPL daily prices through the kdb+ cache, drawn as an ordinary chart widget |
| S&P 500 Sector Map | `sector_map` | The S&P 500's sectors as a treemap, sized by weight in SPY and coloured by each sector SPDR fund's day change |

The file carries nothing in BDOBB's own extension beyond its tab order, so the BDOBB it names, 10.0.0 or later, is the release it was made for. It ships as `docs/examples/v10.0.0-live-grid.apps.json`, carried from the development line's v10.0.0 example with its two chart cards, and `pnpm apps:sync` writes it into openbq-docker's combined `examples/bdobb/apps.json` like every other example, but the API's `/apps.json` drops it, as it drops every app with a card that is neither one of its widgets nor a BDOBB built-in (openbq-docker `lanes/openbq_lanes.py`). It also writes it, as it is, into `live-grid/apps.json`, which the live-grid service reads and serves at its own `/apps.json`: that is where BDOBB finds it, once live-grid is a connection.

## Example Dashboard - Version 11.0.0 - TemporalDB

Episode 11's example is served by TemporalDB itself, on its own `/apps.json`. It appears in the rail's **Apps** list once a TemporalDB connection is added. It is not in `docs/examples`, and `pnpm apps:sync` does not carry it.

The first time a workspace asks for it, TemporalDB saves two example queries into that workspace, as `temporaldb-examples`. Asking again finds the same two. Opening the example binds its query cards to the TemporalDB connection that served it. One tab, **TemporalDB**:

| Card | Widget | What it shows |
|---|---|---|
| TemporalDB explorer | `temporaldb_explorer` | The explorer opened on `eodhd.eod` at silver (see [[temporaldb-explorer|TemporalDB Explorer]]) |
| AAPL daily prices (example) | `temporaldb_query` | The dataset example: EODHD daily prices for `AAPL.US` |
| FRED series against EODHD closes (example) | `temporaldb_query` | The SQL example: a FRED series (`DGS10` by default) joined by date to every cached EODHD daily close |

Both query cards read only what TemporalDB has already accepted, so until the stack's captures of EODHD prices and the FRED series are accepted, they show TemporalDB's *accepted cached inputs unavailable* error rather than an empty table. If TemporalDB cannot seed an example, the dashboard still opens and that card asks you to choose a query. Opens in BDOBB 11.0.0 or later.

---
*Source: BDOBB `docs/examples/v3.1.0-builtins.apps.json`, `docs/examples/v3.1.0-demo-providers.apps.json` and `docs/examples/v3.2.0-video-library.apps.json`, `docs/examples/v3.1.0-openbb-workspace.apps.json` and `docs/examples/v9.0.0-openbb-workspace-analysis.apps.json` (from bdobb-dev/bdobb-v2 `docs/examples/openbb-workspace/` on `main`), `scripts/apps-sync.mjs` and `package.json` (`openbqDocker`) at 10.0.0; `docs/examples/v5-financial-demo/` at 5.0.0; the user's pairing rulings of 2026-10-14 (the combined file from v3 on, openbq-docker v3's `openbb-videos` and EconDB extensions, `credentials.demo.env`, the logo route); BDOBB `docs/examples/v4.0.0-builtins.apps.json`, `docs/examples/v4.0.0-parameters.apps.json` `docs/examples/v5.0.0-treasury-calendar.apps.json` , `docs/examples/v6.0.0-rita.apps.json` and `docs/examples/v7.0.0-touch.apps.json` at `v7.0.0`; `docs/examples/v8.0.0-news.apps.json` and `docs/examples/v8.0.0-pinned.apps.json` at 8.0.0; `docs/examples/v9.0.0-calendars.apps.json`, `scripts/apps-sync.mjs` and `src/lib/calendarView.ts` at 9.0.0; `BDOBB` `src/lib/appsJson.examples.test.ts`; `openbq-docker` `requirements.in` and `examples/bdobb/` at `v7.0.0`; `examples/bdobb/README.md`, `examples/bdobb/apps.json` and `lanes/openbq_lanes.py`; `docs/examples/v10.0.0-live-grid.apps.json` and `scripts/apps-sync.mjs` at 10.0.0, and `src/components/renderers/LiveChartRenderer.tsx` on the v10 line, and openbb-docker v10.1.7 `live-grid/widgets.json`; openbq-docker `v10.0.0` `live-grid/widgets.json`, `live-grid/apps.json`, `live-grid/app/main.py` (`/widgets.json`) and `credentials.env.example`; TemporalDB's own `/apps.json`.*
*See also: [[importing-dashboards|Importing Dashboards]] · [[built-in-widgets|Built-in Widgets]] · [[rita-chat|Rita (AI Chat)]] · [[card-parameters|Card Parameters]] · [[calendar-view|Calendar View]] · [[reference-validation|Reference Validation]] · [[locked-and-pinned-widgets|Locked and Pinned Widgets]] · [[news-widget|The News Widget]] · [[provider-keys|Provider Keys]]*

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v10.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
