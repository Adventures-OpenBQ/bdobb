# KLineChart Live Chart add-in for v10 — design

Date: 2026-12-06. Branch: `claude/friendly-meitner-7s7rlv`, based on `release/v10`
(tag `v10.0.0`, 88731bb). Nothing here is pushed.

> **Superseded (2026-12-06).** The engine setting and the in-repo
> `plugins/kline-charts` were removed: the add-in now lives in charting-plugins
> as `bdobb-kline-charts`, and the native Live Chart draws only with it, on
> FINOS traits and stream events. See `docs/releases/provenance.md`, "Charting
> add-ins moved to charting-plugins". This document records the staging design.

## Intent

Stage KLineChart as an alternative engine for the v10 Live Chart, packaged as an
add-in, so that Art's Charts can later be built on the same engine. Lightweight
Charts stays the default and stays unchanged.

## Decisions — confirmed by the user (2026-12-06)

- **Release line:** v10. The Live Chart is a v10 feature (V10-P4), so the work
  belongs to v10 (ruling of 2026-10-11: a change belongs to its feature's version).
- **Scope:** the Live Chart (`live_chart`) only. The TradingView (UDF) card and
  browser mode keep Lightweight Charts. The Live Chart has two paths — the
  quote-socket path and the chart-stream (`chartStreamV1`) path — and the setting
  applies to both: they are one card, and one card drawn by two engines
  depending on the backend would be a surprise. (Correction: an earlier note
  called the chart-stream path a separate "Chart Stream card"; it is not.)
- **Engine choice:** a setting.
- **Packaging:** an installed add-in like Maps (MapLibre), not a bundled one like
  Vega. `plugins/kline-charts/` has its own `package.json`, lockfile, `build.mjs`
  and notices; its `dist/` is installed from Settings → Plugins. KLineChart never
  enters the app's `package.json`, lockfile or `THIRD_PARTY_NOTICES.md`.
- **Missing add-in:** when the setting asks for KLineChart and the add-in is not
  installed, the card draws nothing and says how to install it, as Maps cards do.
- **Art's Charts:** `Adventures-OpenBQ/arts-charts-openbq` is attached for the
  follow-on work. It is BUSL-licensed and stays out of this repository.

## Decisions — mine, for review

- **Credit line.** A chart drawn by KLineChart must not carry "Rendered by
  TradingView". The card shows "Rendered by KLineChart", linking to
  `https://klinecharts.com/`, in the same place. Apache-2.0 does not require a
  visible credit; this keeps the card's existing convention truthful.
- **Settings bundle, not Workspace sync.** `liveChartEngine` travels in a
  settings export/import (a portable preference) but is not one of Workspace
  sync's native keys: whether the add-in is installed is per machine, so
  syncing the choice could leave another machine's cards on the install message.
- **Re-seed view.** Lightweight Charts keeps zoom and pan across a re-seed
  (`setBars` after the first). KLineChart's data loader returns to the newest
  bar on a reset; bar spacing is kept. Accepted for staging, recorded as a gap.
- **Wick width.** The chart-stream path asks Lightweight Charts for two-pixel
  wicks. KLineChart draws one-pixel wicks and has no setting for it. Accepted
  for staging, recorded as a gap.

## Design

### The add-in package (`plugins/kline-charts/`)

- `plugin.json`: id `bdobb-kline-charts`, widget `live_chart_kline` handling the
  new viz type `kline-live-chart` (a built-in type such as `live_chart` is
  refused by the manifest validator). No permissions, no CSP additions. Traits
  are the Live Charts package's: `symbol`, `options`, `theme`, `paint`.
- `src/contract.ts`: the host contract the add-in implements (`UdfBar`,
  `CandlePaint`, `CandleChartHandle`, `CandleColors`, the `CARD_BG`/`TEXT`/`GRID`
  tokens), restated so the package typechecks on its own like Maps.
  `test/contract.test.ts` holds each one equal to the host's, checked by
  `tsconfig.test.json` (`pnpm typecheck` runs both configurations).
- `src/chart.ts`: `mountKlineCandleChart(el, options)` returns the host's
  existing `CandleChartHandle` (`setBars`, `updateBar`, `applyTheme`,
  `latestPlottedBar`, `dispose`), so the host side needs no new chart contract.
  - Data enters through KLineChart's `setDataLoader`: `setBars` resets and
    answers the initial `getBars`; `updateBar` goes through `subscribeBar`, which
    replaces the newest bar on an equal timestamp and appends a later one.
  - Volume is a small custom indicator in its own pane, coloured up/down like the
    Lightweight Charts histogram. The built-in `VOL` indicator is not used: it adds
    moving averages and recalculates its whole history on every tick.
  - Theme uses the host's `CARD_BG`/`TEXT`/`GRID` tokens (via `contract.ts`).
  - Intraday axes print the reader's local clock, matching `lwChart.ts`.
  - The wheel belongs to the card (ruling 2026-10-04): a capture-phase listener
    stops wheel events before KLineChart's handler, without `preventDefault`.
  - First non-empty `setBars` fits the data: bar spacing = plot width ÷ bars,
    clamped to KLineChart's limits.
  - Options the Live Chart never passes (`closeOnly`, `wickWidth` > 1) are not
    supported by this engine; the option type excludes them.
- `src/render.ts`: the anywidget entry, the same trait handling as
  `plugins/live-charts/entry.tsx`.
- `build.mjs`: pins KLineChart 10.1.1, bundles with esbuild, writes `dist/` with
  `plugin.json`, `entry.js`, `entry.css`, `THIRD_PARTY_NOTICES.txt` (KLineChart's
  LICENSE, its NOTICE — which carries a TradingView copyright line because
  KLineChart contains code derived from Lightweight Charts — and the bundled
  Lightweight Charts licence) and `integrity.json`.

### The host

- **Setting** `liveChartEngine: "lightweight-charts" | "klinecharts"`, default
  `"lightweight-charts"`, in `Settings`, the loader's normaliser, the settings
  bundle (portable preference, like `numberShortcutTarget`) and the Settings
  dialog's Layout section.
- **`mountLiveChart`** takes an optional installed add-in. With one it loads the
  add-in's verified bundle (`loadBundle`) instead of the bundled Live Charts
  module; frame, traits, paint batching and lifecycle are shared.
- **`useLiveChartEngine`** (`src/lib/liveChartEngine.ts`) reads the setting and
  the plugin registry; the renderer keys its chart on the result, so a change of
  engine, or installing or removing the add-in, remounts the chart.
- **`LiveChartRenderer`** reads the setting. Native app + KLineChart: resolve
  `kline-live-chart`; installed → mount through it, credit KLineChart; not
  installed → message "Install the KLineChart add-in in Settings → Plugins to
  draw this chart." — before any fetch, socket or stream. Browser mode, or the
  default setting → today's path. Both the quote-socket and the chart-stream
  renderer take the add-in; `LiveChartCredit` shows the matching credit.
- **Help:** Settings and Logs (Layout), Charts and Credits describe the setting,
  the add-in and the two gaps.

## Verification

- Add-in: unit tests for the chart adapter (mocked KLineChart: data loader
  calls, volume colours, theme styles, wheel, fit), and a package test that the
  built `dist/` passes the host's manifest validator and installs with integrity.
- Host: settings normaliser and bundle tests; `mountLiveChart` with an add-in;
  `LiveChartRenderer` engine selection and the missing-add-in message.
- Gates: typecheck, lint, the affected unit suites, production build.
- A browser check that the built add-in draws candles and volume and takes a tick.

## Not in this change

TradingView (UDF) cards and browser-mode Live Charts; two-pixel wicks and
close-only lines on KLineChart; keeping zoom and pan across a re-seed; Art's
Charts.
