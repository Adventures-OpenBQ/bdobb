// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { isRecord } from "../isRecord";
import type { AgentCall, AgentStatus } from "./types";

/**
 * The latest turn as one JSON document, for handing to a coding agent or
 * pasting into a bug report: the status steps Rita reported, the calls the
 * app made for her, and the turn's messages from the user's question on
 * (the function calls with their arguments, and each tool result).
 *
 * Nothing here is sent anywhere; it is what the Rita pane already holds. A
 * tool result can be large, so each string is cut to MAX_TRACE_STRING_CHARS
 * with a marker saying how long it was.
 */
export const MAX_TRACE_STRING_CHARS = 20_000;

function cut(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    return value.length <= MAX_TRACE_STRING_CHARS ? value : `${value.slice(0, MAX_TRACE_STRING_CHARS)}… [cut: ${value.length} characters in all]`;
  }
  // Deeper than any message this app builds; a guard against a cyclic or absurd payload.
  if (depth > 24) return "[nested too deeply]";
  if (Array.isArray(value)) return value.map((v) => cut(v, depth + 1));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cut(v, depth + 1)]));
  return value;
}

/** The messages of the latest turn: from the last human message to the end. */
export function latestTurn<T extends { role: string }>(messages: T[]): T[] {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "human") return messages.slice(i);
  return [];
}

export function turnTrace(
  messages: { role: string }[],
  trail: AgentStatus[],
  calls: AgentCall[],
  exportedAt: string,
): { exportedAt: string; steps: unknown; calls: unknown; messages: unknown } {
  return { exportedAt, steps: cut(trail), calls: cut(calls), messages: cut(latestTurn(messages)) };
}

export function turnTraceJson(messages: { role: string }[], trail: AgentStatus[], calls: AgentCall[], exportedAt: string): string {
  return JSON.stringify(turnTrace(messages, trail, calls, exportedAt), null, 2);
}
