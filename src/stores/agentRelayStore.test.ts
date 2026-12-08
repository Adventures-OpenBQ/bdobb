// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { RETRY_DELAYS_MS, agentRelayIdle, resetAgentRelayStore, setAgentRelayDeps, useAgentRelayStore } from "./agentRelayStore";

/** A relay the test drives: it records the app's POSTs and feeds its event stream. */
function fakeRelay() {
  const posts: { path: string; body: Record<string, unknown>; token: string | null }[] = [];
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const encoder = new TextEncoder();
  const status: Record<string, number> = {};
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace("https://relay.example", "");
    const token = ((init?.headers ?? {}) as Record<string, string>).Authorization ?? null;
    if (status[path]) return new Response("no", { status: status[path] });
    if (path === "/app/events") {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller);
          },
        }),
      );
    }
    posts.push({ path, body: JSON.parse(String(init?.body)) as Record<string, unknown>, token });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const emit = (event: string, data: unknown) => streams.at(-1)!.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  return { posts, streams, fetchImpl, emit, status, end: () => streams.at(-1)!.close() };
}

const session = (id: string, state = "pending") => ({ id, agent: "claude-code", client: "cli", state });
const store = () => useAgentRelayStore.getState();

let relay: ReturnType<typeof fakeRelay>;
let runTool: ReturnType<typeof vi.fn>;
let sleeps: number[];

