// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect } from "react";
import type { CandleChartHandle } from "../lib/candleChart";

/**
 * The card's add-in settings, applied to a running chart in place: the
 * settings panel saves on every edit, and a remount would refetch the bars
 * and reopen the socket each time. The handle skips settings it already has,
 * including those it was built with.
 */
export function useAddInConfig(chart: CandleChartHandle | null, config: Record<string, unknown> | undefined,
  configRef: { current: Record<string, unknown> | undefined }) {
  const text = JSON.stringify(config ?? {});
  useEffect(() => {
    configRef.current = config;
    chart?.applyConfig?.(config);
    // `config` is a fresh object each render; its text is the change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, text]);
}
