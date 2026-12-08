// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { LOCAL_TOOLS } from "./localTools";
import { RelayHttpError, parseRelayEvent, readRelayEvents, relayBase, relayDecide, relayHello, relayResult, relayTools, type RelayEvent } from "./relayClient";

function streamOf(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const c of chunks) controller.enqueue(encoder.encode(c));
        controller.close();
      },
    }),
    { status: 200 },
  );
}

describe("relayTools", () => {
  it("does not offer held Rita results to outside agents", () => {
    expect(LOCAL_TOOLS.some((tool) => tool.name === "read_result")).toBe(true);
    expect(relayTools().map((tool) => tool.name)).not.toContain("read_result");
  });

  it.each(["describe_table", "arrange_table"])("does not expose card rows through %s", (name) => {
    expect(LOCAL_TOOLS.some((tool) => tool.name === name)).toBe(true);
    expect(relayTools().map((tool) => tool.name)).not.toContain(name);
  });

  it("offers the local editing tools in MCP's field names", () => {
    const tools = relayTools();
    const names = tools.map((t) => t.name);
    expect(names).not.toContain("ask_user");
    expect(names).toEqual(LOCAL_TOOLS.map((t) => t.name).filter((n) => !["ask_user", "read_result", "describe_table", "arrange_table"].includes(n)));
    const first = LOCAL_TOOLS.find((t) => t.name === names[0])!;
    expect(tools[0]).toEqual({ name: first.name, description: first.description, inputSchema: first.input_schema });
    expect(Object.keys(tools[0])).toEqual(["name", "description", "inputSchema"]);
  });

  it("puts the reading tools first, and lets a local tool of the same name win", () => {
    const read = { name: "list_dashboards", description: "r", inputSchema: {} };
    const clash = { name: "add_note", description: "not this one", inputSchema: {} };
    const tools = relayTools([read, clash]);
    expect(tools[0]).toEqual(read);
    expect(tools.filter((t) => t.name === "add_note")).toHaveLength(1);
    expect(tools.find((t) => t.name === "add_note")!.description).not.toBe("not this one");
  });
});

describe("relayBase", () => {
  it("trims and drops trailing slashes", () => {
    expect(relayBase(" https://relay.example// ")).toBe("https://relay.example");
    expect(relayBase("")).toBe("");
  });
});

describe("the POSTs", () => {
  it("send the token as a bearer header and the body as JSON", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
    await relayHello("https://r", "tok", [{ name: "t", description: "d", inputSchema: {} }], fetchImpl as typeof fetch);
    await relayResult("https://r", "tok", "c1", "text", true, fetchImpl as typeof fetch);
    await relayDecide("https://r", "tok", "s1", false, fetchImpl as typeof fetch);
    expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual(["https://r/app/hello", "https://r/app/result", "https://r/app/session"]);
    for (const [, init] of fetchImpl.mock.calls) {
      expect(init!.method).toBe("POST");
      expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    }
    expect(JSON.parse(fetchImpl.mock.calls[0][1]!.body as string)).toEqual({ name: "BDOBB", tools: [{ name: "t", description: "d", inputSchema: {} }] });
    expect(JSON.parse(fetchImpl.mock.calls[1][1]!.body as string)).toEqual({ id: "c1", text: "text", isError: true });
    expect(JSON.parse(fetchImpl.mock.calls[2][1]!.body as string)).toEqual({ id: "s1", allow: false });
  });

  it("turn a refusal into a RelayHttpError that never repeats the token", async () => {
    const refuse = (status: number) => (async () => new Response("no", { status })) as unknown as typeof fetch;
    const unauthorized = await relayHello("https://r", "secret-token", [], refuse(401)).catch((e: unknown) => e);
    expect(unauthorized).toBeInstanceOf(RelayHttpError);
    expect((unauthorized as RelayHttpError).status).toBe(401);
    expect((unauthorized as Error).message).toBe("The relay refused the app token.");
    const other = await relayResult("https://r", "secret-token", "c", "t", false, refuse(404)).catch((e: unknown) => e);
    expect((other as Error).message).toBe("The relay answered 404 to /app/result.");
    expect((other as Error).message).not.toContain("secret-token");
  });
});

