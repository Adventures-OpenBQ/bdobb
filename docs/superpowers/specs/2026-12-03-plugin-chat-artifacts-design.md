# Rita's chart snapshots in chat, drawn by the Art's Charts widget — design (draft)

Date: 2026-12-03. Repos: Adventures-OpenBQ/bdobb (branch
`claude/main-arts-charts-widget`, off `main` 4fc621b7) and arts-charts-openbq
(branch `codex/optional-arts-charts-plugin`, 8862539). Status: awaiting the
user's approval. Supersedes, for `main`, part 3 of the v12 wiring
(`2026-10-26-v12-rita-inline-snapshots-design.md`), whose server half stands.

> **Superseded in part, 2026-12-04.** The inline-drawing part of this design
> is superseded by `2026-12-04-finos-valid-arts-charts-design.md`: snapshots
> are no longer carried in the chat transcript. The `arts_chart_snapshot`
> widget, `contributes.artifacts` and the chat artifact surface are removed,
> and Rita's `snapshot_chart` answers a text reference (chart id, snapshot id,
> revision) instead of an artifact. The server still renders and keeps the PNG.

## Base

The host work builds on the staged, uncommitted ZIP-install change on this
branch (the tree of tested commit `334b094b`): it is what gives
`core:backend:call` its chart reads and `PluginRenderer` its backend. It is
settled and is committed first, on the user's word, before anything here.

## Intent

When Rita calls `snapshot_chart` in a BDOBB chat, the picture appears in the
chat beside her answer. On `main` Art's Charts is an optional widget the user
installs from a ZIP, so the base app must carry no chart code: the installed
widget draws the picture. Today the artifact falls to the raw JSON view.

## Goals

- With the widget installed and an Art's Charts server connected, an
  `arts_chart_snapshot` artifact shows its PNG inline in the chat, on every
  platform that hosts plugins (desktop and iPad).
- It still shows after the app restarts and the chat is reopened: the
  transcript keeps only the artifact's ids, and the picture is fetched again.
- No credential reaches the widget's frame, the transcript or its export.
- Any plugin can draw a chat artifact type it declares, through one small,
  general extension point.

## Non-goals

- An "Open chart" action from the snapshot (v12 had one; no host hook here).
- Editing or re-rendering a chart from chat.
- The web preview and Android: no plugin host there, so they keep the fallback.

## Anti-goals

- Chart code, or the Art's Charts package, in the base app's bundle.
- Any field of an artifact steering a credentialed request. Artifact content
  is untrusted: any MCP server can emit one.
- A plugin gaining a general read of the backend. The new read is one fixed
  path shape.

## Approaches

1. **The widget's frame draws it (picked by the user).** The widget's manifest
   declares the artifact type; the chat mounts the installed widget's frame.
   Costs a new contribution kind and a binary read path in the host; gains a
   real extension point and keeps the base app free of Art's Charts knowledge.
2. **The host shows the PNG itself.** About 40 lines in the chat view: check
   the two ids, fetch the image, show it. Cheapest, and works without the ZIP,
   but the base app would know one Art's Charts artifact type. Declined.
3. **Vendor the Art's Charts package behind a build flag** (how v12 did it).
   Ruled out: it puts the package back in the base app.

## Design

### Host (bdobb)

1. **Manifest.** `contributes.artifacts`, optional: a list of
   `{ type, widget }`. `type` matches `^[a-z][a-z0-9_-]{0,47}$` (artifact types
   use underscores, unlike widget types). `widget` names a widget id in the
   same manifest. Refused: a built-in artifact type (`markdown`, `text`,
   `table`, `chart`, `html`, `tool-error`), a duplicate type, an unknown
   widget id. A manifest without the key behaves as today.
2. **Registry.** `resolvePluginArtifact(type)` answers the installed plugin
   widget that draws an artifact type, or null. Ties between two installed
   plugins resolve the way widget types already do.
3. **Chat view.** In `ArtifactView`, after the built-in types and before the
   JSON fallback: when `resolvePluginArtifact(type)` answers and the platform
   hosts plugins, mount the widget's frame with the artifact's `content` as
   its `data` trait, empty params, and nothing writable. The frame is keyed by
   the artifact's uuid. A chat frame never writes to the dashboard store.
