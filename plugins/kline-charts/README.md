# KLineChart Live Chart add-in

Draws the v10 Live Chart (`live_chart`) with KLineChart 10.1.1 instead of
Lightweight Charts, when **Settings ▸ Layout ▸ Live Chart engine** is
**KLineChart**. Design: `docs/superpowers/specs/2026-12-06-v10-kline-live-chart-addin-design.md`.

Build with `pnpm --dir plugins/kline-charts install --frozen-lockfile --ignore-scripts`
and `pnpm --dir plugins/kline-charts build`. The `dist` folder is the installable
package: install it from **Settings ▸ Plugins**. The host records its own
per-file integrity hashes when it installs the folder; `dist/integrity.json` is
an additional reproducible build inventory.

KLineChart is Apache-2.0. Its NOTICE, which carries a TradingView copyright line
for the Lightweight Charts code it contains, ships in `dist/THIRD_PARTY_NOTICES.txt`.
