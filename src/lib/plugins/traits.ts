// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Applies a plugin widget's model.traits bindings to the card's base traits.
import type { PluginWidgetDef } from "./manifest";

export type BaseTraits = {
  data: unknown;
  params: Record<string, unknown>;
  theme: unknown;
  config: Record<string, unknown>;
  state: unknown;
  capabilities: unknown;
};

const BASE_NAMES = ["data", "params", "theme", "config", "state", "capabilities"] as const;
// Only these may be written by the module; everything else is read-only whatever the manifest says.
const WRITABLE = /^(params|param:.+|state|config|config:.+)$/;

/** Reads one binding target ("data", "param:x", "config:k", ...) out of the base traits. */
export function readBinding(bind: string, base: BaseTraits): unknown {
  if (bind.startsWith("param:")) return base.params[bind.slice(6)];
  if (bind.startsWith("config:")) return base.config[bind.slice(7)];
  return (BASE_NAMES as readonly string[]).includes(bind) ? base[bind as keyof BaseTraits] : undefined;
}

export function buildTraitState(
  widget: PluginWidgetDef,
  base: BaseTraits,
): { state: Record<string, unknown>; writable: string[] } {
  const traits = widget.model?.traits;
  if (!traits) return { state: { ...base }, writable: [] };
  const state: Record<string, unknown> = {};
  const writable: string[] = [];
  const canWriteParams = widget.permissions.includes("core:params:write");
  const canWriteState = widget.permissions.includes("core:state:write");
  for (const [name, { bind, access }] of Object.entries(traits)) {
    state[name] = readBinding(bind, base);
    // As upstream's bindingsOf: params need core:params:write, state needs core:state:write.
    const permitted = /^params?(:|$)/.test(bind) ? canWriteParams : bind === "state" ? canWriteState : true;
    if (access === "readwrite" && WRITABLE.test(bind) && permitted) writable.push(name);
  }
  return { state, writable };
}
