// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { localPresentation } from "./pivotPresentation/card";
import { validateSqlGraph } from "./linkedSql/persistence";
import { persistedCard } from "./widgetData/persistence";
import { isLinkedMetricCard } from "./builtins";
import { decodeLinkedKpiOptions } from "./widgetData/kpi/settings";
import { loadJsonDir, removeJson, saveJson } from "./jsonStore";
import { parseExchange } from "./calendar";
import { notifyDashboardChanged } from "./dashboardSync";
import { ABSENT, loadJson } from "./jsonStore";
import { isRecord } from "./isRecord";
import { pluginWriteFits } from "./plugins/limits";
import { parsePresets } from "./presets";
import { PIN_EDGES } from "./types";
import { readDockSeeThrough } from "./dockSeeThrough";
import type { Dashboard, DashboardCard, DashboardTab, ParamBinding, ParamGroup, PinEdge } from "./types";

const DIR = "dashboards";

const pathFor = (id: string) => `${DIR}/${id}.json`;

/**
 * v8 locked widgets: the hidden dashboard that holds them, one tab per edge,
 * stored as `dashboards/docks.json` like any dashboard so the same load and
 * save code reads and writes it. It belongs to the app, not to a local
 * workspace: every dashboard and every workspace shows the same docks.
 */
export const DOCKS_ID = "docks";
/** What each edge is called in the UI -- DockBand and Settings share these. */
export const DOCK_LABEL: Record<PinEdge, string> = {
  top: "Locked at Top",
  bottom: "Locked at Bottom",
};
export const DEFAULT_DOCK_ROWS: Record<PinEdge, number> = { top: 6, bottom: 8 };

/**
 * A dock band is never shorter than two rows nor absurdly tall. 24 rows is
 * already most of a large monitor's height -- past that the band is the
 * window and the dashboard it is docked to has nowhere to render.
 */
export const DOCK_ROWS_MIN = 2;
export const DOCK_ROWS_MAX = 24;
/** Leniently, as a file is read: a missing or non-numeric edge is its default, and each is clamped. */
export function clampDockRows(v: unknown): Record<PinEdge, number> {
  const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const one = (edge: PinEdge) => {
    const raw = o[edge];
    const n = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : DEFAULT_DOCK_ROWS[edge];
    return Math.min(DOCK_ROWS_MAX, Math.max(DOCK_ROWS_MIN, n));
  };
  return { top: one("top"), bottom: one("bottom") };
}

/** The docks before anything is locked: both edges empty, default rows. Never written until edited. */
export function makeDefaultDocks(): Dashboard {
  return {
    id: DOCKS_ID,
    name: "Locked widgets",
    hidden: true,
    tabs: PIN_EDGES.map((edge) => ({ id: edge, name: DOCK_LABEL[edge], cards: [] })),
    dockRows: { ...DEFAULT_DOCK_ROWS },
  };
}

export const isDocks = (d: Pick<Dashboard, "id">): boolean => d.id === DOCKS_ID;

/**
 * A group as an older file wrote it: groupType arrived at v5.1.0.
 */
type StoredGroup = Omit<ParamGroup, "groupType" | "source"> & { groupType?: string; source?: unknown };

/**
 * A card as an older file wrote it: `groupIds` was replaced by `bindings`
 * at v5.1.0. Both are optional because either era's file may carry neither.
 */
type StoredCard = Omit<DashboardCard, "bindings"> & {
  bindings?: ParamBinding[];
  groupIds?: string[];
};
type StoredTab = Omit<DashboardTab, "cards"> & { cards: StoredCard[] };

/**
 * What a dashboard looks like on disk: either the current shape (`tabs`), or
 * a file written before tabs existed (a flat `cards` array). `withDefaults`
 * is the only place a legacy file is normalized into the current shape — on
 * read, not on write, so a dashboard written before tabs existed keeps
 * loading correctly and converges to the new shape the next time it's saved.
 * Mirrors the authLocation/validateWidgets pattern in backendsFile.ts.
 */
