// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import renames from "./widgetIdRenames.json";

/**
 * Widget ids an OpenBB backend renamed when it installed the OpenBB domain extensions
 * (openbb-equity, -economy, -fixedincome, -derivatives and the rest). Without them a
 * provider serves its standard commands on its own route (`tmx_equity_quote_tmx_obb`);
 * with them, on the standard route (`equity_price_quote_tmx_obb`). The list is
 * openbq-docker's `docs/widget-id-map.json`: 166 old ids, each with its replacement.
 */
export const RENAMED_WIDGET_IDS: Readonly<Record<string, string>> = renames;

/** The id `widgetId` was renamed to, or undefined when it was never renamed. */
export function renamedWidgetId(widgetId: string): string | undefined {
  return Object.hasOwn(RENAMED_WIDGET_IDS, widgetId) ? RENAMED_WIDGET_IDS[widgetId] : undefined;
}
