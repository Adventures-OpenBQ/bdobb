// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Turns a plugin widget's settings schema into the { version, fields } description parseSettingsDescription reads.
import { MAX_CONFIG_BYTES, persistedBytes } from "./limits";
import type { SettingsSchema } from "./manifest";

const isStr = (v: unknown) => typeof v === "string";
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const isBool = (v: unknown) => typeof v === "boolean";

export function pluginSettingsToForm(schema: SettingsSchema, defaults: Record<string, unknown>, config: Record<string, unknown>): unknown {
  // An oversized config cannot have been saved; never draw one.
  const saved = persistedBytes(config) <= MAX_CONFIG_BYTES ? config : {};
  const fields = Object.entries(schema.properties).map(([id, p]) => {
    const chain = [saved[id], defaults[id], p.default];
    // The first value in config → defaults → schema default that the field can hold.
    const pick = (ok: (v: unknown) => boolean) => chain.find(ok);
    const base = { id, label: p.title ?? id, ...(p.description !== undefined && { help: p.description }) };
    if (p.enum?.length) {
      const options = p.enum.map((v) => ({ value: v, label: String(v) }));
      return { ...base, type: "select", options, value: pick((v) => p.enum!.includes(v as never)) ?? p.enum[0] };
    }
    if (p.type === "number" || p.type === "integer") return { ...base, type: "number", min: p.minimum, max: p.maximum, value: pick(isNum) ?? p.minimum ?? 0 };
    if (p.type === "boolean") return { ...base, type: "boolean", value: pick(isBool) ?? false };
    // A string, or a property with neither type nor enum.
    return { ...base, type: "text", value: pick(isStr) ?? "" };
  });
  return { version: 1, fields };
}