type StoredDashboard = {
  id: string;
  name: string;
  groups?: StoredGroup[];
  groupsDisabled?: boolean;
  presets?: unknown;
  exchange?: unknown;
  revision?: unknown;
  extensions?: Dashboard["extensions"];
  hidden?: unknown;
  dockRows?: unknown;
  dockSeeThrough?: unknown;
} & ({ cards: StoredCard[] } | { tabs: StoredTab[] });

const isString = (value: unknown): value is string => typeof value === "string";

const arrayOf = (value: unknown, check: (item: unknown) => boolean): boolean =>
  Array.isArray(value) && value.every(check);

const optionalArrayOf = (value: unknown, check: (item: unknown) => boolean): boolean =>
  value === undefined || arrayOf(value, check);

function isStoredGroup(value: unknown): boolean {
  return isRecord(value) && isString(value.id) && isString(value.name)
    && isString(value.paramName) && isString(value.value)
    && (value.groupType === undefined || isString(value.groupType));
}

function isStoredBinding(value: unknown): boolean {
  return isRecord(value) && isString(value.groupId) && isString(value.paramName);
}

function isStoredColumnFilter(filter: unknown): boolean {
  if (!isRecord(filter) || !isString(filter.id) || !Object.hasOwn(filter, "value")) return false;
  const value = filter.value;
  if (isString(value)) return true;
  if (!isRecord(value)) return false;

  const { min, max, from, to } = value;
  if (min !== undefined || max !== undefined) {
    return from === undefined && to === undefined
      && (min === undefined || Number.isFinite(min))
      && (max === undefined || Number.isFinite(max));
  }
  return (from !== undefined || to !== undefined)
    && (from === undefined || isString(from))
    && (to === undefined || isString(to));
}

function isStoredTable(value: unknown): boolean {
  return isRecord(value)
    && (value.configurationName === undefined || isString(value.configurationName))
    && optionalArrayOf(value.columnOrder, isString)
    && optionalArrayOf(value.hidden, isString)
    && optionalArrayOf(value.sorting, (sort) =>
      isRecord(sort) && isString(sort.id) && typeof sort.desc === "boolean")
    && optionalArrayOf(value.columnFilters, isStoredColumnFilter);
}

function isStoredCard(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.layout) || !isRecord(value.params)) return false;
  const { x, y, w, h } = value.layout;
  return isString(value.id) && isString(value.widgetId) && isString(value.backendId)
    && Object.values(value.params).every(isString)
    && [x, y, w, h].every(Number.isFinite)
    && (value.title === undefined || isString(value.title))
    && (value.table === undefined || isStoredTable(value.table))
    && optionalArrayOf(value.bindings, isStoredBinding)
    && optionalArrayOf(value.groupIds, isString);
}

/** Check the fields normalization and rendering depend on before accepting a file. */
function isStoredDashboard(value: unknown): value is StoredDashboard {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name)) return false;
  if (!optionalArrayOf(value.groups, isStoredGroup)) return false;
  if ("tabs" in value) {
    if (!arrayOf(value.tabs, (tab) =>
      isRecord(tab) && isString(tab.id) && isString(tab.name) && arrayOf(tab.cards, isStoredCard))) return false;
  } else if (!arrayOf(value.cards, isStoredCard)) return false;
  const stored = value as StoredDashboard;
  try {
    validateSqlGraph("tabs" in stored ? stored.tabs.flatMap(t => t.cards) : stored.cards, undefined, true);
    return true;
  } catch { return false; }
}

/**
 * A group written before groupType existed is keyed by its own paramName. A source (spec
 * 2026-11-13 §4) is kept only whole and only on a symbol group: anything else drops the source,
 * never the group or the file. A source naming a card that is gone is kept -- the group's menu
 * says "Source unavailable" and the group works on its saved list.
 */
