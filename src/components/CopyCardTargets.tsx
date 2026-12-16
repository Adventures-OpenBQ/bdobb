// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useDashboardStore } from "../stores/dashboardStore";
import { logError } from "../lib/logger";

/** Mounted only while Copy to is expanded; destination edits need not render the card. */
export function CopyCardTargets({ cardId, onChoose, onlyDashboardId }: { cardId: string; onChoose: () => void; onlyDashboardId?: string }) {
  const dashboards = useDashboardStore((s) => s.dashboards);
  const copyCardTo = useDashboardStore((s) => s.copyCardTo);
  return dashboards.filter(dashboard => onlyDashboardId === undefined || dashboard.id === onlyDashboardId).flatMap((dashboard) => dashboard.tabs.map((tab) => (
    <button
      key={tab.id}
      type="button"
      role="menuitem"
      onClick={() => {
        if (onlyDashboardId !== undefined && dashboard.id !== onlyDashboardId) return;
        onChoose();
        void copyCardTo(cardId, dashboard.id, tab.id).catch((err) =>
          logError(`failed to copy card ${cardId}: ${err}`),
        );
      }}
    >
      {dashboard.tabs.length === 1 ? dashboard.name : `${dashboard.name} › ${tab.name}`}
    </button>
  )));
}
