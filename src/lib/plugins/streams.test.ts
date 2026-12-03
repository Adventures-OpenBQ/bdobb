// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test } from "vitest";
import {
  MAX_CONTROL_BYTES,
  MAX_QUEUED_BYTES,
  StreamRelayImpl,
  type ResolvedStream,
  type StreamEvent,
} from "./streams";

class FakeSocket {
  closed = false;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {}
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.closed = true;
  }
  fireOpen() {
    this.onopen?.();
  }
  fireMessage(data: unknown) {
    this.onmessage?.({ data });
  }
  fireClose(code: number, reason: string) {
    this.onclose?.({ code, reason });
  }
}

let sockets: FakeSocket[];
let emitted: StreamEvent[][];
let deferred: (() => void)[] | null;
let clock: number;
let resolved: ResolvedStream;
let relay: StreamRelayImpl;

const makeRelay = () =>
  new StreamRelayImpl({
    resolve: async (name) => (name === "study-series" ? { url: "wss://h/s?ticket=SECRET", twoWay: false } : resolved),
    emit: (events) => emitted.push(events),
    makeSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s as unknown as WebSocket;
    },
    schedule: (cb) => (deferred ? deferred.push(cb) : cb()),
    now: () => clock,
  });

beforeEach(() => {
  sockets = [];
  emitted = [];
  deferred = null;
  clock = 1000;
  resolved = { url: "wss://h/c?ticket=SECRET", twoWay: true };
  relay = makeRelay();
});

const flush = () => deferred!.splice(0).forEach((cb) => cb());
const control = (type: string) => JSON.stringify({ type });

describe("open", () => {
  test("rejects an unknown stream name", async () => {
    await expect(relay.open({ stream: "nope" })).rejects.toMatchObject({ code: "out_of_scope" });
  });
  test("rejects params that are not a string record", async () => {
    for (const params of [[], "x", { a: 1 }, null])
      await expect(relay.open({ stream: "chart-stream", params })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("rejects a third stream, counting opens still resolving", async () => {
    await Promise.all([relay.open({ stream: "chart-stream" }), relay.open({ stream: "study-series" })]);
    await expect(relay.open({ stream: "chart-stream" })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("a failed resolve frees its slot", async () => {
    const failing = new StreamRelayImpl({
      resolve: async () => {
        throw new Error("down");
      },
      emit: () => {},
    });
    for (let i = 0; i < 3; i++) await expect(failing.open({ stream: "chart-stream" })).rejects.toThrow("down");
  });
  test("relays socket open/message/close as events carrying the id", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    sockets[0].fireOpen();
    sockets[0].fireMessage("hello");
    sockets[0].fireClose(1000, "bye");
    expect(emitted).toEqual([
      [{ stream: id, type: "open" }],
      [{ stream: id, type: "message", data: "hello" }],
      [{ stream: id, type: "close", code: 1000, reason: "bye" }],
    ]);
  });
  test("emits nothing before the socket does", async () => {
    await relay.open({ stream: "chart-stream" });
    expect(emitted).toEqual([]);
  });
});

describe("send", () => {
  test("is refused on a one-way stream", async () => {
    const { id } = await relay.open({ stream: "study-series" });
    expect(() => relay.send({ id, text: "{}" })).toThrow(expect.objectContaining({ code: "out_of_scope" }));
  });
  test("forwards an allowed control", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    relay.send({ id, text: control("subscribe") });
    expect(sockets[0].sent).toEqual([control("subscribe")]);
  });
  test("rejects an unknown id and non-string arguments", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    expect(() => relay.send({ id: "s99", text: "{}" })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    expect(() => relay.send({ id, text: 5 })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    expect(sockets[0].closed).toBe(false);
  });
  test("a disallowed control type closes the stream", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    expect(() => relay.send({ id, text: control("evil") })).toThrow(expect.objectContaining({ code: "out_of_scope" }));
    expect(sockets[0].closed).toBe(true);
    expect(emitted.flat()).toMatchObject([{ stream: id, type: "close" }]);
  });
  test("non-JSON closes the stream", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    expect(() => relay.send({ id, text: "{nope" })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    expect(sockets[0].closed).toBe(true);
  });
  test("a control over 64 KiB closes the stream", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    const big = JSON.stringify({ type: "ack", pad: "x".repeat(MAX_CONTROL_BYTES) });
    expect(() => relay.send({ id, text: big })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    expect(sockets[0].closed).toBe(true);
  });
  test("more than 10 controls in a second closes the stream; the window slides", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    for (let i = 0; i < 10; i++) relay.send({ id, text: control("ack") });
    clock += 1001;
    relay.send({ id, text: control("ack") });
    for (let i = 0; i < 9; i++) relay.send({ id, text: control("ack") });
    expect(() => relay.send({ id, text: control("ack") })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    expect(sockets[0].closed).toBe(true);
  });
});

describe("close and dispose", () => {
  test("a widget-initiated close still emits a close event, once", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    relay.close({ id });
    sockets[0].fireClose(1005, "");
    expect(sockets[0].closed).toBe(true);
    expect(emitted.flat()).toMatchObject([{ stream: id, type: "close" }]);
    expect(() => relay.send({ id, text: control("ack") })).toThrow(expect.objectContaining({ code: "invalid_args" }));
  });
  test("closing a non-string id is refused; an id already gone is a no-op", () => {
    expect(() => relay.close({ id: 7 })).toThrow(expect.objectContaining({ code: "invalid_args" }));
    relay.close({ id: "s99" });
    expect(emitted).toEqual([]);
  });
  test("dispose closes every open socket and emits nothing more", async () => {
    await relay.open({ stream: "chart-stream" });
    await relay.open({ stream: "study-series" });
    relay.dispose();
    expect(sockets.map((s) => s.closed)).toEqual([true, true]);
    sockets[0].fireMessage("late");
    expect(emitted).toEqual([]);
    await expect(relay.open({ stream: "chart-stream" })).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("delivery", () => {
  test("messages batch to one emit per scheduled frame, in order", async () => {
    deferred = [];
    const { id } = await relay.open({ stream: "chart-stream" });
    sockets[0].fireMessage("a");
    sockets[0].fireMessage("b");
    expect(deferred).toHaveLength(1);
    flush();
    expect(emitted).toEqual([
      [
        { stream: id, type: "message", data: "a" },
        { stream: id, type: "message", data: "b" },
      ],
    ]);
  });
  test("a queue over 16 MiB closes the stream with a reason", async () => {
    deferred = [];
    const { id } = await relay.open({ stream: "chart-stream" });
    const chunk = "x".repeat(MAX_QUEUED_BYTES / 2);
    sockets[0].fireMessage(chunk);
    sockets[0].fireMessage(chunk);
    sockets[0].fireMessage("one more");
    sockets[0].fireMessage("dropped");
    flush();
    const events = emitted.flat();
    expect(events.at(-1)).toMatchObject({ stream: id, type: "close", reason: expect.any(String) });
    expect(events.filter((e) => e.type === "close")).toHaveLength(1);
    expect(events.some((e) => e.data === "dropped")).toBe(false);
    expect(sockets[0].closed).toBe(true);
  });
  test("the ticketed url is never present in any event", async () => {
    const { id } = await relay.open({ stream: "chart-stream" });
    sockets[0].fireOpen();
    sockets[0].fireMessage("m");
    sockets[0].fireClose(1006, "gone");
    relay.close({ id });
    expect(JSON.stringify(emitted)).not.toContain("SECRET");
  });
});