function withGroupType(groups: StoredGroup[] | undefined): ParamGroup[] | undefined {
  return groups?.map(({ source, ...stored }) => {
    const group: ParamGroup = { ...stored, groupType: stored.groupType ?? stored.paramName };
    const whole = isRecord(source) && typeof source.sourceWidgetId === "string" && source.sourceWidgetId !== ""
      && typeof source.columnId === "string" && source.columnId !== "";
    return whole && group.groupType === "symbol"
      ? { ...group, source: { sourceWidgetId: source.sourceWidgetId as string, columnId: source.columnId as string } }
      : group;
  });
}

/**
 * `groupIds` named a group and meant "bound on that group's own paramName";
 * a binding says the same thing explicitly. An id naming no group on the
 * dashboard is dropped here rather than carried: groupsForCard used to
 * filter such ids on every read, and a dangling binding would only ever be
 * filtered the same way.
 */
function withBindings(card: StoredCard, groups: ParamGroup[]): DashboardCard {
  const { groupIds, linkedMetric, ...rest } = card;
  // A plugin part over its cap, or a config that is not an object, is dropped: the store would have refused it.
  const presentation = localPresentation(rest.pivotPresentation);
  if (presentation) rest.pivotPresentation = presentation;
  else delete rest.pivotPresentation;
  if (rest.plugin !== undefined) {
    const plugin = isRecord(rest.plugin) ? { ...rest.plugin } : {};
    if (!isRecord(plugin.config) || !pluginWriteFits({ config: plugin.config })) delete plugin.config;
    if (!pluginWriteFits({ state: plugin.state })) delete plugin.state;
    rest.plugin = plugin;
  }
  if (linkedMetric !== undefined && rest.linkedSource && isLinkedMetricCard(rest)) {
    const metric = decodeLinkedKpiOptions(linkedMetric);
    if (metric.ok) Object.assign(rest, { linkedMetric: metric.options });
  }
  if (!groupIds) return rest;
  const bindings = [...(rest.bindings ?? [])];
  for (const id of groupIds) {
    const group = groups.find((g) => g.id === id);
    if (group && !bindings.some((b) => b.paramName === group.paramName)) {
      bindings.push({ groupId: id, paramName: group.paramName });
    }
  }
  return bindings.length > 0 ? { ...rest, bindings } : rest;
}

function withDefaults(stored: StoredDashboard): Dashboard {
  // Every field is named explicitly rather than spread, which is why a new
  // one has to be added here too: without this line groupsDisabled would be
  // written correctly and then silently dropped on the very next read.
  const groups = withGroupType(stored.groups);
  const cards = (list: StoredCard[]) => list.map((c) => withBindings(c, groups ?? []));
  const tabs =
    "tabs" in stored
      ? stored.tabs.map((t) => ({ ...t, cards: cards(t.cards) }))
      : [{ id: crypto.randomUUID(), name: "Main", cards: cards(stored.cards) }];
  const seeThrough = readDockSeeThrough(stored.dockSeeThrough);
  // Older local files retain the original ID for repair after a parent is deleted.
  // Mark only the specific missing edge. Portable imports validate independently.
  const ids = new Set(tabs.flatMap(tab => tab.cards.map(card => card.id)));
  for (const tab of tabs) for (const card of tab.cards) {
    const link = card.linkedSource;
    if (link && !ids.has(link.sourceWidgetId))
      card.linkedSource = { ...link, localMissingId: link.sourceWidgetId };
  }
  return {
    id: stored.id,
    name: stored.name,
    tabs,
    groups,
    groupsDisabled: stored.groupsDisabled,
    // Lenient, as the group shape is: a malformed entry is dropped, never the file.
    presets: parsePresets(stored.presets),
    // Lenient like presets: a catalogue calendar, or another name kept for repair (2026-10-24).
    exchange: parseExchange(stored.exchange),
    // A revision that is not a number would concatenate on the next bump; it reads as absent (0).
    revision: typeof stored.revision === "number" ? stored.revision : undefined,
    extensions: stored.extensions,
    // v8 locked widgets: only `true` hides, and the rows are read leniently.
    ...(seeThrough ? { dockSeeThrough: seeThrough } : {}),
    ...(stored.hidden === true ? { hidden: true } : {}),
    ...(stored.dockRows !== undefined ? { dockRows: clampDockRows(stored.dockRows) } : {}),
  };
}

