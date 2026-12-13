// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_STREAM_MESSAGE_CHARS, openStream, type SocketLike, type StreamState } from "./dataStream";
import { capabilitiesTrait, dispatchCommand, RateLimiter, type CommandContext } from "./commands";

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {}
  close() {
    this.closed = true;
  }
}

let sockets: FakeSocket[];
let states: [StreamState, number | undefined][];
let batches: unknown[][];
let asked: number;
const last = () => sockets.at(-1)!;
// Resolves a fresh (ticketed) address per connect, as the host's ticket path does.
const target = async () => `wss://h/arts_chart_ws?symbol=AAPL&ticket=t${++asked}`;
const open = () =>
  openStream(target, {
    onMessages: (messages) => batches.push(messages),
    onState: (state, retryIn) => states.push([state, retryIn]),
    socket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
  });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  states = [];
  batches = [];
  asked = 0;
});
afterEach(() => vi.useRealTimers());

describe("openStream (core:data:stream)", () => {
  test("opening emits stream-status connecting, then live once the socket opens", async () => {
    const stream = open();
    await settle();
    expect(states).toEqual([["connecting", undefined]]);
    expect(last().url).toBe("wss://h/arts_chart_ws?symbol=AAPL&ticket=t1");
    last().onopen!();
    expect(states).toEqual([["connecting", undefined], ["live", undefined]]);
    stream.close();
    expect(states.at(-1)).toEqual(["closed", undefined]);
    expect(last().closed).toBe(true);
  });

  test("the first message since a refresh is delivered at once; the rest wait for the refresh, 200 at most", async () => {
    const stream = open();
    await settle();
    last().onopen!();
    last().onmessage!({ data: JSON.stringify({ i: 0 }) });
    expect(batches).toEqual([[{ i: 0 }]]);
    // The 200th waiting message is handed over at once; the rest wait for the next refresh, not for the 100 ms timer.
    for (let i = 1; i <= 250; i++) last().onmessage!({ data: JSON.stringify({ i }) });
    expect(batches.map((b) => b.length)).toEqual([1, 200]);
    await vi.advanceTimersByTimeAsync(17);
    expect(batches.map((b) => b.length)).toEqual([1, 200, 50]);
    // After a refresh the next message goes at once again, those behind it as one batch, and nothing twice.
    for (let i = 0; i < 3; i++) last().onmessage!({ data: JSON.stringify({ i }) });
    expect(batches.map((b) => b.length)).toEqual([1, 200, 50, 1]);
    await vi.advanceTimersByTimeAsync(17);
    expect(batches.map((b) => b.length)).toEqual([1, 200, 50, 1, 2]);
    await vi.advanceTimersByTimeAsync(200);
    expect(batches).toHaveLength(5);
    stream.close();
  });

  test("tells each display refresh from a message until 100 ms after the last, after that refresh's batch", async () => {
    const log: string[] = [];
    const stream = openStream(target, {
      onMessages: (messages) => log.push(`batch ${messages.length}`),
      onState: () => {},
      onRefresh: () => log.push("refresh"),
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    await settle();
    last().onopen!();
    await vi.advanceTimersByTimeAsync(50);
    expect(log).toEqual([]); // nothing arrived: nothing told
    for (let i = 0; i < 3; i++) last().onmessage!({ data: JSON.stringify({ i }) });
    expect(log).toEqual(["batch 1"]);
    await vi.advanceTimersByTimeAsync(16);
    expect(log).toEqual(["batch 1", "batch 2", "refresh"]);
    // A message in a later refresh: handed over at once, and the refreshes are told for 100 ms from it.
    await vi.advanceTimersByTimeAsync(32);
    last().onmessage!({ data: JSON.stringify({ i: 3 }) });
    await vi.advanceTimersByTimeAsync(200);
    const told = log.filter((entry) => entry === "refresh").length;
    expect(log.filter((entry) => entry !== "refresh")).toEqual(["batch 1", "batch 2", "batch 1"]);
    expect(told).toBeGreaterThanOrEqual(8);
    expect(told).toBeLessThanOrEqual(11);
    await vi.advanceTimersByTimeAsync(500);
    expect(log.filter((entry) => entry === "refresh")).toHaveLength(told);
    // Closed: no more.
    last().onmessage!({ data: JSON.stringify({ i: 4 }) });
    stream.close();
    await vi.advanceTimersByTimeAsync(100);
    expect(log.filter((entry) => entry === "refresh")).toHaveLength(told);
  });

  test("tells no refresh where none comes (a hidden window), and none to a host that does not ask", async () => {
    const frames = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 0); // never called back
    let told = 0;
    const stream = openStream(target, {
      onMessages: () => {},
      onState: () => {},
      onRefresh: () => { told += 1; },
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    await settle();
    last().onopen!();
    last().onmessage!({ data: JSON.stringify({ ok: 1 }) });
    await vi.advanceTimersByTimeAsync(300);
    expect(told).toBe(0);
    stream.close();
    frames.mockRestore();
  });

  test("where no refresh comes (a hidden window) a message behind the first waits 100 ms at most", async () => {
    const frames = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 0); // never called back
    const stream = open();
    await settle();
    last().onopen!();
    last().onmessage!({ data: JSON.stringify({ ok: 1 }) });
    last().onmessage!({ data: JSON.stringify({ ok: 2 }) });
    await vi.advanceTimersByTimeAsync(99);
    expect(batches).toEqual([[{ ok: 1 }]]);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches).toEqual([[{ ok: 1 }], [{ ok: 2 }]]);
    stream.close();
    frames.mockRestore();
  });

  test("a message that is not JSON text, or longer than 256,000 characters, is dropped", async () => {
    const stream = open();
    await settle();
    last().onopen!();
    const long = JSON.stringify({ text: "x".repeat(MAX_STREAM_MESSAGE_CHARS) });
    for (const data of [long, "not json", "", new ArrayBuffer(4), JSON.stringify({ ok: 1 })]) last().onmessage!({ data });
    await vi.advanceTimersByTimeAsync(100);
    expect(batches).toEqual([[{ ok: 1 }]]);
    expect(MAX_STREAM_MESSAGE_CHARS).toBe(256_000);
    stream.close();
  });

  test("a drop emits retrying and reconnects after 1 s, doubling to 15 s, each time with a fresh address", async () => {
    const stream = open();
    await settle();
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      last().onclose!();
      const [state, retryIn] = states.at(-1)!;
      expect(state).toBe("retrying");
      delays.push(retryIn!);
      const before = sockets.length;
      await vi.advanceTimersByTimeAsync(retryIn! * 1000 - 1);
      expect(sockets).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(before + 1);
    }
    expect(delays).toEqual([1, 2, 4, 8, 15, 15]);
    expect(new Set(sockets.map((s) => s.url)).size).toBe(sockets.length);
    // An open resets the backoff.
    last().onopen!();
    last().onerror!();
    expect(states.at(-1)).toEqual(["retrying", 1]);
    stream.close();
  });

  test("an address that cannot be resolved is retried like a drop", async () => {
    const stream = openStream(() => Promise.reject(new Error("no ticket")), {
      onMessages: () => {},
      onState: (state, retryIn) => states.push([state, retryIn]),
      socket: () => {
        throw new Error("never opened");
      },
    });
    await settle();
    expect(states).toEqual([["connecting", undefined], ["retrying", 1]]);
    stream.close();
  });

  test("close stops the retry and drops the pending batch", async () => {
    const stream = open();
    await settle();
    last().onopen!();
    last().onmessage!({ data: "{}" });
    last().onmessage!({ data: JSON.stringify({ waiting: true }) });
    last().onclose!();
    stream.close();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sockets).toHaveLength(1);
    // The first went at once; the one waiting for the refresh is dropped.
    expect(batches).toEqual([[{}]]);
    expect(states.at(-1)).toEqual(["closed", undefined]);
  });

  test("reconnect opens a new socket at once and closes the old one", async () => {
    const stream = open();
    await settle();
    const first = last();
    stream.reconnect();
    await settle();
    expect(first.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    stream.close();
  });
});

describe("the relay is gone", () => {
  const ctx = {
    plugin: { id: "p", name: "P" },
    permissions: ["core:data:stream", "core:backend:stream"],
    notifyLimiter: new RateLimiter(1, 1),
    queryLimiter: new RateLimiter(1, 1),
    notify: () => {},
    // What the old relay context carried: a stream command must not reach it.
    streams: { open: async () => ({ id: "s1" }), send: () => {}, close: () => {}, dispose: () => {} },
  } as unknown as CommandContext;

  test.each(["open", "send", "close"])("core:backend:stream:%s is not a command", async (name) => {
    await expect(dispatchCommand(ctx, `core:backend:stream:${name}`, { stream: "chart-stream" })).rejects.toMatchObject({ code: "unavailable" });
  });

  test("capabilities lists core:data:stream from the permission, and no stream:* entries", () => {
    const caps = capabilitiesTrait(["core:data:query", "core:data:stream", "core:backend:stream"]);
    expect(caps).toContain("core:data:stream");
    expect(caps.filter((c) => c.startsWith("stream:"))).toEqual([]);
  });
});
