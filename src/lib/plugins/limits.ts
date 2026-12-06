// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Ported from FINOS Workspace host/limits.ts (Apache-2.0); values unchanged.
import type { ExportMember } from "./protocol";

export const PING_INTERVAL_MS = 5000;
export const MISSED_PINGS = 3;
export const MAX_PENDING_COMMANDS = 32;
export const COMMAND_TIMEOUT_MS = 10_000;
export const GUEST_MESSAGE_RATE = { perSecond: 100, burst: 200 } as const;
export const VIOLATION_LIMIT = { count: 3, windowMs: 10_000 } as const;
export const NOTIFY_RATE = { perSecond: 0.5, burst: 5 } as const;
export const SERVER_CALL_RATE = { perSecond: 2, burst: 10 } as const;
export const MAX_QUERY_BODY_BYTES = 256 * 1024;
export const LOAD_TIMEOUTS_MS = { initialize: 15_000, render: 15_000 } as const;
export const MAX_NOTIFY_LENGTH = 500;
export const NOTIFY_LEVELS = ["info", "success", "warning", "error"] as const;
export const LINK_PROTOCOLS = ["https:", "mailto:"] as const;
export const MAX_CLIPBOARD_BYTES = 1024 * 1024;
export const MAX_EXPORT_OPTIONS = 16;
export const EXPORT_TIMEOUTS_MS: Record<ExportMember, number> = {
  exportOptions: 10_000,
  exportData: 60_000,
  copilotContext: 10_000,
  copilotRows: 60_000,
};
// BDOBB additions (not in upstream): caps on a card's persisted plugin trait writes.
export const MAX_STATE_BYTES = 64 * 1024;
export const MAX_CONFIG_BYTES = 32 * 1024;
// BDOBB addition: host reloads of a frame that stopped answering, before it is ended as not responding.
export const RECOVERY_LIMIT = { count: 2, windowMs: 5 * 60_000 } as const;

/** A value's size as it is saved (UTF-8 JSON); Infinity when JSON cannot carry it (a cycle, a BigInt). */
export function persistedBytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
  } catch {
    return Infinity;
  }
}

/** Whether a card's plugin `config`/`state` write is within its cap; a null or absent part always is. */
export function pluginWriteFits(patch: { config?: unknown; state?: unknown }): boolean {
  return (patch.config == null || persistedBytes(patch.config) <= MAX_CONFIG_BYTES) && (patch.state == null || persistedBytes(patch.state) <= MAX_STATE_BYTES);
}