export function makeDefaultDashboard(): Dashboard {
  return {
    id: crypto.randomUUID(),
    name: "Main",
    tabs: [{ id: crypto.randomUUID(), name: "Main", cards: [] }],
  };
}

/**
 * Seeding is check-then-act, and the write lands under a fresh
 * `crypto.randomUUID()`. Two overlapping callers therefore both read an empty
 * directory and both seed, leaving two dashboards named "Main" at different
 * paths. App.tsx bootstraps in an effect and React.StrictMode double-mounts in
 * dev, so that overlap is the normal case, not a rare race. Sharing one
 * in-flight load collapses them onto a single result.
 */
let inFlight: Promise<Dashboard[]> | null = null;

export async function loadDashboards(): Promise<Dashboard[]> {
  inFlight ??= readOrSeed();
  try {
    return await inFlight;
  } finally {
    // Cleared so a later load — after a dashboard is added or deleted — reads
    // the directory again instead of replaying this result.
    inFlight = null;
  }
}

/**
 * One dashboard's own file, for the viewer's sync -- never the directory.
 * loadDashboards would hand a change that arrives mid-read the in-flight
 * result from BEFORE it, and when the directory is empty it seeds a "Main",
 * which a viewer must never write. A missing (or quarantined) file is null:
 * the dashboard is gone, and nothing is created in its place.
 */
export async function loadDashboard(id: string): Promise<Dashboard | null> {
  const stored = await loadJson(pathFor(id), isStoredDashboard);
  return stored === ABSENT ? null : withDefaults(stored);
}

async function readOrSeed(): Promise<Dashboard[]> {
  const loaded = (await loadJsonDir(DIR, isStoredDashboard)).map(withDefaults);
  // Seeded when there is nothing the RAIL can show, not merely when the
  // directory is empty: an install whose only file is docks.json would
  // otherwise start with no dashboard at all.
  if (!loaded.some((d) => !d.hidden && !isDocks(d))) {
    const seeded = makeDefaultDashboard();
    await saveJson(pathFor(seeded.id), seeded);
    loaded.push(seeded);
  }
  return loaded.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Both writers announce themselves, and they do it HERE rather than in the
 * store: every path that persists a dashboard -- a param Apply, a rename, an
 * import, a duplicate -- already funnels through these two functions, so one
 * announcement each covers all of them and no future writer can forget.
 *
 * The viewer window never writes, so it never emits; nothing echoes.
 */
export async function saveDashboard(dashboard: Dashboard): Promise<void> {
  await saveJson(pathFor(dashboard.id), storedDashboard(dashboard));
  await notifyDashboardChanged(dashboard.id);
}

/** A dashboard as its file holds it, including query binding intent (never receipts or rows).
 * Malformed/future binding values survive reads and exports for non-destructive repair. */
export function storedDashboard(dashboard: Dashboard): Dashboard {
  validateSqlGraph(dashboard.tabs.flatMap(t => t.cards), undefined, true);
  return { ...dashboard, tabs: dashboard.tabs.map(t => ({ ...t, cards: t.cards.map(persistedCard) })) };
}

/**
 * A dashboard from a file's shape, read exactly as loading reads one, or
 * null when it is not one. The docks' server record carries the docks in
 * this shape (v8, R6), so the sync reads it with the file's own rules.
 */
export function readStoredDashboard(value: unknown): Dashboard | null {
  return isStoredDashboard(value) ? withDefaults(value) : null;
}

export async function deleteDashboard(id: string): Promise<void> {
  await removeJson(pathFor(id));
  await notifyDashboardChanged(id);
}