beforeEach(() => {
  relay = fakeRelay();
  runTool = vi.fn(async () => ({ ok: true }));
  sleeps = [];
  setAgentRelayDeps({
    fetchImpl: relay.fetchImpl,
    runTool: runTool as unknown as (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
    // The retry wait ends only when the store is stopped, so a test sees one attempt at a time.
    sleep: (ms, signal) => new Promise<void>((resolve) => { sleeps.push(ms); signal.addEventListener("abort", () => resolve()); }),
  });
});
afterEach(() => {
  resetAgentRelayStore();
  setAgentRelayDeps(null);
});

async function online() {
  store().start("https://relay.example/", "app-token");
  await waitFor(() => expect(relay.streams).toHaveLength(1));
  relay.emit("ready", { sessions: [] });
  await waitFor(() => expect(store().status).toBe("online"));
}

describe("connecting", () => {
  it("registers the tools, then goes online when the relay says ready", async () => {
    store().start("https://relay.example/", "app-token");
    expect(store()).toMatchObject({ status: "connecting", url: "https://relay.example" });
    await waitFor(() => expect(relay.streams).toHaveLength(1));
    expect(relay.posts[0].path).toBe("/app/hello");
    expect(relay.posts[0].token).toBe("Bearer app-token");
    expect((relay.posts[0].body.tools as { name: string }[]).some((t) => t.name === "list_dashboards")).toBe(true);
    relay.emit("ready", { sessions: [] });
    await waitFor(() => expect(store().status).toBe("online"));
  });

  it("stays off with no address, and asks for the token when there is none", () => {
    store().start("", "app-token");
    expect(store().status).toBe("off");
    store().start("https://relay.example", "");
    expect(store()).toMatchObject({ status: "error", message: "Enter the relay's app token." });
    expect(relay.posts).toEqual([]);
  });

  it("does not reconnect when asked to start with what it is already running", async () => {
    await online();
    store().start("https://relay.example", "app-token");
    expect(relay.streams).toHaveLength(1);
    expect(store().status).toBe("online");
  });

  it("reports a refused token and does not try again", async () => {
    relay.status["/app/hello"] = 401;
    store().start("https://relay.example", "wrong");
    await waitFor(() => expect(store().status).toBe("error"));
    expect(store().message).toBe("The relay refused the app token.");
    await new Promise((r) => setTimeout(r, 20));
    expect(sleeps).toEqual([]);
  });

  it("retries an unreachable relay, waiting longer each time up to the last delay", async () => {
    const failing = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    const waits: number[] = [];
    setAgentRelayDeps({ fetchImpl: failing, sleep: async (ms) => { waits.push(ms); if (waits.length >= RETRY_DELAYS_MS.length + 2) store().stop(); } });
    store().start("https://relay.example", "app-token");
    await waitFor(() => expect(store().status).toBe("off"));
    expect(waits).toEqual([...RETRY_DELAYS_MS, RETRY_DELAYS_MS.at(-1), RETRY_DELAYS_MS.at(-1)]);
  });

  it("says why and reconnects when the relay closes the stream", async () => {
    await online();
    relay.end();
    await waitFor(() => expect(store().status).toBe("error"));
    expect(store().message).toBe("The relay closed the connection. Reconnecting…");
    expect(sleeps).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it("gives the stream up for good when another BDOBB takes it", async () => {
    await online();
    relay.emit("replaced", {});
    relay.end();
    await waitFor(() => expect(store().status).toBe("error"));
    expect(store().message).toContain("Another BDOBB connected to this relay");
    expect(sleeps).toEqual([]);
    expect(relay.streams).toHaveLength(1);
  });

  it("stop forgets the sessions and every approval", async () => {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide("s1", true);
    store().stop();
    expect(store()).toMatchObject({ status: "off", sessions: [], url: "" });
    // Reconnected, the relay still calls s1 allowed; this app asks again.
    await online();
    relay.emit("ready", { sessions: [session("s1", "allowed")] });
    await waitFor(() => expect(store().sessions).toEqual([session("s1", "pending")]));
  });
});

describe("sessions and approval", () => {
  it("lists a new session as waiting, and removes it when it ends", async () => {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toEqual([session("s1")]));
    relay.emit("session_end", { id: "s1" });
    await waitFor(() => expect(store().sessions).toEqual([]));
  });

  it("allow tells the relay and marks the session; deny after that revokes it", async () => {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide("s1", true);
    expect(store().sessions[0].state).toBe("allowed");
    expect(relay.posts.at(-1)).toMatchObject({ path: "/app/session", body: { id: "s1", allow: true } });
    await store().decide("s1", false);
    expect(store().sessions[0].state).toBe("denied");
    expect(relay.posts.at(-1)).toMatchObject({ path: "/app/session", body: { id: "s1", allow: false } });
  });

  it("an allow the relay never heard leaves the session waiting, with the reason", async () => {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    relay.status["/app/session"] = 500;
    await store().decide("s1", true);
    expect(store().sessions[0].state).toBe("pending");
    expect(store().message).toContain("Could not tell the relay");
  });

  it("ignores a decision about a session it does not have", async () => {
    await online();
    const before = relay.posts.length;
    await store().decide("ghost", true);
    expect(relay.posts).toHaveLength(before);
  });
});

describe("tool calls", () => {
  const call = (id: string, sessionId: string, tool = "list_dashboards", args: Record<string, unknown> = {}) => ({ id, session: sessionId, tool, arguments: args });
  const result = (id: string) => relay.posts.find((p) => p.path === "/app/result" && p.body.id === id)?.body;

  async function allowed() {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide("s1", true);
  }

  it("runs an allowed session's call and returns the result as JSON text", async () => {
    await allowed();
    runTool.mockResolvedValueOnce({ dashboards: [{ id: "d1" }] });
    relay.emit("call", call("c1", "s1", "list_dashboards", { q: 1 }));
    await waitFor(() => expect(result("c1")).toBeDefined());
    expect(runTool).toHaveBeenCalledWith("list_dashboards", { q: 1 });
    expect(result("c1")).toEqual({ id: "c1", text: '{"dashboards":[{"id":"d1"}]}', isError: false });
  });

  it("refuses held Rita results even for an allowed outside session", async () => {
    await allowed();
    relay.emit("call", call("held", "s1", "read_result", { result_id: "r1" }));
    await waitFor(() => expect(result("held")).toBeDefined());
    expect(result("held")).toEqual({ id: "held", text: "unknown tool read_result", isError: true });
    expect(runTool).not.toHaveBeenCalled();
  });

  it.each(["describe_table", "arrange_table"])("refuses card-data tool %s at dispatch", async (name) => {
    await allowed();
    relay.emit("call", call("private", "s1", name, { card_id: "owned-table" }));
    await waitFor(() => expect(result("private")).toBeDefined());
    expect(result("private")).toEqual({ id: "private", text: `unknown tool ${name}`, isError: true });
    expect(runTool).not.toHaveBeenCalled();
  });

  it("discards an old result instead of sending replacement credentials to the old relay", async () => {
    const next = fakeRelay();
    const requests: { url: string; authorization: string }[] = [];
    setAgentRelayDeps({ runTool: runTool as unknown as (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>, fetchImpl: (async (input, init) => {
      const url = String(input);
      requests.push({ url, authorization: (init?.headers as Record<string, string>)?.Authorization ?? "" });
      return url.startsWith("https://replacement.example")
        ? next.fetchImpl(url.replace("https://replacement.example", "https://relay.example"), init)
        : relay.fetchImpl(input, init);
    }) as typeof fetch });
    await allowed();
    let finish!: (value: { ok: boolean }) => void;
    runTool.mockImplementationOnce(() => new Promise<{ ok: boolean }>((resolve) => { finish = resolve; }));
    relay.emit("call", call("old", "s1"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    store().start("https://replacement.example", "replacement-dummy-token");
    await waitFor(() => expect(next.streams).toHaveLength(1));
    next.emit("ready", { sessions: [] });
    await waitFor(() => expect(store().status).toBe("online"));
    finish({ ok: true });
    await agentRelayIdle();
    expect(requests.filter((request) => request.url.endsWith("/app/result"))).toEqual([]);
    expect(store().url).toBe("https://replacement.example");
  });

  it("discards old queued calls after stop and reapproval of the same session", async () => {
    await allowed();
    let finish!: (value: { ok: boolean }) => void;
    runTool.mockImplementationOnce(() => new Promise<{ ok: boolean }>((resolve) => { finish = resolve; }));
    relay.emit("call", call("old-running", "s1"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    const runningQueue = agentRelayIdle();
    relay.emit("call", call("old-queued", "s1"));
    await waitFor(() => expect(agentRelayIdle()).not.toBe(runningQueue));
    store().stop();
    store().start("https://relay.example", "app-token");
    await waitFor(() => expect(relay.streams).toHaveLength(2));
    relay.emit("ready", { sessions: [session("s1", "allowed")] });
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide("s1", true);
    finish({ ok: true });
    await agentRelayIdle();
    expect(runTool).toHaveBeenCalledTimes(1);
    expect(result("old-running")).toBeUndefined();
    expect(result("old-queued")).toBeUndefined();
  });

  it("ignores a stale decision failure after the new connection approves the same session", async () => {
    await online();
    relay.emit("session", session("s1"));
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    let rejectOld!: (reason: Error) => void;
    const delayed = new Promise<Response>((_resolve, reject) => { rejectOld = reject; });
    let block = true;
    setAgentRelayDeps({
      runTool: runTool as unknown as (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
      fetchImpl: (async (input, init) => String(input).endsWith("/app/session") && block ? delayed : relay.fetchImpl(input, init)) as typeof fetch,
    });
    const oldDecision = store().decide("s1", true);
    store().start("https://relay.example", "new-dummy-token");
    await waitFor(() => expect(relay.streams).toHaveLength(2));
    relay.emit("ready", { sessions: [session("s1")] });
    await waitFor(() => expect(store().status).toBe("online"));
    block = false;
    await store().decide("s1", true);
    rejectOld(new Error("old request failed"));
    await oldDecision;
    expect(store().sessions[0].state).toBe("allowed");
    expect(store().message).toBeNull();
    expect(store().status).toBe("online");
  });

  it("refuses a call for a session the user has not allowed here, whatever the relay says, and runs nothing", async () => {
    await online();
    relay.emit("ready", { sessions: [session("s1", "allowed")] });
    relay.emit("call", call("c1", "s1"));
    await waitFor(() => expect(result("c1")).toBeDefined());
    expect(result("c1")).toMatchObject({ isError: true });
    expect(String(result("c1")!.text)).toContain("has not allowed this session");
    relay.emit("call", call("c2", "never-seen"));
    await waitFor(() => expect(result("c2")).toBeDefined());
    expect(runTool).not.toHaveBeenCalled();
  });

  it("refuses a denied or revoked session", async () => {
    await allowed();
    await store().decide("s1", false);
    relay.emit("call", call("c1", "s1"));
    await waitFor(() => expect(result("c1")).toMatchObject({ isError: true }));
    expect(runTool).not.toHaveBeenCalled();
  });

  it("refuses a tool it does not offer, ask_user included, without running it", async () => {
    await allowed();
    relay.emit("call", call("c1", "s1", "ask_user", { question: "?" }));
    relay.emit("call", call("c2", "s1", "rm_rf"));
    await waitFor(() => expect(result("c2")).toBeDefined());
    expect(result("c1")).toEqual({ id: "c1", text: "unknown tool ask_user", isError: true });
    expect(result("c2")).toEqual({ id: "c2", text: "unknown tool rm_rf", isError: true });
    expect(runTool).not.toHaveBeenCalled();
  });

  it("returns a tool's own refusal, and a thrown failure, as errors", async () => {
    await allowed();
    runTool.mockResolvedValueOnce({ error: { code: "UNKNOWN_CARD", message: "no such card" } });
    runTool.mockRejectedValueOnce(new Error("boom"));
    relay.emit("call", call("c1", "s1", "remove_widget"));
    relay.emit("call", call("c2", "s1", "remove_widget"));
    await waitFor(() => expect(result("c2")).toBeDefined());
    expect(result("c1")).toMatchObject({ isError: true });
    expect(JSON.parse(String(result("c1")!.text))).toEqual({ error: { code: "UNKNOWN_CARD", message: "no such card" } });
    expect(result("c2")).toEqual({ id: "c2", text: "The tool failed: boom", isError: true });
  });

  it("runs calls one at a time, in the order they arrived", async () => {
    await allowed();
    const order: string[] = [];
    let release!: () => void;
    runTool.mockImplementationOnce(async () => { order.push("first starts"); await new Promise<void>((r) => (release = r)); order.push("first ends"); return {}; });
    runTool.mockImplementationOnce(async () => { order.push("second starts"); return {}; });
    relay.emit("call", call("c1", "s1"));
    relay.emit("call", call("c2", "s1"));
    await waitFor(() => expect(order).toEqual(["first starts"]));
    release();
    await waitFor(() => expect(result("c2")).toBeDefined());
    expect(order).toEqual(["first starts", "first ends", "second starts"]);
  });

  it("keeps going when a result cannot be returned", async () => {
    await allowed();
    relay.status["/app/result"] = 404;
    relay.emit("call", call("c1", "s1"));
    await waitFor(() => expect(runTool).toHaveBeenCalledTimes(1));
    await agentRelayIdle();
    delete relay.status["/app/result"];
    relay.emit("call", call("c2", "s1"));
    await waitFor(() => expect(result("c2")).toBeDefined());
  });

  it("cuts an oversized result to the size limit", async () => {
    await allowed();
    runTool.mockResolvedValueOnce({ blob: "x".repeat(300_000) });
    relay.emit("call", call("c1", "s1"));
    await waitFor(() => expect(result("c1")).toBeDefined());
    expect(String(result("c1")!.text).length).toBeLessThanOrEqual(100_000);
    expect(String(result("c1")!.text)).toContain("[truncated");
  });
});
