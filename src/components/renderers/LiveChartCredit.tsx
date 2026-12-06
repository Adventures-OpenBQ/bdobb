// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { KLINECHART_CREDIT_LABEL, KLINECHART_CREDIT_URL } from "../../lib/liveChartEngine";
import { TRADINGVIEW_CREDIT_LABEL, TRADINGVIEW_CREDIT_URL } from "../../lib/lwChart";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import { openCredit } from "./TradingViewRenderer";

/**
 * The Live Chart's credit line, for whichever engine drew it: KLineChart's when
 * its add-in draws (a TradingView credit there would be untrue), TradingView's
 * for Lightweight Charts, which asks for it.
 */
export function LiveChartCredit({ addIn }: { addIn?: ResolvedPluginWidget }) {
  return addIn ? (
    <a className="tv-credit" href={KLINECHART_CREDIT_URL} onClick={openCredit}>{KLINECHART_CREDIT_LABEL}</a>
  ) : (
    <a className="tv-credit" href={TRADINGVIEW_CREDIT_URL} onClick={openCredit}>{TRADINGVIEW_CREDIT_LABEL}</a>
  );
}
