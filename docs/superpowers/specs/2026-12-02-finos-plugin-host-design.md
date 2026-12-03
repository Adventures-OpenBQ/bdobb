# FINOS Workspace plugin host in BDOBB — design (draft)

Date: 2026-12-02. Repo: Adventures-OpenBQ/bdobb. Status: approved by the user on 2026-12-03 with the six proposed calls; gating spike passed on macOS.
Compared against: `finos-labs/finos-workspace` default branch and BDOBB
`origin/main` (adf7b494, 11.0.0).

## Decisions for you (nothing is built until these are ruled)

1. **Where plugins come from.** My call: a local folder the user installs from
   Settings, copied into the app's data folder. BDOBB has no FINOS API server
   to fetch approved packages from.
2. **One new allowed frame source.** The plugin frame must be served from a
   custom app scheme (below). That adds one entry to `frame-src` in
   `src-tauri/tauri.conf.json`. `script-src` of the app itself does not change.
3. **Home line.** My call: build on `main` (new feature, 11.x), not on v5.
   Ruled by the user on 2026-12-03: home line is release/v3, carried forward to later lines and main; the first build ran on main as the reference.
4. **A new dependency or not.** My call: none. Upstream validates messages with
   `zod`; BDOBB does not have it, and the ten guest messages are small flat
   shapes that can be checked by hand, with upstream's size count ported.
5. **Who you trust.** The draft treats installing a plugin as the trust
   decision, with no review step. That fits plugins you build or pick
   yourself. If other people will hand users plugin folders, say so: the
   install screen then needs to show what the plugin asks for before copying.
6. **Editable settings in the first version.** My call: yes. It needs a small
   translator (below). Read-only settings would be nearly free.

## Why

FINOS Workspace adds widget types through plugins: a package with a manifest
(`plugin.json`) and one bundled module (`entry.js`) that follows the Anywidget
contract, `render({ model, el })`. A backend written for a plugin type does not
render in BDOBB today. A host that runs those modules unchanged makes any
front-end-only plugin work, without writing a translator per plugin.

## Goals, non-goals, anti-goals

- Goal: an unmodified upstream plugin whose widget needs only its endpoint's
  data draws in a BDOBB card. Acceptance target: the upstream `plotly-charts`
  example, then `ag-grid`'s `aggrid-table`.
- Non-goal (first version): proxies, secrets and plugin backends
  (`core:proxy:call`, `core:backend:call`), which need a server BDOBB does not
  have; presets; card actions; chat artifacts; agent skills;
  `core:data:query`; `core:dashboard:add-widget`; file answers; plugin-declared
  network sources (`csp`); admin approval and roles; the web and iOS builds.
- Anti-goal: BDOBB's own renderers are not converted. They stay React
  components that share stores, the worker pivot and linking, which a framed
  plugin cannot reach.
- Anti-goal: the app's own `script-src` is never loosened, and plugin code
  never runs in the app's origin.

## Approaches

1. **Host as one more renderer (chosen).** Unknown-to-BDOBB types that an
   installed plugin handles are drawn by a new `PluginRenderer`. Small surface,
   no change to existing widgets.
2. Convert BDOBB's widgets to the plugin contract. Rejected: 61 renderer files
   lose shared state and linking for no user-visible gain.
3. A translator per plugin, as for `aggrid-table`. Kept for types where BDOBB
   wants its own behaviour (its pivot), but it does not scale to plugins we
   have not seen.

## Design

