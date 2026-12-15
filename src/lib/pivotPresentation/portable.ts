// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { extensionError, type ExtensionResult } from "../appsExtensionsV3";
import type { App, ImportResult } from "../appsJson";
import { isRecord } from "../isRecord";
import type { Dashboard } from "../types";
import type { Presentation } from "./card";
import { parseStyle } from "./policy";

type Slot = { tab: string; index: number; settings: Presentation };
export type PresentationOverlay = { schemaVersion: 1; cards: Slot[] };
type Prepared = { plain: unknown; restore: (result: ImportResult) => ImportResult };
const path = "$.extensions.bdobbPresentation";

function settings(value: unknown): Presentation {
  if (!isRecord(value) || !Object.keys(value).length) extensionError(path, "Missing presentation settings.");
  const result: Presentation = {};
  for (const [key, raw] of Object.entries(value)) {
    const style = parseStyle(raw);
    if (!style || (key !== "pivot" && key !== "statement")) extensionError(path, "Invalid presentation style.");
    result[key] = style;
  }
  return result;
}

export function exportPresentation(d: Dashboard, base: (d: Dashboard) => ExtensionResult<App>): ExtensionResult<App> {
  const cards: Slot[] = [];
  const tabs = d.tabs.map(tab => ({
    ...tab,
    cards: tab.cards.map(({ pivotPresentation, ...card }, index) => {
      if (pivotPresentation !== undefined) cards.push({ tab: tab.id, index, settings: settings(pivotPresentation) });
      return card;
    }),
  }));
  const result = base({ ...d, tabs });
  if (!result.ok || !cards.length) return result;
  const extensions = { ...result.value.extensions!, bdobbPresentation: { schemaVersion: 1 as const, cards } };
  return { ok: true, value: { ...result.value, extensions } };
}

function slots(value: unknown): Slot[] {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.cards) ||
      !value.cards.length || Object.keys(value).length !== 2) extensionError(path, "Invalid presentation overlay.");
  const seen = new Set<string>();
  return value.cards.map((item: unknown) => {
    if (!isRecord(item) || Object.keys(item).length !== 3 || typeof item.tab !== "string" ||
        typeof item.index !== "number" || !Number.isSafeInteger(item.index) || item.index < 0)
      extensionError(path, "Invalid presentation slot.");
    const key = JSON.stringify([item.tab, item.index]);
    if (seen.has(key)) extensionError(path, "Duplicate presentation slot.");
    seen.add(key);
    return { tab: item.tab, index: item.index, settings: settings(item.settings) };
  });
}

export function preparePresentation(input: unknown, prepare: (v: unknown) => Prepared): Prepared {
  if (!Array.isArray(input)) return prepare(input);
  const pending = new Map<number, Slot[]>();
  const prepared = prepare(input.map((raw, app) => {
    if (!isRecord(raw) || !isRecord(raw.extensions) || !Object.hasOwn(raw.extensions, "bdobbPresentation")) return raw;
    const { bdobbPresentation, ...extensions } = raw.extensions;
    pending.set(app, slots(bdobbPresentation));
    return { ...raw, extensions };
  }));
  return { plain: prepared.plain, restore(result) {
    const restored = prepared.restore(result);
    // v8 moves docks out of dashboards. The original array still holds the same
    // validated card objects, in the base profile's tab order.
    for (const [app, cards] of pending) {
      const raw = Array.isArray(prepared.plain) ? prepared.plain[app] : undefined;
      const base = raw?.extensions?.bdobb;
      if (!Array.isArray(base?.tabOrder)) extensionError(path, "Missing compatible presentation base.");
      for (const { tab, index, settings } of cards) {
        const card = result.dashboards[app]?.tabs[base.tabOrder.indexOf(tab)]?.cards[index];
        if (!card) extensionError(path, "Missing presentation card.");
        card.pivotPresentation = settings;
      }
    }
    return restored;
  } };
}
