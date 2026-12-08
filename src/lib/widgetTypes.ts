// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What WidgetCard can draw, and what it deliberately cannot.
 *
 * These are DECLARED, not derived: WidgetCard dispatches across several early
 * returns and a switch, and restructuring it so a test could read one list
 * would be a change to production code for a test's benefit. The cost is
 * stated plainly -- adding a renderer without adding its type here leaves the
 * conformance check answering from a stale list. The disjointness test catches
 * the one case that would silently pass either way.
 */
export const RENDERED_TYPES: ReadonlySet<string> = new Set([
  "table",
  "chart",
  "markdown",
  "html",
  "metric",
  "iframe",
  "note",
  "clock",
  "pdf",
  "multi_file_viewer",
  "rss",
  "keys",
  "local_table",
  "markdown_editor",
  "news",
  "param_echo",
  "youtube",
  "chart-highcharts",
  "chart-vegalite",
  "newsfeed",
  "live_grid",
  "omni",
  "advanced_charting",
  "picture_in_picture",
  "live_chart",
  "day_chart",
]);

/**
 * Types the reference backend publishes that BDOBB shows as raw JSON. This is
 * the designed exercise of the raw fallback, not a gap: a card still renders,
 * readably, rather than failing. The set is asserted by the conformance suite
 * so a NEW upstream type arrives as a test failure rather than as a silent
 * enlargement of the set of widgets shown as raw JSON.
 */
export const KNOWN_UNRENDERED_TYPES: ReadonlySet<string> = new Set<string>();

/**
 * Native types an installed add-in may claim. The app still knows them (they stay in RENDERED_TYPES, so the
 * reference conformance check counts them as drawn), but where the add-in host runs, the add-in that claims
 * one draws it; without that add-in the card asks for it. chart-vegalite: the Vega add-in from charting-plugins;
 * the web edition, which has no add-in host, keeps its Plotly conversion. live_chart: the KLineChart add-in;
 * the web edition draws with the KLineChart library the app bundles. day_chart: the same KLineChart add-in's second widget; the web edition
 * keeps its SVG strip.
 */
export const DELEGATED_TYPES: ReadonlySet<string> = new Set(["chart-vegalite", "live_chart", "day_chart"]);