**Frame.** Upstream puts the frame document in `srcdoc`. That cannot work in a
packaged BDOBB: a `srcdoc` frame inherits the app's policy, `script-src 'self'`,
and its origin is opaque, so every script is refused. `HtmlRenderer.tsx`
documents this for `html` widgets and names the fix: serve from a real origin.
So the frame's `src` is a custom Tauri scheme (working name `bdobb-plugin`),
registered in `src-tauri`, that serves exactly one document: the shell page,
with the plugin policy as a real response header. The page must carry what
upstream's generated page carries: a `<div id="root">`, the shell as its one
inline script, and a `data-ws` attribute listing the policy probes
(`connect`, `img`, `inline`, `eval`). Without that attribute the shell skips
the probes and the host would never confirm the policy took effect. The Tauri
asset protocol, which `HtmlRenderer.tsx` names, was considered; a scheme of
our own is chosen because the page needs a stricter policy than the app's. The frame keeps
`sandbox="allow-scripts"` with no `allow-same-origin`, so its origin is opaque
and it has no storage, as upstream requires.

**Shell.** Vendor upstream `frontend/src/plugins/shell/shell.js` unchanged
(713 lines, Apache-2.0, which may be included in an AGPL-3.0 work; keep its
notice and record it under `LICENSES/`). It is the guest half of the protocol
and implements the model, the canary self-check and module loading from a
`blob:` URL. Rewriting it would only create drift.

**Policy.** The upstream floor plus the SHA-256 of the shell script in
`script-src` (the bare floor allows only `blob:` scripts and would block the
shell itself), fixed for every plugin in this version: no
network, `blob:` scripts and workers, `data:`/`blob:` images and fonts, inline
styles. A plugin whose manifest declares extra `csp` sources still loads; the
requests are blocked and the card says which.

**Host.** New `src/lib/plugins/` (protocol constants, message checks, manifest
reader, registry) and `src/components/renderers/PluginRenderer.tsx`. Handshake
as upstream: wait for `ws-shell-ready` from the frame's own window, hand it one
end of a `MessageChannel`, check `hello` (runtime 1, AFM 0.11, every canary
check passed) and only then send `load` with the module bytes. Upstream limits
are kept as constants: 1 MiB per guest message, 100 messages a second, ping
every 5 s, three violations in 10 s ends the frame, 15 s each for `initialize`
and `render`.

