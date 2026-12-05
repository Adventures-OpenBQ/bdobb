# Connections

A connection is a backend that answers the OpenBB Workspace `widgets.json`
contract. Everything in the widget library — widgets and apps alike — comes
from one.

Open the rail and click **Connections**.

![The Edit backend dialog](./shots/connections.png)

## The list

Backends are grouped under **Active** and **Inactive** headings, each carrying
a count badge; active means the app reached it on the last discovery run, and
a group with nothing in it is not drawn. Each backend is a card, not a table
row: its name, a status pill, an endpoint URL, a widget count, an app count,
and **Edit**/**Remove** actions.

The widget count on a card reads `Widgets unavailable` for a backend that is
not online, `275 widgets` for one that is, `275 widgets, 12 skipped` when
validation was on and some entries in `widgets.json` were malformed, or
`Widgets rejected` when the whole payload was the wrong shape. The app count
follows the same offline/rejected precedence: `Apps unavailable` when the
backend is not online or its own `apps.json` could not be read, and `3 apps`
(or `0 apps`) otherwise — a reason it could not be read, when there is one,
appears as a note under the card.

Every card offers **Edit** and **Remove**. **Remove** asks first: a
confirmation names the backend, and only its **Remove** button deletes it.

Above the backends, a **Workspace** section lists OpenBB Workspace accounts
with **Add Workspace** — see **Settings and logs**. **Refresh**, beside the
*Your backends* heading, re-runs discovery.

With nothing configured you get *No backends configured. Connect a backend to
populate your widget library.*

## Adding and editing

**Connect backend**, at the foot of the list, opens the same form **Edit** does, in its own dialog
stacked over the list — titled **Connect backend** or **Edit backend**:

- **Name** — required, and what identifies the connection everywhere in the
  UI. Ids are generated internally; there is no id field.
- **Endpoint URL** — required. The base the app appends `/widgets.json` to.
- **Validate widgets** — **Yes** by default. Yes drops malformed entries out of
  `widgets.json` and reports them as skipped; No takes the payload as it
  comes.
- **Validate widgets** and **Location** share a row, and **Key** and
  **Value** the next: **Key** and **Value** are the name of the header, query parameter or cookie your credential goes
  in, and the credential itself, masked; **Location** is **Header** (the
  default), **Query Parameter** or **Cookie**. Leaving **Key** or **Value**
  blank clears both — a half-pair is never stored.

Choosing **Query Parameter** shows a warning, and it means it: a key in the
URL can end up in server logs, browser history and proxies — and, on a failed
request, this app's own log (the host and path are logged; the query string
is stripped first).

The footer is **Cancel** on its own at the left, and **Test** beside a filled
**Add** (or **Update**, when editing) at the right. **Test** probes the draft
you are currently typing, not the saved record, and saves nothing. It shows
*Testing…*, then *Reachable — 275 widgets* or the backend's own error text, or
*Unreachable* if there was none. Editing anything discards the result, and
Test does not gate **Add** or **Update**.

## The status dot

The dot beside a backend's name is never the only signal — it carries the same
word as its label.

- **Green, `Online`** — the last discovery run reached it.
- **Red, `Offline`** — a run was attempted and failed: unreachable, rejected
  credentials, or a response the app could not read.
- **Grey, `Not checked`** — no run has finished for this backend yet. This is
  what you see for a moment after every launch.

Cards move between **Active** and **Inactive** live as discovery finishes.
That is expected.

## On disk

Connections live in `backends.json` in the app's data directory, credentials
included, in the clear. The file kept its old name when the UI was renamed, so
existing installs were not stranded. **Export…** and **Import…** at the top of
the dialog carry them as a `backends.json` file, credentials included (except a
value typed at the startup prompt without Remember me). Import merges by id:
known connections are updated, new ones added, none removed. An update takes
the file's entry, so a file with no credential clears the stored one (unless
it names the same header with no value). They are still
left out of the `bdobb-settings.json` bundle that carries preferences and
folders, so a settings file never holds a credential.

A fresh install seeds one backend named `Local` at `http://localhost:6900`.
That is a starting point, not a promise — if nothing is serving that address
it will simply sit there with a red dot until you edit it. The seed only
happens when the file is absent, so deleting the entry does not bring it
back.

A fresh public install starts with no saved connections. Choose **Add** to
connect your backend; the dialog offers `Local` at `http://localhost:6900` as
a starting point. For the openbq-docker stack, replace that URL with your
Tailscale Serve address. Existing connection files, including an empty list,
are preserved.

## Libre Terminal as a backend

[Libre Terminal](https://github.com/samlazs/libre-terminal) is a local research
terminal built on the OpenBB Platform. It answers the same `widgets.json`
contract, so on the computer it runs on it can stand in for an openbq-docker
stack.

Libre Terminal answers only its own page unless told otherwise. From its
release 1.1, name this app's origins in `TERMINAL_EXTRA_ORIGINS` before
starting it:

- macOS and Linux: `export TERMINAL_EXTRA_ORIGINS="tauri://localhost http://tauri.localhost"`
- Windows: `setx TERMINAL_EXTRA_ORIGINS "tauri://localhost http://tauri.localhost"`,
  then open a new window.

Then connect two backends:

- `http://127.0.0.1:6900` — the OpenBB widgets, financial statements among
  them.
- `http://127.0.0.1:6950` — Libre Terminal's own computed views. It serves no
  `apps.json`, so its card says apps could not be read. That is expected.

Use `127.0.0.1` or `localhost` exactly. Libre Terminal refuses any other host
name, so it is reached only from the computer it runs on. Without the setting,
both connections are **Offline** with *Refused: this backend only answers the
local terminal.*

A widget that opens in a frame may show that refusal in place of its page: a
frame's request carries no origin for Libre Terminal to match. Its statement
routes take one symbol per request; a statement card naming several asks for
each in turn — see **Statement view**.

Libre Terminal's computed views wrap each answer with what it knows about it.
A card shows the answer's own notes — stale, cached, delayed, a feed it could
not reach — as notices, and says so when an answer is marked partial, stale or
a fallback and gives no reason. A text view shows its text. A news view names
each headline's publisher and its minute, and a headline opens its article in
your browser. When a view asks for a wait before retrying, the card's
**Retry** counts it down.

Under the card, a line names the view's sources and the date of its newest
figure, in the view's own words: *Sources: Federal Reserve, ECB, Bundesbank
+7 more* and *As of 2026-11-30*. A source with an address opens it in your
browser; hover over a name for what it supplied. A view with no dated figure,
such as a status page, reads *Not dated*, with its reason in the hover text.

---

Copyright © 2026 SecretoftheUniverse.com LLC. Original documentation is separately restricted under the [Documentation Terms](https://github.com/Adventures-OpenBQ/bdobb/blob/v10.0.0/DOCUMENTATION_TERMS.md). Software, code examples, third-party licenses, and previously granted rights are excluded. Full terms are also included in Quick Help’s Getting started and the Reference Manual’s home page.
