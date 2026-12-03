// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Ported from FINOS Workspace host/protocol.ts (Apache-2.0). Upstream validates
// guest messages with zod; here each variant is checked by hand with the same bounds.

export const SHELL_READY = "ws-shell-ready";
export const SHELL_PORT = "ws-shell-port";
export const RUNTIME_VERSION = 1;
export const AFM_VERSION = "0.11";

export const MAX_GUEST_MESSAGE_BYTES = 1024 * 1024;
export const MAX_EXPORT_BYTES = 25 * 1024 * 1024;

export const EXPORT_MEMBERS = ["exportOptions", "exportData", "copilotContext", "copilotRows"] as const;
export type ExportMember = (typeof EXPORT_MEMBERS)[number];

export const COMMAND_ERRORS = [
  "not_granted",
  "invalid_args",
  "out_of_scope",
  "rate_limited",
  "too_large",
  "unknown_command",
  "timeout",
  "unavailable",
] as const;
export type CommandErrorName = (typeof COMMAND_ERRORS)[number];

export class CommandError extends Error {
  constructor(
    public readonly code: CommandErrorName,
    message: string,
  ) {
    super(message);
    this.name = code;
  }
}

const ERROR_PHASES = ["load", "initialize", "render", "runtime", "export"] as const;
const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export type GuestMessage =
  | { t: "hello"; runtime: number; afm: string; canary: { name: string; ok: boolean; detail?: string }[] }
  | { t: "loaded"; exports: string[] }
  | { t: "error"; phase: (typeof ERROR_PHASES)[number]; message: string }
  | { t: "write"; traits: Record<string, unknown> }
  | { t: "invoke"; id: number; name: string; msg?: unknown; buffers?: ArrayBuffer[] }
  | {
      t: "export-result";
      id: number;
      ok: boolean;
      value?: unknown;
      error?: { name: string; message: string };
    }
  | { t: "pong"; seq: number }
  | { t: "csp"; directive: string; origin: string }
  | { t: "log"; level: (typeof LOG_LEVELS)[number]; text: string }
  | { t: "disposed" };

type Check = { ok: true; msg: GuestMessage } | { ok: false; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const num = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);
const uint = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const arr = (v: unknown, max: number): v is unknown[] => Array.isArray(v) && v.length <= max;

function checkCanary(c: unknown): { name: string; ok: boolean; detail?: string } | null {
  if (!isObj(c) || !str(c.name, 64) || typeof c.ok !== "boolean") return null;
  if (c.detail !== undefined && !str(c.detail, 300)) return null;
  return c.detail === undefined ? { name: c.name, ok: c.ok } : { name: c.name, ok: c.ok, detail: c.detail };
}

function checkMessage(raw: Record<string, unknown>): GuestMessage | string {
  switch (raw.t) {
    case "hello": {
      if (!num(raw.runtime)) return "hello.runtime must be a number";
      if (!str(raw.afm, 16)) return "hello.afm must be a string of at most 16 characters";
      if (!arr(raw.canary, 32)) return "hello.canary must be an array of at most 32 items";
      const canary = raw.canary.map(checkCanary);
      if (canary.some((c) => c === null)) return "hello.canary has a malformed item";
      return { t: "hello", runtime: raw.runtime, afm: raw.afm, canary: canary as NonNullable<(typeof canary)[number]>[] };
    }
    case "loaded":
      if (!arr(raw.exports, 16) || !raw.exports.every((e) => str(e, 64)))
        return "loaded.exports must be at most 16 strings of at most 64 characters";
      return { t: "loaded", exports: raw.exports as string[] };
    case "error":
      if (!(ERROR_PHASES as readonly unknown[]).includes(raw.phase)) return "error.phase is not a known phase";
      if (!str(raw.message, 2000)) return "error.message must be a string of at most 2000 characters";
      return { t: "error", phase: raw.phase as (typeof ERROR_PHASES)[number], message: raw.message };
    case "write": {
      if (!isObj(raw.traits)) return "write.traits must be an object";
      const traits: Record<string, unknown> = {};
      for (const k of Object.keys(raw.traits)) {
        if (k.length > 80) return "write.traits has a key over 80 characters";
        Object.defineProperty(traits, k, { value: raw.traits[k], enumerable: true, writable: true, configurable: true });
      }
      return { t: "write", traits };
    }
    case "invoke": {
      if (!uint(raw.id)) return "invoke.id must be a non-negative integer";
      if (!str(raw.name, 64)) return "invoke.name must be a string of at most 64 characters";
      const out: GuestMessage = { t: "invoke", id: raw.id, name: raw.name, msg: raw.msg };
      if (raw.buffers !== undefined) {
        if (!arr(raw.buffers, 8) || !raw.buffers.every((b) => b instanceof ArrayBuffer))
          return "invoke.buffers must be at most 8 ArrayBuffers";
        out.buffers = raw.buffers as ArrayBuffer[];
      }
      return out;
    }
    case "export-result": {
      if (!uint(raw.id)) return "export-result.id must be a non-negative integer";
      if (typeof raw.ok !== "boolean") return "export-result.ok must be a boolean";
      const out: GuestMessage = { t: "export-result", id: raw.id, ok: raw.ok, value: raw.value };
      if (raw.error !== undefined) {
        const e = raw.error;
        if (!isObj(e) || !str(e.name, 64) || !str(e.message, 2000)) return "export-result.error is malformed";
        out.error = { name: e.name, message: e.message };
      }
      return out;
    }
    case "pong":
      if (typeof raw.seq !== "number" || !Number.isInteger(raw.seq)) return "pong.seq must be an integer";
      return { t: "pong", seq: raw.seq };
    case "csp":
      if (!str(raw.directive, 32)) return "csp.directive must be a string of at most 32 characters";
      if (!str(raw.origin, 255)) return "csp.origin must be a string of at most 255 characters";
      return { t: "csp", directive: raw.directive, origin: raw.origin };
    case "log":
      if (!(LOG_LEVELS as readonly unknown[]).includes(raw.level)) return "log.level is not a known level";
      if (!str(raw.text, 2000)) return "log.text must be a string of at most 2000 characters";
      return { t: "log", level: raw.level as (typeof LOG_LEVELS)[number], text: raw.text };
    case "disposed":
      return { t: "disposed" };
    default:
      return "unknown message type";
  }
}

export function checkGuestMessage(raw: unknown): Check {
  if (!isObj(raw)) return { ok: false, reason: "message must be an object" };
  const r = checkMessage(raw);
  return typeof r === "string" ? { ok: false, reason: r } : { ok: true, msg: r };
}

export function approximateSize(value: unknown, limit = MAX_GUEST_MESSAGE_BYTES): number {
  let size = 0;
  const seen = new Set<unknown>();
  const visit = (item: unknown): void => {
    if (size > limit) return;
    if (item instanceof ArrayBuffer) {
      size += item.byteLength;
      return;
    }
    if (ArrayBuffer.isView(item)) {
      size += item.byteLength;
      return;
    }
    if (typeof Blob !== "undefined" && item instanceof Blob) {
      size += item.size;
      return;
    }
    if (typeof item === "string") {
      size += item.length * 2;
      return;
    }
    if (typeof item !== "object" || item === null) {
      size += 8;
      return;
    }
    if (seen.has(item)) return;
    seen.add(item);
    for (const [key, child] of Object.entries(item)) {
      size += key.length * 2;
      visit(child);
    }
  };
  visit(value);
  return size;
}