**Traits.** `data` (the card's fetched data after `dataKey`), `params`,
`theme` (`{ mode }`, pushed on change), `config` (the widget's settings),
`state` (saved with the card), `capabilities`. Manifest `model.traits`
bindings `param:<name>` and `config:<key>` are honoured. Writes: `params`
through the card's existing param update path, `state` and `config` into card
state.

**Settings.** A plugin widget's `settings.schema` is a flat form of string,
number, integer and boolean fields, some with an `enum`. The existing settings
form (`src/lib/settingsForm.ts`) cannot read it directly: it expects
`{ version, fields }` and knows the types text, number, boolean and select.
Add one translator from the schema, its defaults and the card's current
config to that form's fields (`string` to text, `integer` to number, `enum`
to select), and reuse the form's drawing.

**Commands (first version).** `core:asset:read`, `core:ui:notify`,
`core:ui:open-link` (https and mailto, through the existing opener),
`core:clipboard:write`, `core:download:save`. Every other command answers
`unavailable`, and `capabilities` says so up front, which upstream modules are
required to handle.

**Exports and the agent.** If the module offers `exportOptions`/`exportData`,
its options appear in the card's Export menu. `copilotRows` feeds the agent the
same way a table's rows do.

**Packages.** `plugins/<id>/<version>/` under the app data folder, laid out as
upstream. Install from Settings: pick a folder, validate the manifest
(`manifestVersion` 1, `host.api` 1, `host.afm` "0.11", id and version
patterns), copy it, and record a SHA-256 for each file. Files are checked
against that record on every load. Remove from the same list.

**Which renderer wins.** A native renderer always wins. A plugin draws a type
only when BDOBB has no renderer for it. Types neither side handles keep
today's raw view.

**Manifest reader.** `normalizeWidgets` must keep the raw `data.<type>` block
for a plugin-handled type, as the AG Grid adapter does for its two types.

## My calls (not ruled by you)

- First version is desktop only. Elsewhere a plugin-typed card shows a plain
  message, not a broken frame.
- No choice between a plugin and a native renderer for the same type yet.
- The frame is created when the card is first shown and removed with the card;
  upstream's release-when-scrolled-away is left out.
- Installing a plugin is the trust decision; there is no separate review step.

## Left to the builder

- How the custom scheme is registered on each desktop platform and what its
  origin looks like to `frame-src`.
- Whether `import()` of a `blob:` URL works in the Tauri webview on macOS
  inside an opaque-origin frame. The upstream docs flag WebKit differences.
  Prove this with a spike before anything else; if it fails, stop and report.
- Where card state for `state` and `config` lives.
- Whether Tauri rewrites the policy header on a custom scheme's response, as
  it does for its asset protocol. Check in the same spike.
- Whether `normalizeWidgets` keeps the raw `data.<type>` block today; the
  reviewer could not confirm it.

## Spike result (2026-12-03)

A throwaway Tauri app with BDOBB's pinned versions (tauri 2.11.5, wry 0.55.1)
and BDOBB's packaged content policy plus `frame-src ... bdobb-plugin:` was run
on macOS. Source kept until this work is done at
`~/Developer/_builds/finos-plugin-spike` (`src/main.rs`, `dist/main.js`).

- `register_uri_scheme_protocol("bdobb-plugin", ...)` serving the shell page
  with the policy as a response header works. The frame `src` is
  `bdobb-plugin://localhost/`; the parent sees its origin as `"null"`.
- The unchanged upstream `shell.js` completed the handshake: runtime 1, AFM
  0.11, all ten checks passed (six sandbox checks and the four policy probes),
  so the header policy is in force and Tauri did not replace it.
- `load` with a module's bytes reached `loaded`: `import()` of a `blob:` URL
  works in this webview's opaque-origin frame. A classic worker started from a
  typed `blob:` URL also ran.
- The parent could not read the frame's document.
- Oddity: the frame's `eval` probe also raises a `securitypolicyviolation`
  event on the parent document (`script-src eval`). Harmless, but the host
  must not treat parent-side violation events as its own.
- Not tested: Windows and Linux webviews, where the scheme's address is
  `http://bdobb-plugin.localhost/`; WebAssembly inside the frame.

## Success criteria

- Unit tests: manifest validation (accept, and each refusal), guest message
  checks, trait binding, the settings translator, digest mismatch refuses to
  load.
- A handshake test with a stub guest: wrong version or a failed canary never
  receives `load`.
- In the packaged desktop app: the upstream `plotly-charts` plugin, installed
  from its built folder, draws a figure from a backend widget of type
  `plotly`, follows a theme switch, and exports its figure.
- A plugin that asks for an unavailable command shows its own degraded state,
  and the card stays alive.
- `npm test`, the type check and lint pass.

## Follow-ups (not in this change)

Plugin-declared network sources with a per-plugin approval; a local stand-in
for proxies and plugin backends (needed by `aggrid-ssrm`, `aggrid-sql`, the SQL
explorer); presets; actions; artifacts and skills; choosing a plugin over a
native renderer per type; moving `html` widgets onto the same real-origin
frame so their scripts run in packaged builds.

## Not verified while drafting

- `PluginWidget.tsx` and `PluginFrame.tsx` upstream were not read in full, so
  the trait and command lists above come from the reference docs and
  `protocol.ts`, `limits.ts`, `frame.ts`, `bundle.ts`.
- The reviewer confirmed against the sources: the vendored shell does not
  depend on how the policy is delivered; the Plotly example needs no command
  to draw, switch theme or export (it reads assets only for maps and LaTeX);
  nothing in the Tauri setup blocks a custom scheme beyond `frame-src`.
- The Plotly example's built `entry.js` includes all of Plotly, so it is
  several megabytes; not measured.
- What the upstream `ag-grid` plugin's declared `csp` is for, and whether
  `aggrid-table` draws without it.
- Nothing was run; this is a reading of both code bases.