4. **Which server.** The frame's backend is the first connected backend whose
   widget catalogue lists a widget of a type the same plugin handles (for
   Art's Charts, type `arts-charts`). With none, the frame gets no backend and
   the widget says it is not connected. "Connected" means the backend has
   catalogue entries, including an offline backend's last-known ones. With two
   Art's Charts servers connected the first is asked, and a snapshot taken on
   the other reads as "no longer kept": accepted, because the artifact must
   not name its own server (my call).
5. **The picture read.** `core:backend:call` additionally admits exactly
   `charts/<uuid>/snapshots/<uuid>.png`, with no parameters, and answers the
   bytes as a buffer. Only `image/png` is accepted, capped at 16 MiB (the
   gateway's own PNG cap). The host attaches the connection's credentials; the
   frame never sees them. No new permission: the widget already holds
   `core:backend:call`.
   Failures (my calls, from the reviewer's question): a 404 from the server
   is a successful answer `{ status: 404 }` with no buffer, so the widget can
   say "no longer kept"; no backend, and every other failure, is the existing
   `unavailable` error. The frame is not pushed a signal when a backend
   appears later: the widget's Retry is the recovery, and it reads the
   backend current at that moment.
6. **Fallbacks.** Widget not installed, or a platform without a plugin host:
   one line, "Install the Art's Charts widget to see this snapshot", in place
   of the JSON dump, for this artifact type only when no plugin answers and
   the content carries the `arts-chart-snapshot/1` schema. (My call. It is the
   one place the base app names the schema; say if you would rather keep raw
   JSON and no mention at all.)

### Widget (arts-charts-openbq, `client/plugin`)

7. **Manifest.** A second widget, `arts_chart_snapshot`, with no `handles`
   (so it is never offered as a dashboard card), no params, the `data` trait
   read-only, permission `core:backend:call`; and
   `contributes.artifacts: [{ "type": "arts_chart_snapshot", "widget": "arts_chart_snapshot" }]`.
8. **Entry.** `render` branches on the widget being drawn. For the snapshot
   widget it mounts the existing `ArtsChartsSnapshot` component, unchanged,
   with a host whose `chartsFetch` goes through `core:backend:call`. Its
   states stand: loading, shown, no longer kept (30 days), failed with Retry,
   not connected, not a snapshot.
9. **Version.** The package becomes 1.1.0. The 1.0.0 ZIP and its recorded
   hash stay valid for hosts without this feature. An older host installs
   1.1.0 too: its manifest reader ignores unknown keys under `contributes`.

### Carried from v12

10. BDOBB commit `4d65a2a9`: the captured Rita stream fixture and its chat
    store test, which prove a real `snapshot_chart` turn yields the artifact.
    Commit `9289556e` is not carried; this design replaces it.

## Constraints

- AGPL-3.0-only in bdobb; BUSL-1.1 in arts-charts-openbq. No file crosses.
- The frame keeps its existing sandbox and CSP. The picture is shown as a
  `data:` URL inside the frame, as the widget's inbox already does.
- No push, tag or publish; work stays on the two local branches.

## Left to the builder

- Whether the chat reuses `PluginRenderer` with a stand-in card or shares a
  smaller frame component with it, provided point 3 holds.
- The frame's size in chat (my call: full message width, 16:9, no scroll).
- How `render` learns which widget it is drawing. The host passes no widget
  id, only traits and permissions, so infer it from the `data` trait.
- Loading cost: each snapshot mounts the widget's bundle (about 970 kB).
  Mount on render for now; deferring until scrolled into view is a later step.

## Tests that show it works

- Host: manifest accept and refuse cases; registry resolution; the new read
  admits only the fixed path, refuses parameters, non-PNG and oversize;
  `ArtifactView` mounts the frame when a plugin answers and falls back when
  none does; a chat frame makes no dashboard store write.
- Widget: the snapshot branch renders each state; a malformed artifact
  fetches nothing.
- The carried stream fixture test.
- Not covered here: the physical iPad run, which belongs to the handoff's
  acceptance.
