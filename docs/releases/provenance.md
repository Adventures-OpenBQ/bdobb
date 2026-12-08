# Fresh release provenance

## Local assembly

No remote configured. All builds and tags remain local until v3, v4 and v5 qualify. Cron deferred by the user. Existing repositories and tags preserved.

## v3 candidate

- Maintained pre-model tree: bdobb-dev/bdobb-v2 local v3.3.3, 94f98be47d4b60fa8809995b424622d481570b35. Exported tracked files without source Git objects.
- Apps source donor: maintained bdobb-v2 v4.0.5, 58f9985e4db0fdeb6dbfb11ff3dc68088494f56b.
- Apps discovery: PR32 c035aa47692148cec1f6391e3ecdc470c196a7c8, adapted from maintained v4.0.5 contracts/components to preserve import conflicts and dark/light v3 boundary. Original work credits retained in source; PR https://github.com/bdobb-dev/bdobb-v2/pull/32.
- Apps conflict fix donor: 1a3608efd28b0e1355e835e397cec6d54573f39f; modal/latency fixes included in maintained v4.0.5 donor. No System theme, advanced library or model scope copied.
- Modern compatibility donor: published Adventures-OpenBQ/bdobb v3.0.0, 23a776383f447a58d9975a66214a589d86a3b8ef; ordinary-state PR339 scope adapted; analytical runtime excluded.

## Verification ledger

- Original exported donor: typecheck, lint, production build pass.
- Initial sandbox unit run aborted after real loopback-server tests timed out. No product change made.
- Isolated unrestricted retry: ParamControls and discovery, 43 tests pass.
- Full unrestricted baseline: 2741 passed; one subprocess timeout passed on isolated retry (all 6 release-script tests).
- Apps focused suite: 301 passed; existing app/rail regression: 107 passed; new Apps real-store integration: 11 passed.
- Compatible export/account suite: 323 passed, 5 account-placement failures; corrected General placement and all 64 settings tests then passed.
- Analytical layout-overlay no-write regression: failed before fix, then 114 import/export tests passed.
- Reference conformance: 6 passed against OpenBQ reference on loopback port 7780, source a6293707576e16edda8305adda95b07b6a4b968b, image sha256:70f9290e99bfa3a32b10f3c47eeb57c53f325b5f38484adc97ecf6d4128c516f. This advertises 71 widgets and includes a later Pivot example; v3 refuses that analytical app.
- Web/security: 31 passed. Native check interrupted to reduce concurrent compilation load; resume with two jobs.
- Initial cumulative unit run: 2896 passed; six subprocess test timeouts under concurrent build/native load. Final post-fix run limits worker concurrency.
- No release qualified; no local tag yet.

Original source copyright and Apache-2.0 licensing retained. Carried source PRs include contributions credited to Claude in their original commits; the new repository records source provenance rather than retaining historical Git objects.

## Reference qualification procedure

Ruling: use the October 6 earlier-session curated reference pin a6293707576e16edda8305adda95b07b6a4b968b rather than the historical baseline pin named in the initial plan. This preserves the already repaired PDF fixtures and measures this fresh client against the same reference used earlier today. Cost if wrong: repeat qualification against the older baseline separately.

Use new per-widget render receipts, interactive PDF and Omni checks, Apps import/group controls, export round trips, screenshots and browser error capture. Browser requests use a test-only CORS adapter with unchanged reference responses, matching the earlier rehearsal; native transport does not use that adapter. Never reuse earlier passing widget results for this source tree.

- Post-guard unit run with default five-second timeout: 2,898 passed, five mocked release-script timeouts, six opt-in skips. All six release-script tests passed on isolated retry. Repeating the full gate with the earlier session's two workers and fifteen-second test timeout.
- Browser regression: 90 passed, one stale repository-link expectation failed; all three Help tests passed after updating the expected final repository URL.
- Initial reference Apps browser check failed because browser CORS blocked discovery. Repeated with the earlier rehearsal adapter; no product change made for this transport restriction.

- Fresh reference rendering: 71/71 passed with zero captured page errors. Interactive multi-PDF Open, SQL Omni submit, Live Grid, Highcharts and Vega-Lite included. Cron examples qualify rendering only.
- Reference contracts plus real onboarding import/export: seven tests passed, preserving 14 tabs, all source cards and three groups. Analytical app refusal verified.
- Reference browser Apps/grouping: passed with linked Toyota→Tesla requests and no-write analytical refusal.
- Reference live numeric refresh/Run: passed after startup discovery settled. Numeric 5,000 ms widget refreshed; Run widget did not poll and one click issued one additional request.
- OpenBQ Docker smoke: nine of nine passed against image sha256:f88fe41f131878ebb08508084dc34afb359cdac9443b99f0dd28f10aefd852c8, catalogue 995 widgets. Includes eight representative live tables and historical chart view; not whole-catalogue certification.
- Typecheck, lint, production build, cargo check --locked --offline -j 2 and scrub passed.
- Ruling: serial full regression with a sixty-second per-test bound after repeated subprocess startup timeouts at five/fifteen seconds; no assertion was removed or changed. Cost if wrong: slow tests remain slow, requiring separate performance investigation.

