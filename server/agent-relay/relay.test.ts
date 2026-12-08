// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_AGENT_BODY_BYTES, MAX_PENDING_PER_AGENT, MAX_SESSIONS, MIN_TOKEN_CHARS, createRelay, parseAgents, validateConfig, type RelayConfig } from "./relay";

const APP = "app-token-0123456789abcdefgh";
const CC = "claude-code-token-0123456789";
const CODEX = "codex-token-0123456789abcdef";
const TOOLS = [
  { name: "list_dashboards", description: "List dashboards.", inputSchema: { type: "object", properties: {} } },
  { name: "add_note", description: "Add a note.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
];

let base = "";
let close: () => Promise<void> = async () => {};
const opened: AbortController[] = [];

async function start(overrides: Partial<RelayConfig> = {}) {
  const relay = createRelay({ appToken: APP, agents: [{ name: "claude-code", token: CC }, { name: "codex", token: CODEX }], keepaliveMs: 0, ...overrides });
  await new Promise<void>((resolve) => relay.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(relay.server.address() as AddressInfo).port}`;
  close = relay.close;
}

beforeEach(() => start());
afterEach(async () => {
  for (const c of opened.splice(0)) c.abort();
  await close();
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
const appPost = (path: string, body: unknown, token = APP) => fetch(`${base}${path}`, { method: "POST", headers: auth(token), body: JSON.stringify(body) });

/** The app's event stream, as a queue the test awaits events from. */
async function appStream(token = APP) {
  const controller = new AbortController();
  opened.push(controller);
  const res = await fetch(`${base}/app/events`, { headers: auth(token), signal: controller.signal });
  const queue: { event: string; data: Record<string, unknown> }[] = [];
  const waiting: { wake: (() => void) | null } = { wake: null };
  let ended = false;
  // Cancelling the reader is what closes the socket; Node's fetch does not
  // close it promptly on an abort alone.
  let cancel: () => void = () => {};
  if (res.ok && res.body) {
    const reader = res.body.getReader();
    cancel = () => void reader.cancel().catch(() => {});
    const decoder = new TextDecoder();
    let buffer = "";
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, at);
            buffer = buffer.slice(at + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event && data) queue.push({ event, data: JSON.parse(data) as Record<string, unknown> });
            waiting.wake?.();
          }
        }
      } catch {
        // aborted by the test
      }
      ended = true;
      waiting.wake?.();
    })();
  }
  const next = async (name: string) => {
    for (;;) {
      const i = queue.findIndex((e) => e.event === name);
      if (i !== -1) return queue.splice(i, 1)[0].data;
      if (ended) throw new Error(`stream ended before a ${name} event`);
      await new Promise<void>((resolve) => (waiting.wake = resolve));
    }
  };
  const stop = () => {
    cancel();
    controller.abort();
  };
  opened.push({ abort: stop } as AbortController);
  return { res, next, stop, ended: () => ended };
}

type RpcResult = { protocolVersion: string; instructions: string; tools: unknown[]; content: { type: string; text: string }[]; isError: boolean };
/** A JSON-RPC answer as these tests read it: whichever of result and error the relay sent. */
type RpcBody = { result: RpcResult; error: { code: number; message: string } };

let rpcId = 0;
async function mcp(method: string, params: unknown, opts: { token?: string; session?: string; notify?: boolean } = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { ...auth(opts.token ?? CC), ...(opts.session ? { "Mcp-Session-Id": opts.session } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", ...(opts.notify ? {} : { id: ++rpcId }), method, params }),
  });
  const text = await res.text();
  return { status: res.status, session: res.headers.get("mcp-session-id"), body: text === "" ? null : (JSON.parse(text) as RpcBody) };
}

async function openSession(token = CC, client = "claude-code-cli") {
  const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: client, version: "1" } }, { token });
  return init.session!;
}

describe("configuration", () => {
  it("accepts a sound configuration and names what is wrong with a bad one, never the token", () => {
    const ok: RelayConfig = { appToken: APP, agents: [{ name: "cc", token: CC }] };
    expect(validateConfig(ok)).toBeNull();
    expect(validateConfig({ ...ok, appToken: "short" })).toBe(`the app token must be at least ${MIN_TOKEN_CHARS} characters`);
    expect(validateConfig({ ...ok, agents: [] })).toBe("at least one agent token is required");
    expect(validateConfig({ ...ok, agents: [{ name: "cc", token: "short" }] })).toBe(`the token for cc must be at least ${MIN_TOKEN_CHARS} characters`);
    expect(validateConfig({ ...ok, agents: [{ name: "", token: CC }] })).toContain("must be 1-40 letters");
    expect(validateConfig({ ...ok, agents: [{ name: "cc", token: CC }, { name: "cc", token: CODEX }] })).toBe("agent name cc is used twice");
    expect(validateConfig({ ...ok, agents: [{ name: "a", token: CC }, { name: "b", token: CC }] })).toBe("the token for b repeats another token");
    expect(validateConfig({ ...ok, agents: [{ name: "a", token: APP }] })).toBe("the token for a repeats another token");
    expect(() => createRelay({ ...ok, appToken: "short" })).toThrow();
  });

  it("parses name=token pairs, and gives a pair with no name an empty one for validation to refuse", () => {
    expect(parseAgents(" cc = t1 , codex=t2,, ")).toEqual([{ name: "cc", token: "t1" }, { name: "codex", token: "t2" }]);
    expect(parseAgents("justatoken")).toEqual([{ name: "", token: "justatoken" }]);
    expect(parseAgents("")).toEqual([]);
  });
});

describe("authentication", () => {
  it("refuses the agent endpoint without a valid agent token, the app token included", async () => {
    const attempts: Record<string, string>[] = [{}, { Authorization: "Bearer nope" }, { Authorization: `Bearer ${APP}` }, { Authorization: CC }];
    for (const headers of attempts) {
      const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: "{}" });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
    }
  });

  it("refuses every app endpoint without the app token, an agent token included", async () => {
    for (const path of ["/app/hello", "/app/result", "/app/session"]) {
      expect((await appPost(path, {}, CC)).status).toBe(401);
      expect((await appPost(path, {}, "nope")).status).toBe(401);
    }
    expect((await appStream(CC)).res.status).toBe(401);
  });

  it("answers health without a token and says whether the app is connected", async () => {
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true, app: false });
    const stream = await appStream();
    await stream.next("ready");
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true, app: true });
  });

  it("answers a CORS preflight for any origin, since access is by token and never by cookie", async () => {
    const res = await fetch(`${base}/app/hello`, { method: "OPTIONS", headers: { Origin: "https://bdobb.example", "Access-Control-Request-Headers": "authorization" } });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-headers")).toContain("Authorization");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });
});

describe("the MCP side", () => {
  it("initializes a session, echoing a supported protocol version and falling back for an unknown one", async () => {
    const init = await mcp("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "codex" } });
    expect(init.status).toBe(200);
    expect(init.session).toMatch(/^[0-9a-f-]{36}$/);
    expect(init.body!.result).toMatchObject({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "bdobb-agent-relay" } });
    expect(init.body!.result.instructions).toContain("Undo bar");
    const other = await mcp("initialize", { protocolVersion: "1999-01-01" });
    expect(other.body!.result.protocolVersion).toBe("2025-06-18");
  });

  it("needs the session header after initialize, and answers 404 for one it does not know or that another agent owns", async () => {
    const session = await openSession();
    expect((await mcp("tools/list", {})).status).toBe(400);
    expect((await mcp("tools/list", {}, { session: "00000000-0000-0000-0000-000000000000" })).status).toBe(404);
    expect((await mcp("tools/list", {}, { session, token: CODEX })).status).toBe(404);
    expect((await mcp("tools/list", {}, { session })).status).toBe(200);
  });

  it("lists the tools the app registered, answers ping, and accepts notifications with 202", async () => {
    await appPost("/app/hello", { tools: TOOLS, name: "BDOBB" });
    const session = await openSession();
    expect((await mcp("tools/list", {}, { session })).body!.result.tools).toEqual(TOOLS);
    expect((await mcp("ping", {}, { session })).body!.result).toEqual({});
    const note = await mcp("notifications/initialized", {}, { session, notify: true });
    expect(note.status).toBe(202);
    expect(note.body).toBeNull();
  });

  it("answers JSON-RPC errors for an unknown method, an unknown tool and bad arguments", async () => {
    await appPost("/app/hello", { tools: TOOLS });
    const session = await openSession();
    expect((await mcp("resources/list", {}, { session })).body!.error.code).toBe(-32601);
    expect((await mcp("tools/call", { name: "delete_everything" }, { session })).body!.error.code).toBe(-32602);
    expect((await mcp("tools/call", { name: "add_note", arguments: [1] }, { session })).body!.error.code).toBe(-32602);
    expect((await mcp("tools/call", {}, { session })).body!.error.code).toBe(-32602);
  });

  it("refuses a body that is not JSON or not JSON-RPC, a GET, and an oversized body", async () => {
    const session = await openSession();
    const headers = { ...auth(CC), "Mcp-Session-Id": session };
    expect((await fetch(`${base}/mcp`, { method: "POST", headers, body: "not json" })).status).toBe(400);
    expect((await (await fetch(`${base}/mcp`, { method: "POST", headers, body: '{"hello":1}' })).json()).error.code).toBe(-32600);
    expect((await fetch(`${base}/mcp`, { headers })).status).toBe(405);
    expect((await fetch(`${base}/mcp`, { method: "POST", headers, body: JSON.stringify({ pad: "x".repeat(MAX_AGENT_BODY_BYTES) }) })).status).toBe(413);
  });

  it("answers a batch with one reply per request and none for notifications", async () => {
    const session = await openSession();
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { ...auth(CC), "Mcp-Session-Id": session },
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]),
    });
    expect(((await res.json()) as { id: number }[]).map((r) => r.id)).toEqual([1, 2]);
  });

  it("DELETE ends the session and tells the app", async () => {
    const stream = await appStream();
    await stream.next("ready");
    const session = await openSession();
    await stream.next("session");
    expect((await fetch(`${base}/mcp`, { method: "DELETE", headers: { ...auth(CC), "Mcp-Session-Id": session } })).status).toBe(204);
    expect(await stream.next("session_end")).toEqual({ id: session });
    expect((await mcp("tools/list", {}, { session })).status).toBe(404);
  });
});

describe("approval and tool calls", () => {
  async function connected() {
    await appPost("/app/hello", { tools: TOOLS, name: "BDOBB" });
    const stream = await appStream();
    await stream.next("ready");
    return stream;
  }

  it("tells the app about a new session, with the agent's configured name and the client's own", async () => {
    const stream = await connected();
    const session = await openSession(CC, "claude-code-cli");
    expect(await stream.next("session")).toEqual({ id: session, agent: "claude-code", client: "claude-code-cli", state: "pending" });
  });

  it("parks a call until the user allows the session, then forwards it and returns the app's answer", async () => {
    const stream = await connected();
    const session = await openSession();
    await stream.next("session");
    const pending = mcp("tools/call", { name: "add_note", arguments: { text: "hi" } }, { session });
    // Nothing reaches the app as a call before the session is allowed.
    await new Promise((r) => setTimeout(r, 40));
    expect((await appPost("/app/session", { id: session, allow: true })).status).toBe(200);
    const call = await stream.next("call");
    expect(call).toMatchObject({ session, agent: "claude-code", tool: "add_note", arguments: { text: "hi" } });
    expect((await appPost("/app/result", { id: call.id, text: '{"card_id":"c1"}' })).status).toBe(200);
    expect((await pending).body!.result).toEqual({ content: [{ type: "text", text: '{"card_id":"c1"}' }], isError: false });
  });

  it("passes the app's error through as a tool error", async () => {
    const stream = await connected();
    const session = await openSession();
    await appPost("/app/session", { id: session, allow: true });
    const pending = mcp("tools/call", { name: "add_note", arguments: {} }, { session });
    const call = await stream.next("call");
    await appPost("/app/result", { id: call.id, text: "text is required", isError: true });
    expect((await pending).body!.result).toEqual({ content: [{ type: "text", text: "text is required" }], isError: true });
  });

  it("answers a denied session with a tool error and never forwards the call", async () => {
    const stream = await connected();
    const session = await openSession();
    await stream.next("session");
    const pending = mcp("tools/call", { name: "list_dashboards" }, { session });
    await appPost("/app/session", { id: session, allow: false });
    const result = (await pending).body!.result;
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Access was denied in BDOBB");
    // A later call is refused at once.
    expect((await mcp("tools/call", { name: "list_dashboards" }, { session })).body!.result.isError).toBe(true);
  });

  it("revoking an allowed session fails its call in flight and refuses the next", async () => {
    const stream = await connected();
    const session = await openSession();
    await appPost("/app/session", { id: session, allow: true });
    const pending = mcp("tools/call", { name: "list_dashboards" }, { session });
    await stream.next("call");
    await appPost("/app/session", { id: session, allow: false });
    expect((await pending).body!.result.content[0].text).toBe("Access was revoked in BDOBB.");
    expect((await mcp("tools/call", { name: "list_dashboards" }, { session })).body!.result.isError).toBe(true);
  });

  it("says the app is not connected when it is not, without waiting", async () => {
    await appPost("/app/hello", { tools: TOOLS });
    const session = await openSession();
    const result = (await mcp("tools/call", { name: "list_dashboards" }, { session })).body!.result;
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("is not connected to the relay");
  });

  it("times out waiting for approval, and for the app's answer, with a message for each", async () => {
    await close();
    await start({ approvalTimeoutMs: 40, callTimeoutMs: 40 });
    const stream = await connected();
    const session = await openSession();
    expect((await mcp("tools/call", { name: "list_dashboards" }, { session })).body!.result.content[0].text).toContain("Waiting for the user to allow this agent");
    await appPost("/app/session", { id: session, allow: true });
    const slow = await mcp("tools/call", { name: "list_dashboards" }, { session });
    expect(slow.body!.result.content[0].text).toBe("BDOBB did not answer within 0 seconds.");
    // The late answer finds nothing waiting.
    const call = await stream.next("call");
    expect((await appPost("/app/result", { id: call.id, text: "late" })).status).toBe(404);
  });

  it("fails a call in flight when the app disconnects", async () => {
    const stream = await connected();
    const session = await openSession();
    await appPost("/app/session", { id: session, allow: true });
    const pending = mcp("tools/call", { name: "list_dashboards" }, { session });
    await stream.next("call");
    stream.stop();
    expect((await pending).body!.result.content[0].text).toBe("BDOBB disconnected before answering.");
  });

  it("gives a reconnecting app its sessions with their states, so an allowed agent keeps working", async () => {
    const first = await connected();
    const session = await openSession();
    await appPost("/app/session", { id: session, allow: true });
    first.stop();
    await new Promise((r) => setTimeout(r, 30));
    const second = await appStream();
    expect(await second.next("ready")).toEqual({ sessions: [{ id: session, agent: "claude-code", client: "claude-code-cli", state: "allowed" }] });
    const pending = mcp("tools/call", { name: "list_dashboards" }, { session });
    const call = await second.next("call");
    await appPost("/app/result", { id: call.id, text: "[]" });
    expect((await pending).body!.result.isError).toBe(false);
  });

  it("lets a newer app stream replace the older one, which is told and closed", async () => {
    const first = await connected();
    const second = await appStream();
    await second.next("ready");
    await first.next("replaced");
    await new Promise((r) => setTimeout(r, 30));
    expect(first.ended()).toBe(true);
    expect(second.ended()).toBe(false);
  });

  it("refuses a malformed hello, an unknown session decision and a decision that is not a boolean", async () => {
    expect((await appPost("/app/hello", { tools: "x" })).status).toBe(400);
    expect((await appPost("/app/hello", { tools: [{ name: "bad name!" }] })).status).toBe(400);
    expect((await appPost("/app/session", { id: "nope", allow: true })).status).toBe(404);
    const session = await openSession();
    expect((await appPost("/app/session", { id: session, allow: "yes" })).status).toBe(400);
    expect((await appPost("/app/nothing", {})).status).toBe(404);
  });

  it("keeps one agent's unanswered sessions to a few, dropping its oldest, and leaves another agent's alone", async () => {
    const stream = await connected();
    const other = await openSession(CODEX, "codex-cli");
    const mine: string[] = [];
    for (let i = 0; i < MAX_PENDING_PER_AGENT + 2; i++) mine.push(await openSession());
    // The two oldest of this agent's were dropped; the app was told.
    expect(await stream.next("session_end")).toEqual({ id: mine[0] });
    expect(await stream.next("session_end")).toEqual({ id: mine[1] });
    expect((await mcp("tools/list", {}, { session: mine[0] })).status).toBe(404);
    for (const id of mine.slice(2)) expect((await mcp("tools/list", {}, { session: id })).status).toBe(200);
    expect((await mcp("tools/list", {}, { session: other, token: CODEX })).status).toBe(200);
  });

  it("does not count an allowed session against the waiting limit", async () => {
    await connected();
    const first = await openSession();
    await appPost("/app/session", { id: first, allow: true });
    for (let i = 0; i < MAX_PENDING_PER_AGENT + 1; i++) await openSession();
    expect((await mcp("tools/list", {}, { session: first })).status).toBe(200);
  });

  it("keeps the session count bounded overall, never dropping an allowed session while another remains", async () => {
    await close();
    const agents = Array.from({ length: MAX_SESSIONS }, (_, i) => ({ name: `agent-${i}`, token: `token-${String(i).padStart(3, "0")}-0123456789abcdefgh` }));
    await start({ agents });
    await connected();
    const first = await openSession(agents[0].token);
    await appPost("/app/session", { id: first, allow: true });
    const second = await openSession(agents[1].token);
    for (const a of agents.slice(2)) await openSession(a.token);
    // The cap is reached: one more session evicts the oldest that was never allowed.
    await openSession(agents[2].token);
    expect((await mcp("tools/list", {}, { session: second, token: agents[1].token })).status).toBe(404);
    expect((await mcp("tools/list", {}, { session: first, token: agents[0].token })).status).toBe(200);
  });
});
