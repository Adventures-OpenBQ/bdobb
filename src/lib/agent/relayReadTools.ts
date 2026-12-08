// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The two reading tools an outside agent gets and Rita does not need.
 *
 * Rita is sent the dashboard with every message. An MCP client is sent
 * nothing, so without these it could create and add but never see what is
 * already there, nor learn the card_id the editing tools ask for.
 *
 * Pure over what they are given: agentRelayStore passes the live stores.
 * A card on a key-maintenance backend is left out, as it is from everything
 * Rita is shown (isCardAgentOffLimits).
 */
import { effectiveParams } from "../paramGroups";
import { isCardAgentOffLimits } from "../providerKeys";
import type { Dashboard, DashboardCard, WidgetDef } from "../types";
import type { RelayTool } from "./relayClient";

export const RELAY_READ_TOOLS: RelayTool[] = [
  {
    name: "list_dashboards",
    description:
      "List the user's dashboards: each one's name, its tabs and how many cards each tab holds, and which dashboard is on screen. " +
      "Call this first to learn the names the other tools take.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_dashboard",
    description:
      "Read one dashboard: its tabs and, for each card, the card_id the editing tools take, its title, the widget it shows, " +
      "the backend that serves it, its current parameters and its place on the grid. Omit dashboard_name for the dashboard on screen. " +
      "This returns the layout, not the data inside the cards.",
    inputSchema: {
      type: "object",
      properties: { dashboard_name: { type: "string", description: "The dashboard's name, as list_dashboards gives it. Omit for the one on screen." } },
    },
  },
];

export type ReadDeps = {
  dashboards: Dashboard[];
  activeId: string | null;
  findWidget: (backendId: string, widgetId: string) => WidgetDef | undefined;
  backendName: (backendId: string) => string | undefined;
  keyMaintBackends: ReadonlySet<string>;
};

const fail = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ error: { code, message }, ...extra });

export function runRelayReadTool(name: string, args: Record<string, unknown>, deps: ReadDeps): Record<string, unknown> | null {
  if (name === "list_dashboards") {
    return {
      on_screen: deps.dashboards.find((d) => d.id === deps.activeId)?.name ?? null,
      dashboards: deps.dashboards.map((d) => ({
        name: d.name,
        tabs: d.tabs.map((t) => ({ tab_id: t.id, name: t.name, cards: visibleCards(t.cards, d, deps).length })),
      })),
    };
  }
  if (name === "get_dashboard") {
    const wanted = typeof args.dashboard_name === "string" ? args.dashboard_name.trim() : "";
    const dashboard =
      wanted === ""
        ? deps.dashboards.find((d) => d.id === deps.activeId)
        : (deps.dashboards.find((d) => d.name === wanted) ?? deps.dashboards.find((d) => d.name.toLowerCase() === wanted.toLowerCase()));
    if (!dashboard) {
      return wanted === ""
        ? fail("NO_DASHBOARD", "no dashboard is on screen; pass dashboard_name", { dashboards: deps.dashboards.map((d) => d.name) })
        : fail("UNKNOWN_DASHBOARD", `no dashboard is named ${wanted}`, { dashboards: deps.dashboards.map((d) => d.name) });
    }
    return {
      name: dashboard.name,
      on_screen: dashboard.id === deps.activeId,
      tabs: dashboard.tabs.map((t) => ({
        tab_id: t.id,
        name: t.name,
        cards: visibleCards(t.cards, dashboard, deps).map(({ card, widget }) => ({
          card_id: card.id,
          title: card.title ?? widget.name,
          widget_id: widget.id,
          widget_name: widget.name,
          backend: deps.backendName(card.backendId) ?? card.backendId,
          params: currentParams(card, widget, dashboard),
          layout: { x: card.layout.x, y: card.layout.y, w: card.layout.w, h: card.layout.h },
        })),
      })),
    };
  }
  return null;
}

/**
 * What the card fetches with: each parameter the widget declares, at the
 * card's own value (groups applied) or else the widget's default, the same
 * reading Rita is sent as current_value.
 */
function currentParams(card: DashboardCard, widget: WidgetDef, dashboard: Dashboard): Record<string, string> {
  const shown = effectiveParams(card, dashboard.groups, widget, dashboard.groupsDisabled === true);
  const declared = Object.fromEntries(widget.params.map((p) => [p.paramName, shown[p.paramName] ?? String(p.value ?? "")]));
  return { ...shown, ...declared };
}

function visibleCards(cards: Dashboard["tabs"][number]["cards"], dashboard: Dashboard, deps: ReadDeps) {
  const all = dashboard.tabs.flatMap((t) => t.cards);
  return cards.flatMap((card) => {
    const widget = deps.findWidget(card.backendId, card.widgetId);
    return widget && !isCardAgentOffLimits(card, all, deps.findWidget, deps.keyMaintBackends) ? [{ card, widget }] : [];
  });
}
