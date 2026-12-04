# V10 cumulative qualification source

This local qualification branch starts at public V10 client
`f45ccfabc29fbaf51374e4bd6cf75a6f7db4373f`. It preserves the bundled Day and Live
Charts and V10 worker/store optimizations while carrying the completed V9
currency, AG Grid, PivotTable export, Maps, Vega, package installer, pin and
ownership fixes.

The cumulative donor is qualified V9 integration source
`46dca9ed422dc72cdc7112a7fc86dbc2963d5089`. Ten adapted commits were applied first;
subsequent files were carried by exact Git blob lineage or merged against their
V9 base where V10 already had newer behavior. Existing generic plugin protocol,
manifest and shell implementations that already matched the donor were retained.
Optional Arts Charts host commands and linked parameter traits come from
`334b094b01e7ca6f523194c0ecba92534db935a7`; the chart package itself remains a
separate optional installation. Backend reads use fixed allowed paths and the
card's configured backend, with credentials owned by the host.

### Optional Art’s Charts packages

On native V10, install one Art’s Charts ZIP through Settings → Plugins and
connect the chart backend. Package 1.0.0 provides the dashboard chart and is the
earliest of the three verified manifests. Packages 1.1.0 and 1.2.0 retain that
widget. Their `arts_chart_snapshot` chat artifacts appear as JSON on V10.
Drawing a snapshot requires the later plugin artifact renderer. Package 1.2.0
polls for candles and studies on V10. Live push requires a host that advertises
both named streams and implements the relay. All three packages declare host
API 1 and AFM 0.11, so those version fields alone cannot establish feature support.

Current source verification on December 4, 2026: 12,242 unit tests passed and
48 skipped; typecheck, lint and production web build passed. Focused plugin host
tests passed 57 cases. Exact unchanged Maps and portable WASM inputs permitted
reuse of their qualified artifacts; the current WASM verification passed.
Staged source and web artifact privacy scans passed. Receipts and source lineage
are retained in the published-recipe walk's `family-intake-20261203` directory.

These checks do not qualify current V10 native, physical iPad, Windows, live
provider, example-dashboard or Libre behavior. Those lanes remain to be run.
This local source checkpoint does not authorize publication or tag promotion.