describe("parseRelayEvent", () => {
  it("reads each event the relay sends", () => {
    expect(parseRelayEvent("ready", '{"sessions":[{"id":"s1","agent":"cc","client":"cli","state":"allowed"},{"bad":1}]}')).toEqual({
      type: "ready",
      sessions: [{ id: "s1", agent: "cc", client: "cli", state: "allowed" }],
    });
    expect(parseRelayEvent("session", '{"id":"s1","agent":"cc","client":"cli","state":"pending"}')).toEqual({ type: "session", session: { id: "s1", agent: "cc", client: "cli", state: "pending" } });
    expect(parseRelayEvent("session_end", '{"id":"s1"}')).toEqual({ type: "session_end", id: "s1" });
    expect(parseRelayEvent("call", '{"id":"c1","session":"s1","tool":"add_note","arguments":{"text":"hi"}}')).toEqual({
      type: "call",
      call: { id: "c1", session: "s1", tool: "add_note", arguments: { text: "hi" } },
    });
    expect(parseRelayEvent("replaced", "{}")).toEqual({ type: "replaced" });
  });

  it("drops what is malformed rather than guessing, and reads odd values conservatively", () => {
    expect(parseRelayEvent("call", "not json")).toBeNull();
    expect(parseRelayEvent("call", '{"id":"c1","session":"s1"}')).toBeNull();
    expect(parseRelayEvent("call", `{"id":"${"x".repeat(65)}","session":"s1","tool":"t"}`)).toBeNull();
    expect(parseRelayEvent("session", '{"id":"s1"}')).toBeNull();
    expect(parseRelayEvent("mystery", "{}")).toBeNull();
    expect(parseRelayEvent("ready", "[]")).toBeNull();
    // Arguments that are not an object become none; an unknown state is pending; a missing client is named as unknown.
    expect(parseRelayEvent("call", '{"id":"c","session":"s","tool":"t","arguments":[1]}')).toMatchObject({ call: { arguments: {} } });
    expect(parseRelayEvent("session", '{"id":"s","agent":"a","state":"root"}')).toEqual({ type: "session", session: { id: "s", agent: "a", client: "unknown client", state: "pending" } });
  });
});

describe("readRelayEvents", () => {
  const collect = async (chunks: string[]) => {
    const events: RelayEvent[] = [];
    await readRelayEvents("https://r", "tok", (e) => events.push(e), new AbortController().signal, (async () => streamOf(chunks)) as unknown as typeof fetch);
    return events;
  };

  it("reads events in order, across chunk boundaries, skipping keepalives and unknown events", async () => {
    const events = await collect([
      'event: ready\ndata: {"sessions":[]}\n\n: keepalive\n\nevent: sess',
      'ion\ndata: {"id":"s1","agent":"cc","client":"cli","state":"pending"}\n\nevent: mystery\ndata: {}\n\n',
      'event: call\r\ndata: {"id":"c1","session":"s1","tool":"t","arguments":{}}\r\n\r\n',
    ]);
    expect(events.map((e) => e.type)).toEqual(["ready", "session", "call"]);
  });

  it("asks with the bearer token and rejects on an HTTP error", async () => {
    const fetchImpl = vi.fn(async () => new Response("no", { status: 401 }));
    await expect(readRelayEvents("https://r", "tok", () => {}, new AbortController().signal, fetchImpl as unknown as typeof fetch)).rejects.toMatchObject({ status: 401 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://r/app/events");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("stops quietly when aborted, cancelling the stream so the relay sees the app go", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(encoder.encode('event: ready\ndata: {"sessions":[]}\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const events: RelayEvent[] = [];
    const done = readRelayEvents("https://r", "tok", (e) => { events.push(e); controller.abort(); }, controller.signal, (async () => new Response(body)) as unknown as typeof fetch);
    await expect(done).resolves.toBeUndefined();
    expect(events).toHaveLength(1);
    expect(cancelled).toBe(true);
  });
});
