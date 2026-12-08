// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The app's side of the agent relay (server/agent-relay): how an outside
 * agent -- Claude Code, Codex, any MCP client -- reaches this app's tools.
 *
 * The app connects OUT to the relay, registers the tools it offers, and reads
 * a stream of events: a session an agent opened, and the tool calls of the
 * sessions the user allowed. It answers each call with a POST. Nothing here
 * runs a tool or decides who may call one; agentRelayStore does both.
 *
 * Everything the relay sends is checked for shape before it is used: the
 * relay is another machine, and the app is the authority on its own tools.
 */
import { isRecord } from "../isRecord";
import { LOCAL_TOOLS } from "./localTools";

export type RelaySessionState = "pending" | "allowed" | "denied";
export type RelaySession = { id: string; agent: string; client: string; state: RelaySessionState };
export type RelayCall = { id: string; session: string; tool: string; arguments: Record<string, unknown> };
export type RelayEvent =
  | { type: "ready"; sessions: RelaySession[] }
  | { type: "session"; session: RelaySession }
  | { type: "session_end"; id: string }
  | { type: "call"; call: RelayCall }
  | { type: "replaced" };

export type RelayTool = { name: string; description: string; inputSchema: Record<string, unknown> };

/**
 * Local tools an outside agent is not offered. ask_user parks a Rita turn on
 * a card in her pane; an outside agent asks its own user in its own window.
 * read_result pages Rita's held conversation data, including card rows, so
 * it must not cross the relay's layout/editing-only boundary.
 * The table tools also return source samples or calculated preview rows.
 */
const NOT_OFFERED = new Set(["ask_user", "read_result", "describe_table", "arrange_table"]);

/**
 * The tools registered with the relay: the reading tools an outside agent
 * needs first (`readTools`, from relayReadTools), then the local tools in
 * MCP's field names. A local tool that shares a reading tool's name wins.
 */
export function relayTools(readTools: RelayTool[] = []): RelayTool[] {
  const local = LOCAL_TOOLS.filter((t) => !NOT_OFFERED.has(t.name)).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.input_schema as Record<string, unknown>,
  }));
  const names = new Set(local.map((t) => t.name));
  return [...readTools.filter((t) => !names.has(t.name)), ...local];
}

/** The relay's base URL without a trailing slash; "" stays "". */
export function relayBase(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export class RelayHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function post(base: string, token: string, path: string, body: unknown, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<void> {
  const res = await fetchImpl(`${base}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new RelayHttpError(res.status, res.status === 401 ? "The relay refused the app token." : `The relay answered ${res.status} to ${path}.`);
}

export const relayHello = (base: string, token: string, tools: RelayTool[], fetchImpl: typeof fetch = fetch, signal?: AbortSignal) =>
  post(base, token, "/app/hello", { name: "BDOBB", tools }, fetchImpl, signal);

export const relayResult = (base: string, token: string, id: string, text: string, isError: boolean, fetchImpl: typeof fetch = fetch) =>
  post(base, token, "/app/result", { id, text, isError }, fetchImpl);

export const relayDecide = (base: string, token: string, id: string, allow: boolean, fetchImpl: typeof fetch = fetch) =>
  post(base, token, "/app/session", { id, allow }, fetchImpl);

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value !== "" && value.length <= max ? value : null);

function toSession(value: unknown): RelaySession | null {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const agent = text(value.agent, 40);
  if (id === null || agent === null) return null;
  const state = value.state === "allowed" || value.state === "denied" ? value.state : "pending";
  return { id, agent, client: text(value.client, 60) ?? "unknown client", state };
}

/** One SSE block as a RelayEvent, or null when it is not one this app knows. */
export function parseRelayEvent(event: string, data: string): RelayEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (event === "replaced") return { type: "replaced" };
  if (event === "ready") {
    const sessions = Array.isArray(value.sessions) ? value.sessions.map(toSession).filter((s) => s !== null) : [];
    return { type: "ready", sessions };
  }
  if (event === "session") {
    const session = toSession(value);
    return session ? { type: "session", session } : null;
  }
  if (event === "session_end") {
    const id = text(value.id, 64);
    return id === null ? null : { type: "session_end", id };
  }
  if (event === "call") {
    const id = text(value.id, 64);
    const session = text(value.session, 64);
    const tool = text(value.tool, 64);
    if (id === null || session === null || tool === null) return null;
    return { type: "call", call: { id, session, tool, arguments: isRecord(value.arguments) ? value.arguments : {} } };
  }
  return null;
}

/** A stream that grows past this without a blank line is not the relay's. */
const MAX_EVENT_CHARS = 2_000_000;

/**
 * Reads the relay's event stream until it ends, calling `onEvent` for each
 * event in order. Resolves when the relay closes the stream; rejects on an
 * HTTP error or a broken connection. Aborting `signal` ends it quietly.
 */
export async function readRelayEvents(
  base: string,
  token: string,
  onEvent: (event: RelayEvent) => void,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(`${base}/app/events`, { headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" }, signal });
  if (!res.ok) throw new RelayHttpError(res.status, res.status === 401 ? "The relay refused the app token." : `The relay answered ${res.status}.`);
  if (!res.body) throw new Error("The relay sent no event stream.");
  const reader = res.body.getReader();
  // An abort alone does not always close the connection; cancelling the
  // reader does, so the relay learns at once that this app has gone.
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel);
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) return;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let name = "";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) name = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (name === "" || data.length === 0) continue; // a keepalive comment
        const event = parseRelayEvent(name, data.join("\n"));
        if (event) onEvent(event);
      }
      if (buffer.length > MAX_EVENT_CHARS) throw new Error("The relay sent an event too large to read.");
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