- User documentation updated: Quick Help, 31-page in-app Reference Manual, standalone v3 manual and user guide. Apps discovery, conflict choices, compatible/plain exports, optional account preferences and deferred cron documented. Legacy analytical/manual recipes labeled as historical source checkpoints assigned to clean v4/v5.
- Refreshed light/dark rail and General screenshots, plus blank-credential Workspace account screenshots (superseded 2026-10-08: the Workspace account panel moved to Connections, so `workspace-account-*.png` now show the Workspace connections group and the General shots show User Settings). Visually checked; help/index/search/image/generator checks passed (46 tests), standalone relative links verified.
- Final Chromium regression: 91 passed, one opt-in reference skip; reference Apps browser acceptance separately passed.

- Actual onboarding saved chart views: categorical and time-series views both rendered with SVG evidence and zero page errors; separate fresh receipt preserved.

- Native macOS app bundle built successfully; Info.plist reports version/build 3.0.0. No signing submission or native profile launch performed.
- Final serial unit run: 2,900 passed, seven opt-in reference skips, three release-fixture launch timeouts. Launcher isolation measured env/Bash at 4–10 seconds versus direct Bash at 0.07–0.53 seconds; fixture stubs now invoke /bin/bash with all guard assertions unchanged. Retry pending.

- Final release-fixture retry passed all six assertions (155 seconds total, each under 60 seconds), using direct Bash launchers. Cumulative unit coverage: 2,903 passing assertions and seven opt-in reference skips; final fixture-only change lint passed. Qualification uses the full run plus isolated corrected fixture rerun, not a claimed single all-green run.

## Charting add-ins moved to charting-plugins (2026-12-06)

User ruling: Maps (MapLibre), Vega and KLineChart are charting plugins in their own local repository, `charting-plugins` (AGPL-3.0-only, ids `bdobb-maps`, `bdobb-vega`, `bdobb-kline-charts`), runnable both in FINOS Workspace and here. Maps and Vega install at v3; KLineChart at v10.

- Removed from this line: `plugins/maps` (last v3 change e4c8ac6) and `plugins/vega/render.mjs` with the bundled-Vega path (`src/lib/plugins/bundledVega.ts`, the `virtual:bdobb-vega` Vite module, the `vega`, `vega-lite` and `vega-interpreter` dependencies, `e2e/vega-addin.spec.ts`). Their donor copies are in charting-plugins (`docs/provenance.md` there): maps from eb5f03b (v3) and 88731bb (v10), vega from 68cc6e6, each committed unchanged before its adaptation. Their guest tests and conformance moved with them.
- `chart-vegalite` is a delegated native type (`DELEGATED_TYPES`): where the add-in host runs, the installed Vega add-in draws it, and without it the card asks for it. The web edition and Android keep the Plotly conversion.
- Host additions for those packages: the `definition` trait (`data[type]`, checked against the handle's schema by `src/lib/plugins/definition.ts`, ported from FINOS Workspace 688a52d `frontend/src/plugins/definition.ts`, Apache-2.0, checks unchanged); manifest `dataSources`, `identity`, `server.backend` and widget `server.routes`; handle types may contain `_` as upstream allows; and `core:backend:call` for the route `map-resource`, answered by the host from the card's declared sources by id (its `endpoint` and `kind` are accepted and ignored). `core:map:resource` stays for older installed Maps, and an add-in that never reads `definition` is not refused for having one.
- FINOS package checksum ported from v10 88731bb (`finosChecksum`, verified at install and load, with its tests).
- Verification: typecheck, lint, knip, full unit run (3,847 passed, 12 skipped), production build. `src/lib/plugins/chartingPlugins.conformance.test.ts`, run with `CHARTING_PLUGINS_DIR`, installs the three built packages through the real installer, checksum and registry. A real-Chromium check drove this host's `host.ts`, `commands.ts` and `MapResourceClient` with the built Maps 0.3.0 inside the vendored frame shell under the exact frame CSP: the declared GeoJSON came through `core:backend:call` with the host-held credential and drew. The same check drew Vega 1.0.0 with a filter transform. Native packaged launch not performed.
- Published (2026-12-07): charting-plugins is public at https://github.com/Adventures-OpenBQ/charting-plugins (`main` a603b8f). The help's chart pages link its releases page, https://github.com/Adventures-OpenBQ/charting-plugins/releases, for the add-in ZIPs (the user creates the releases; the ZIPs are a603b8f builds).
- v3 no TradingView library (user ruling 2026-12-08, "Nothing should be using trading view anymore. It should only use Kline or Plotly"; carried from v10 `fbf3541`). The `advanced_charting` card, which the reference backend titles "TradingView Chart", was drawn with `lightweight-charts` 5.0.8 (TradingView, Apache-2.0) and carried a "Rendered by TradingView" link. It is now drawn with `klinecharts` 10.1.1 (Apache-2.0, new on this line; the version the `bdobb-kline-charts` add-in builds with) through `src/lib/klineChart.ts`, which is v10's module, in both editions, with no add-in and no credit line; a close-only feed is KLineChart's area type as a line of closes. Removed: the `lightweight-charts` dependency (and its `fancy-canvas`), `src/lib/lwChart.ts`, the credit link and its opener. `TradingViewRenderer` is renamed `AdvancedChartRenderer`; the chart handle type is `src/lib/candleChart.ts`. Licensing: the Lightweight Charts attribution duty ended with the dependency, so its paragraph left `NOTICE`; KLineChart's own NOTICE, which names code derived from Lightweight Charts with TradingView's copyright, is reproduced in `THIRD_PARTY_NOTICES.md` and pointed to from `NOTICE`. "UDF" remains the name of the history route the widget's backend serves. `DEPENDENCY-COVERAGE.json`, `SOURCE-MANIFEST.json` and `LICENSES/dependency-evidence`, where present, are the release's records and were not regenerated.
