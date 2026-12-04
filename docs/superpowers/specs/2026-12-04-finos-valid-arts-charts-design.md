# One Art's Charts package, valid on BDOBB and on FINOS Workspace — design (draft)

Date: 2026-12-04. Status: awaiting the user's approval.

Repos, all local and unpushed:

- Host: Adventures-OpenBQ/bdobb, branch `claude/main-arts-charts-widget`.
- Widget and chart server: arts-charts-openbq, branch
  `codex/optional-arts-charts-plugin` (widget 1.2.1 at `435485b`).
- Stack: openbq-docker, branch `claude/main-arts-charts-backend`, which vendors
  the chart server (`v12/arts-charts`) and carries the gateway.

Reference host: `finos-labs/finos-workspace` (Apache-2.0), read at commit
`688a52d`. Every FINOS rule quoted here was read at that commit.

## Intent

The maintainers of OpenBB Workspace answered the pluggable-charts RFC
(openbq-org/OpenBB#7744) by moving commercial integrations out of the core and
into widget plugins; that plugin system is now FINOS Workspace. Art's Charts is
already an optional, separately licensed (BUSL-1.1) widget plugin for BDOBB,
and BDOBB's plugin host is a port of FINOS's. The user wants Art's Charts
staged the FINOS way: **one package** that FINOS Workspace's own checker
accepts and that draws a live chart there, and that BDOBB installs unchanged.

Today the package is blocked by FINOS's `plugin_check` because it uses four
things BDOBB added on top of the FINOS contract.

## Goals

- One package (`plugin.json`, `entry.js`, `entry.css`, notices) that:
  - passes FINOS's `scripts.plugin_check` with no error, checked in CI at a
    pinned FINOS commit;
  - draws a chart with studies and live candles in a local FINOS Workspace,
    with the chart server added as an ordinary connection;
  - installs from its ZIP in BDOBB and behaves as 1.2.1 does today: no polling
    once streams deliver, saved charts, exports. Inline chat snapshots are
    the one thing given up (see Non-goals).
- BDOBB's host offers the plugin nothing FINOS does not, under FINOS's names,
  so the next FINOS plugin works in BDOBB and the next BDOBB plugin is valid
  on FINOS.

## Non-goals

- Compatibility with the 1.0.0 to 1.2.1 ZIPs or with the BDOBB-only commands
  they use. Nothing has been pushed or released; the old commands are removed.
- Inline chat snapshots, on either host (the user's decision, 2026-12-04).
  FINOS gives a widget in chat no read of a connection, and the
  chat-artifacts spec (`2026-12-03-plugin-chat-artifacts-design.md`) rules
  out carrying the image in the transcript. Keeping the picture would need a
  BDOBB-only grant, which the user declined in favour of one contract.
- A plugin backend bundled in the package (`backend/`), FINOS proxies, or
  direct network access from the frame (`csp.connect-src`).
- Resuming a live stream from a checkpoint after a reconnect.
- Publishing the package anywhere, or any push. Both wait for the user's word.

## Anti-goals

- Two manifests or two build profiles. One package is the point.
- BDOBB keeping a private dialect of the contract under FINOS's names. Where
  BDOBB must carry extra information to a widget, it does so in a way the
  FINOS checker accepts and a FINOS host ignores.
- Art's Charts code in the AGPL host, or a credential reaching the frame.
- A plugin gaining a general read of its connection. Reads stay one endpoint
  with a closed set of operations.

## Constraints (FINOS rules that shape the design)

- Manifest: `publisher {name, url?}` and `checksum` are required. `checksum`
  is `sha256-` + base64url of SHA-256 over the sorted lines
  `path\0hex-sha256\n` of every file except `plugin.json`. Unknown keys under
  `contributes` are rejected; every widget has `handles` or `standalone: true`.
- Permissions are a closed list. `core:backend:call` means "a route of the
  plugin's own bundled backend" and is only valid with `server.routes`.
  There is no `core:backend:stream`.
- Trait bindings are a closed list: `data`, `params`, `definition`, `config`,
  `adminSettings`, `state`, `theme`, `capabilities`, `meta`, `param:<name>`,
  `config:<key>`. There is no `boundParams`.
- `core:data:read`: the `data` trait is the JSON the widget's one endpoint
  returned (after `dataKey`).
- `core:data:query`: `{ body }` is merged into the JSON body of the widget's
  own endpoint request, which must be `POST`; at most 256 KiB; a body key that
  names a widget param is refused; answers JSON only. Server calls are limited
  to 2 a second with a burst of 10 per widget.
- `core:data:stream`: the widget's `data.streamEndpoint` in `widgets.json`,
  opened by the host as a WebSocket with the widget's params as query values
  and the connection's credentials added server-side. One per widget.
  Receive-only: the module gets `msg:custom` events
  `{kind: "workspace-event", name: "stream", messages: [...]}` and
  `name: "stream-status"` with `state` (`connecting`, `live`, `retrying`,
  `closed`). JSON text, at most 256,000 characters a message, batched every
  100 ms or 200 messages. A param change reconnects.
- Artifacts: declared on the widget as
  `artifact: { description, data }` (`data` a closed, bounded JSON Schema);
  the widget needs `core:data:read` and a trait bound to `data`.

## Approaches

1. **Through the connection (picked by the user).** The chart server grows a
   FINOS-shaped front: one POST endpoint answering every read, one combined
   receive-only stream per card. The widget uses `core:data:query` and
   `core:data:stream`; BDOBB's host implements both as FINOS does. Works on
   any FINOS deployment by adding a connection and stays live on both hosts.
   Costs work in the chart server, the widget and the host.
2. **Bundled backend.** The package carries `backend/` in front of the chart
   server and uses `core:backend:call` in FINOS's meaning. Declined: FINOS
   buffers backend answers, so no live data; each deployment needs a superuser
   to build and run a container; BDOBB's desktop app would have to run plugin
   backends.
3. **Direct sockets from the frame.** Ruled out: the server's address would be
   written into the manifest, so it could not be one package, and the frame
   would need credentials.

## Design

### 1. Reads: one POST endpoint, asked through `core:data:query`

- The chart server's widget of type `arts-charts` is declared in
  `widgets.json` with `"method": "POST"` and one endpoint. Its plain answer
  (no operation named) is what the widget needs to draw first paint for the
  card's params, and arrives on the `data` trait.
- The same endpoint takes a body field naming an operation and its arguments,
  and answers each read the widget makes today: the studies list
  (`ta_registry`), a study snapshot (`ta_snapshot`), bars (`series`), symbol
  information (`symbol_meta`) and a saved chart (`charts/<id>`). The
  snapshot image is not among them: nothing in the package reads it now.
  The operation set is closed; anything else is a 4xx.
- The widget's params stay query values, as today (FINOS gives each param a
  location of query, header or body, and refuses a query body key only when
  it names a body-located param; read in `frontend/src/plugins/authority.ts`).
  The body carries only the operation, with its arguments under one nested
  key. The gateway's query grammar is therefore unchanged. (My call.)
- The existing GET routes stay on the chart server: Rita, the gateway policy
  and other clients use them. The POST endpoint is a front over the same
  handlers, not a second implementation.
- The gateway (`funnel-gateway/charts-policy.mjs`) admits the POST endpoint
  with its closed operation set.
- Host: `core:data:query` as FINOS defines it, including the POST-only rule,
  the 256 KiB cap, the param-name refusal and the 2-a-second limit, so that a
  widget that works in BDOBB is not surprised on FINOS. BDOBB's
  `core:backend:call` (GET on the connection, with its path allowlist) is
  removed; the name is left unimplemented, as FINOS's own meaning is not
  offered.
- Widget: every `core:backend:call` becomes a `core:data:query`; it stays
  within the rate limit at start-up (today a card makes about four reads).

### 2. Live data: one combined stream, asked through `core:data:stream`

- The chart server serves one WebSocket per card, named by
  `data.streamEndpoint` on the `arts-charts` widget. The query carries the
  card's params. Each message is JSON and tagged as candles or studies; the
  server sends a full snapshot first, then changes.
- The chart server, not the widget, holds the two upstream conversations
  that 1.2.1's widget holds through the relay: live-grid's `chart-stream`
  (subscribe, ack, pong, resync) and the study series. It owns the cursor.
  When upstream asks for a resync, or the upstream socket drops, it
  resnapshots downstream; the widget never sends anything.
- No message exceeds 256,000 characters: snapshots are chunked.
- This is a port, not a reuse: the chart server's `live_grid.py` speaks only
  HTTP today, and the subscribe/ack/resync logic lives in the widget
  (`client/src/lib/accepted/`, `useAcceptedCandles.ts`, `useStudySeries.ts`)
  and the host relay.
- The stream needs live-grid reachable from the chart server
  (`ARTS_CHARTS_LIVE_GRID_URL`, already set in the stack) and chart-stream
  switched on there. Without it the endpoint refuses the socket and the
  widget keeps polling through `core:data:query`, as 1.1.0 polled.
- Host: `core:data:stream` as FINOS defines it: one stream per card from
  `streamEndpoint`, the two `msg:custom` event shapes, the batching, the
  retry (1 s doubling to 15 s), credentials added by the host (the ticket
  path the relay uses today). BDOBB's `core:backend:stream` relay, its two
  stream names and the `stream:*` capability entries are removed.
- Widget: the relay socket shim and both stream readers are replaced by one
  listener on the stream events. It chooses stream over polling when
  `capabilities` includes `core:data:stream` and the stream reports `live`.
- The gateway admits the new socket path the way it admits the two it
  replaces, with a ticket and no lease.

### 3. Chat snapshots: removed from the package

- The package drops the `arts_chart_snapshot` widget and the plugin-level
  `contributes.artifacts` list. It contributes one widget.
- BDOBB's host drops `contributes.artifacts` and the snapshot fetch that
  served it. It does not gain FINOS's widget-level `artifact` now: no
  plugin would use it. (My call; add it when a plugin needs it.)
- Rita's `snapshot_chart` still saves the snapshot on the chart server. In
  chat its answer is a reference in words (which chart, which snapshot),
  not a picture; the saved chart opens in an Art's Charts card as today.
  Rita stops emitting the `arts_chart_snapshot` artifact. (My call.)
- This supersedes the inline-drawing part of the chat-artifacts spec; that
  spec gets a dated note saying so.

### 4. Bound parameters: carried in `capabilities`

The widget uses bound-parameter names for two things: not overwriting a
group-linked param when it restores a saved chart, and letting a linked
interval win over the saved one. FINOS has no such trait. BDOBB's host adds
one `bound:<param>` entry per group-linked param to the `capabilities` array
(a binding the FINOS checker accepts; BDOBB already added entries there). The
widget reads them; on FINOS there are none and it treats no param as bound.
The `boundParams` trait is removed from host and widget.

### 5. Manifest, package and CI

- `plugin.json` gains `publisher` and `checksum`; `package.py` computes the
  checksum at build time. Version 2.0.0, since the host contract it needs
  changed.
- BDOBB's host validates `checksum` when present, by FINOS's rule, and
  rejects a package whose files do not match it.
- CI in the widget repo (it has none today): typecheck, the widget tests,
  build the package, then run FINOS's `scripts.plugin_check` from a checkout
  of `finos-labs/finos-workspace` pinned to a commit recorded in the repo.
  Any reported error fails the job. Moving the pin is a reviewed change.
- BDOBB's host tests gain the package's `plugin.json` as a fixture (the
  manifest only: the built code is BUSL and stays out of the AGPL host), so
  a host change that stops accepting it fails there too.

## Order of work

The checker cannot pass until parts 1 to 5 are all in, so the CI gate is the
last step; until then the checker runs in CI as a report. Suggested order:
reads (1), stream (2), snapshot removal (3), bound params (4), manifest and gate (5),
then the two live checks. Each part lands with host, widget and server
together, because nothing has to stay compatible in between.

## Acceptance

1. FINOS `plugin_check` reports `ok` for the built package, in CI.
2. BDOBB live check, same method as the fifth relay run
   (`docs/superpowers/evidence/2026-12-03-plugin-stream-relay-live-stack.md`):
   eleven-card dashboard through the gateway, no candle or study polls once
   streams deliver, no reconnects over several minutes, client CPU no worse
   than 1.2.1's 46% of a core, and a Rita snapshot answered in chat as a
   reference, with the saved chart opening in a card.
3. FINOS live check: FINOS Workspace run locally from its own compose file,
   the package placed in its plugins directory, pinned and approved, the
   chart server added as a connection, addressed directly (not through the
   funnel gateway, whose tickets are for the desktop app's origin) with its
   Basic pair stored as an `Authorization` header on the connection. FINOS
   adds a connection's stored headers to both the POST and the stream
   handshake (`source_proxy.py`, `ws_relay.py`; read, not yet run), and the
   chart server already checks Basic on sockets. An Art's Charts card shows candles and
   studies and stays live for several minutes within FINOS's limits. Torn
   down afterwards; findings recorded beside the relay evidence.

## Left to the builder

- The exact body field names, the stream's message tags and chunk size.
- Whether first paint uses the plain endpoint answer or an immediate query.
- How the chart server shares one upstream chart-stream subscription between
  cards on the same view, if it does.
- Host module layout for the two new commands and the removal of the old.
- The CI provider's file layout and caching.

## Risks

- **FINOS's rate limit (2 a second, burst 10).** A dashboard of many cards
  each making several reads may hit it on FINOS though not in BDOBB if the
  host did not enforce the same limit; hence the host enforces it.
- **A moving target.** FINOS states no stability promise for the contract.
  The pinned commit makes drift a visible, reviewed change rather than a
  surprise.
- **Server-side stream state.** The chart server now holds a live-grid
  subscription per card. Its limits (live-grid's `subscription limit`, seen
  once in the relay runs) need handling there, not in the widget.
- **Local FINOS run.** It may need services or settings this machine lacks;
  if it cannot be stood up, acceptance 3 is reported as not met, not waived.
