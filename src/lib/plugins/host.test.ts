// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startPluginHost, type PluginHostOptions } from "./host";
import { FRAME_SANDBOX, pluginFrameSrc } from "./frame";
import { CommandError, MAX_GUEST_MESSAGE_BYTES, SHELL_PORT, SHELL_READY } from "./protocol";
import { COMMAND_TIMEOUT_MS, LOAD_TIMEOUTS_MS, MAX_PENDING_COMMANDS, PING_INTERVAL_MS } from "./limits";

// Synchronous stand-in for MessageChannel: Node's real ports deliver through libuv, which fake timers cannot drive.
class FakePort {
  other!: FakePort;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;
  postMessage(data: unknown) {
    if (!this.closed && !this.other.closed) this.other.onmessage?.({ data });
  }
  close() {
    this.closed = true;
  }
}
class FakeChannel {
  port1 = new FakePort();
  port2 = new FakePort();
  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}

type Msg = { t: string; [k: string]: unknown };
const HELLO = { t: "hello", runtime: 1, afm: "0.11", canary: [{ name: "s", ok: true }] };

function setup(over: Partial<PluginHostOptions> = {}) {
  const received: Msg[] = [];
  let guest: FakePort | null = null;
  let autoPong = false;
  const frameWindow = {
    postMessage: vi.fn((_msg: unknown, _origin: string, transfer: FakePort[]) => {
      guest = transfer[0];
      guest.onmessage = (e) => {
        const m = e.data as Msg;
        received.push(m);
        if (autoPong && m.t === "ping") guest!.postMessage({ t: "pong", seq: m.seq });
      };
    }),
  };
  const opts: PluginHostOptions = {
    module: new ArrayBuffer(16),
    styles: ["a{}"],
    initialTraits: { data: [1], state: { n: 1 }, params: { p: 1 } },
    writable: ["state"],
    permissions: ["core:ui:notify"],
    onInvoke: vi.fn(async () => ({ value: 42 })),
    onWrite: vi.fn((t: Record<string, unknown>) => t),
    onError: vi.fn(),
    onLoaded: vi.fn(),
    onLog: vi.fn(),
    onCsp: vi.fn(),
    ...over,
  };
  const handle = startPluginHost(frameWindow as unknown as Window, opts);
  const ready = (source: unknown = frameWindow) => {
    const ev = new MessageEvent("message", { data: { type: SHELL_READY } });
    Object.defineProperty(ev, "source", { value: source });
    window.dispatchEvent(ev);
  };
  const send = (m: unknown) => guest!.postMessage(m);
  const sent = (t: string) => received.filter((m) => m.t === t);
  const start = () => {
    ready();
    send(HELLO);
    send({ t: "loaded", exports: ["exportData"] });
  };
  return {
    opts,
    handle,
    frameWindow,
    ready,
    send,
    sent,
    start,
    guest: () => guest!,
    pong: () => (autoPong = true),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MessageChannel", FakeChannel);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("handshake", () => {
  test("a correct hello receives load", () => {
    const s = setup();
    s.ready();
    expect(s.frameWindow.postMessage).toHaveBeenCalledWith({ type: SHELL_PORT }, "*", [expect.any(FakePort)]);
    s.send(HELLO);
    const [load] = s.sent("load");
    expect(load).toEqual({
      t: "load",
      entry: s.opts.module,
      styles: ["a{}"],
      state: s.opts.initialTraits,
      writable: ["state"],
      permissions: ["core:ui:notify"],
      timeouts: LOAD_TIMEOUTS_MS,
    });
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test.each([
    ["a wrong runtime", { runtime: 2 }],
    ["a wrong AFM version", { afm: "0.12" }],
    ["a failed canary", { canary: [{ name: "s", ok: true }, { name: "eval", ok: false }] }],
    ["an empty canary", { canary: [] }],
  ])("%s never receives load", (_name, patch) => {
    const s = setup();
    s.ready();
    s.send({ ...HELLO, ...patch });
    expect(s.sent("load")).toEqual([]);
    expect(s.opts.onError).toHaveBeenCalledWith("load", expect.any(String));
    expect(s.sent("dispose")).toHaveLength(1);
  });

  test("ws-shell-ready is accepted only from the frame window", () => {
    const s = setup();
    s.ready({});
    s.ready(null);
    expect(s.frameWindow.postMessage).not.toHaveBeenCalled();
    s.ready();
    expect(s.frameWindow.postMessage).toHaveBeenCalledTimes(1);
  });

  // ON-10 (ON-7 m3): a frame whose document reloads says ready again on a new document. It gets a new port, the
  // sandbox check again, and a full load of every trait as the host now holds it; what the host counts as sent
  // starts over from that load, so the next push carries only what differs from it.
  test("a reloaded frame gets a new port and a full load, and pushes start over from that load", () => {
    const s = setup();
    s.start();
    const first = s.guest();
    s.handle.pushTraits({ data: [2], state: { n: 1 }, params: { p: 1 } });
    s.send({ t: "write", traits: { state: { n: 5 } } });
    s.ready();
    expect(s.frameWindow.postMessage).toHaveBeenCalledTimes(2);
    first.postMessage({ t: "write", traits: { state: { n: 7 } } }); // the old document's port is closed
    expect(s.opts.onWrite).toHaveBeenCalledTimes(1);
    expect(s.sent("load")).toHaveLength(1);
    s.send(HELLO);
    expect(s.sent("load")).toHaveLength(2);
    expect(s.sent("load")[1]).toMatchObject({ state: { data: [2], state: { n: 5 }, params: { p: 1 } } });
    expect((s.sent("load")[1].entry as ArrayBuffer).byteLength).toBe(s.opts.module.byteLength);
    s.send({ t: "loaded", exports: [] });
    const pushes = s.sent("push").length;
    s.handle.pushTraits({ data: [2], state: { n: 5 }, params: { p: 1 } });
    expect(s.sent("push")).toHaveLength(pushes);
    s.handle.pushTraits({ data: [3], state: { n: 5 }, params: { p: 1 } });
    expect(s.sent("push").at(-1)).toEqual({ t: "push", traits: { data: [3] } });
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  // ON-10 fix round 1: each re-handshake costs the host a port and a module copy, so a frame that keeps saying ready
  // is bounded by the violation limit (3 in 10 s ends it), like any other misbehaviour; an occasional reload is not.
  test("a frame that keeps reloading is ended by the violation limit; an occasional reload is not", () => {
    const s = setup();
    s.start();
    s.ready();
    s.ready();
    expect(s.frameWindow.postMessage).toHaveBeenCalledTimes(3);
    expect(s.opts.onError).not.toHaveBeenCalled();
    s.ready();
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", expect.any(String));
    expect(s.frameWindow.postMessage).toHaveBeenCalledTimes(3);
    const calm = setup();
    calm.start();
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(10_001);
      calm.ready();
    }
    expect(calm.frameWindow.postMessage).toHaveBeenCalledTimes(5);
    expect(calm.opts.onError).not.toHaveBeenCalled();
  });

  // ON-12 (ON-10 review m8): the load deadline started only at hello, so a document that took the port and never
  // said hello -- a first load or a reload -- was never timed out. Every handover now has a hello deadline.
  test.each([["a first load", false], ["a reloaded document", true]])("%s that never says hello is ended", (_name, reloaded) => {
    const s = setup();
    if (reloaded) s.start();
    s.ready();
    vi.advanceTimersByTime(LOAD_TIMEOUTS_MS.initialize + 2000 - 1);
    expect(s.opts.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(s.opts.onError).toHaveBeenCalledWith("load", "The plugin did not start in time");
    expect(s.sent("dispose")).toHaveLength(1);
  });

  test("a hello within the deadline clears it", () => {
    const s = setup();
    s.ready();
    vi.advanceTimersByTime(LOAD_TIMEOUTS_MS.initialize);
    s.send(HELLO);
    s.send({ t: "loaded", exports: [] });
    s.pong();
    vi.advanceTimersByTime(60_000);
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test("a module larger than 1 MiB is delivered in load without a violation", () => {
    const module = new ArrayBuffer(MAX_GUEST_MESSAGE_BYTES * 3);
    const s = setup({ module });
    s.ready();
    s.send(HELLO);
    expect((s.sent("load")[0].entry as ArrayBuffer).byteLength).toBe(module.byteLength);
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test("loaded reports exports", () => {
    const s = setup();
    s.start();
    expect(s.opts.onLoaded).toHaveBeenCalledWith(["exportData"]);
  });
});

describe("failures end the frame", () => {
  test("an error in the render phase ends the frame and surfaces the message", () => {
    const s = setup();
    s.ready();
    s.send(HELLO);
    s.send({ t: "error", phase: "render", message: "boom" });
    expect(s.opts.onError).toHaveBeenCalledWith("render", "boom");
    expect(s.sent("dispose")).toHaveLength(1);
    expect(s.guest().other.closed).toBe(true);
  });

  test("initialize that never completes times out and ends the frame", () => {
    const s = setup();
    s.ready();
    s.send(HELLO);
    vi.advanceTimersByTime(LOAD_TIMEOUTS_MS.initialize + LOAD_TIMEOUTS_MS.render);
    expect(s.opts.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(s.opts.onError).toHaveBeenCalledWith("initialize", expect.any(String));
    expect(s.sent("dispose")).toHaveLength(1);
  });

  test("custom timeouts are sent to the guest and govern the deadline", () => {
    const s = setup({ timeouts: { initialize: 100, render: 200 } });
    s.ready();
    s.send(HELLO);
    expect(s.sent("load")[0].timeouts).toEqual({ initialize: 100, render: 200 });
    vi.advanceTimersByTime(2300);
    expect(s.opts.onError).toHaveBeenCalledTimes(1);
  });

  test("an oversized guest message counts as a violation and three dispose the frame", () => {
    const s = setup();
    s.start();
    const big = { t: "log", level: "info", text: "x".repeat(MAX_GUEST_MESSAGE_BYTES) };
    s.send(big);
    s.send(big);
    expect(s.opts.onError).not.toHaveBeenCalled();
    expect(s.opts.onLog).not.toHaveBeenCalled();
    s.send(big);
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", expect.stringContaining("too large"));
    expect(s.sent("dispose")).toHaveLength(1);
  });

  test("violations older than the window do not count", () => {
    const s = setup();
    s.start();
    s.pong();
    s.send({ t: "nope" });
    s.send({ t: "nope" });
    vi.advanceTimersByTime(10_001);
    s.send({ t: "nope" });
    expect(s.opts.onError).not.toHaveBeenCalled();
    s.send({ t: "nope" });
    s.send({ t: "nope" });
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", expect.stringContaining("not understood"));
  });

  test("a guest over the message rate (burst 200) is ended", () => {
    const s = setup();
    s.start();
    for (let i = 0; i < 198; i++) s.send({ t: "log", level: "info", text: "" });
    expect(s.opts.onLog).toHaveBeenCalledTimes(198);
    expect(s.opts.onError).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) s.send({ t: "log", level: "info", text: "" });
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", expect.stringContaining("rate"));
  });

  test("missed pings end the frame as not responding", () => {
    const s = setup();
    s.start();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 3);
    expect(s.sent("ping").map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(s.opts.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", "Not responding");
    expect(s.sent("dispose")).toHaveLength(1);
  });

  // ON-12 (run 4 W2): location.reload() inside the frame is refused by the web server's cross-site guard (an opaque
  // origin's navigation is cross-site), so the old document is gone and no ready comes. The host reloads the frame
  // itself -- its navigation is same-origin and served -- and the new document re-handshakes.
  test("a frame that stopped answering is reloaded by the host, re-handshakes and runs again", () => {
    const reload = vi.fn();
    const s = setup({ reload });
    s.start();
    s.guest().close(); // the old document went with its port
    vi.advanceTimersByTime(PING_INTERVAL_MS * 4);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(s.opts.onError).not.toHaveBeenCalled();
    s.ready();
    s.send(HELLO);
    expect(s.sent("load")).toHaveLength(2);
    s.send({ t: "loaded", exports: [] });
    expect(s.opts.onLoaded).toHaveBeenCalledTimes(2);
    s.pong();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 20);
    expect(s.opts.onError).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // ON-12 fix round 1, I2: recoveries ~20 s apart never trip the 3-in-10 s violation limit, so a frame that goes
  // silent after every load was reloaded for the whole session, re-running its reads with no error shown.
  test("a frame that goes silent after every load is reloaded twice, then ends as not responding", () => {
    const reload = vi.fn();
    const s = setup({ reload });
    s.start();
    for (let i = 0; i < 2; i++) {
      s.guest().close();
      vi.advanceTimersByTime(PING_INTERVAL_MS * 4);
      expect(reload).toHaveBeenCalledTimes(i + 1);
      s.start();
    }
    s.guest().close();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 4);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", "Not responding");
  });

  test("recoveries more than five minutes apart are each allowed", () => {
    const reload = vi.fn();
    const s = setup({ reload });
    s.start();
    for (let i = 0; i < 3; i++) {
      s.pong();
      vi.advanceTimersByTime(5 * 60_000);
      s.guest().close();
      vi.advanceTimersByTime(PING_INTERVAL_MS * 4);
      s.start();
    }
    expect(reload).toHaveBeenCalledTimes(3);
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test("a host reload that never says ready ends the frame as not responding", () => {
    const reload = vi.fn();
    const s = setup({ reload });
    s.start();
    s.guest().close();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 4);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LOAD_TIMEOUTS_MS.initialize + 2000);
    expect(s.opts.onError).toHaveBeenCalledWith("runtime", "Not responding");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("a guest that answers pings stays alive", () => {
    const s = setup();
    s.start();
    s.pong();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 20);
    expect(s.opts.onError).not.toHaveBeenCalled();
  });
});

describe("guest traffic", () => {
  test("a parent-document securitypolicyviolation is ignored; port csp messages are reported", () => {
    const s = setup();
    s.start();
    document.dispatchEvent(new Event("securitypolicyviolation"));
    expect(s.opts.onCsp).not.toHaveBeenCalled();
    expect(s.opts.onError).not.toHaveBeenCalled();
    s.send({ t: "csp", directive: "connect-src", origin: "https://x" });
    expect(s.opts.onCsp).toHaveBeenCalledWith("connect-src", "https://x");
  });

  test("writes go through onWrite and are echoed; non-writable traits echo their last value", () => {
    const s = setup({ onWrite: vi.fn(() => ({ state: { n: 9 } })) });
    s.start();
    s.send({ t: "write", traits: { state: { n: 2 }, params: { p: 5 } } });
    expect(s.opts.onWrite).toHaveBeenCalledWith({ state: { n: 2 } });
    expect(s.sent("echo")).toEqual([{ t: "echo", traits: { state: { n: 9 }, params: { p: 1 } } }]);
  });

  test("a throwing onWrite echoes the previous value", () => {
    const s = setup({
      onWrite: vi.fn(() => {
        throw new Error("refused");
      }),
    });
    s.start();
    s.send({ t: "write", traits: { state: { n: 2 } } });
    expect(s.sent("echo")).toEqual([{ t: "echo", traits: { state: { n: 1 } } }]);
  });

  test("invoke answers with the result, a command error code, or unavailable", async () => {
    const onInvoke = vi
      .fn()
      .mockResolvedValueOnce({ value: 42 })
      .mockRejectedValueOnce(new CommandError("not_granted", "no"))
      .mockRejectedValueOnce(new Error("bad"));
    const s = setup({ onInvoke });
    s.start();
    s.send({ t: "invoke", id: 1, name: "core:ui:notify", msg: { a: 1 } });
    s.send({ t: "invoke", id: 2, name: "x" });
    s.send({ t: "invoke", id: 3, name: "y" });
    await vi.advanceTimersByTimeAsync(0);
    expect(onInvoke).toHaveBeenCalledWith("core:ui:notify", { a: 1 }, undefined);
    expect(s.sent("result")).toEqual([
      { t: "result", id: 1, ok: true, value: 42 },
      { t: "result", id: 2, ok: false, error: { name: "not_granted", message: "no" } },
      { t: "result", id: 3, ok: false, error: { name: "unavailable", message: "bad" } },
    ]);
  });

  test("an invoke that never settles answers timeout", async () => {
    const s = setup({ onInvoke: vi.fn(() => new Promise<never>(() => {})) });
    s.start();
    s.pong();
    s.send({ t: "invoke", id: 7, name: "x" });
    await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS);
    expect(s.sent("result")).toEqual([{ t: "result", id: 7, ok: false, error: { name: "timeout", message: expect.any(String) } }]);
  });

  test("more than MAX_PENDING_COMMANDS in flight are rate limited", () => {
    const s = setup({ onInvoke: vi.fn(() => new Promise<never>(() => {})) });
    s.start();
    for (let id = 0; id <= MAX_PENDING_COMMANDS; id++) s.send({ t: "invoke", id, name: "x" });
    expect(s.sent("result")).toEqual([
      { t: "result", id: MAX_PENDING_COMMANDS, ok: false, error: { name: "rate_limited", message: expect.any(String) } },
    ]);
  });

  test("pushTraits before loaded is held and sent on loaded; after loaded it is sent at once", () => {
    const s = setup();
    s.ready();
    s.send(HELLO);
    s.handle.pushTraits({ data: [2] });
    expect(s.sent("push")).toEqual([]);
    s.send({ t: "loaded", exports: [] });
    expect(s.sent("push")).toEqual([{ t: "push", traits: { data: [2] } }]);
    s.handle.pushTraits({ data: [3] });
    expect(s.sent("push")).toHaveLength(2);
  });

  // ON-7 D8, as upstream PluginFrame: what the frame already holds (seeded, echoed or pushed) is not sent again.
  test("pushTraits sends only the traits that differ from what the frame holds, its own echoed writes included", () => {
    const s = setup({ initialTraits: { data: [1], params: { interval: "1d" } }, writable: ["params"], onWrite: (w) => w });
    s.start();
    s.send({ t: "write", traits: { params: { interval: "5m" } } });
    s.handle.pushTraits({ data: [1], params: { interval: "5m" } });
    expect(s.sent("push")).toEqual([]);
    s.handle.pushTraits({ data: [2], params: { interval: "5m" } });
    expect(s.sent("push")).toEqual([{ t: "push", traits: { data: [2] } }]);
  });

  test("sendEvent posts an event only while the module runs, as upstream does", () => {
    const s = setup();
    const stream = { kind: "workspace-event", name: "stream", messages: [{ op: "update", bars: [] }] };
    s.handle.sendEvent(stream);
    s.ready();
    s.send(HELLO);
    s.handle.sendEvent(stream);
    expect(s.sent("event")).toEqual([]);
    s.send({ t: "loaded", exports: [] });
    s.handle.sendEvent(stream);
    expect(s.sent("event")).toEqual([{ t: "event", content: stream }]);
    s.handle.dispose();
    s.handle.sendEvent(stream);
    expect(s.sent("event")).toHaveLength(1);
  });

  test("setScheme posts the mode, including one set before the handshake", () => {
    const s = setup();
    s.handle.setScheme("light");
    s.ready();
    expect(s.sent("scheme")).toEqual([{ t: "scheme", mode: "light" }]);
    s.handle.setScheme("dark");
    expect(s.sent("scheme")).toHaveLength(2);
  });
});

describe("sendEvent", () => {
  test("posts an event message once the frame is running", () => {
    const s = setup();
    s.start();
    s.handle.sendEvent([{ stream: "s1", type: "open" }]);
    expect(s.sent("event")).toEqual([{ t: "event", content: [{ stream: "s1", type: "open" }] }]);
  });
  test("before running is dropped", () => {
    const s = setup();
    s.handle.sendEvent([1]);
    s.ready();
    s.send(HELLO);
    s.handle.sendEvent([2]);
    expect(s.sent("event")).toEqual([]);
  });
});

describe("callExport", () => {
  test("resolves with the guest's result", async () => {
    const s = setup();
    s.start();
    const p = s.handle.callExport("exportData", [1], 1000);
    const [call] = s.sent("call-export");
    expect(call).toEqual({ t: "call-export", id: expect.any(Number), member: "exportData", args: [1], timeout: 1000 });
    s.send({ t: "export-result", id: call.id, ok: true, value: "v" });
    await expect(p).resolves.toEqual({ ok: true, value: "v" });
  });

  test("resolves with the guest's error", async () => {
    const s = setup();
    s.start();
    const p = s.handle.callExport("exportData", [], 1000);
    s.send({ t: "export-result", id: s.sent("call-export")[0].id, ok: false, error: { name: "Error", message: "no" } });
    await expect(p).resolves.toEqual({ ok: false, error: { name: "Error", message: "no" } });
  });

  test("times out when the guest never answers", async () => {
    const s = setup();
    s.start();
    s.pong();
    const p = s.handle.callExport("exportData", [], 1000);
    vi.advanceTimersByTime(3000);
    await expect(p).resolves.toEqual({ ok: false, error: { name: "timeout", message: expect.any(String) } });
  });

  test("is unavailable before loaded and settles when disposed", async () => {
    const s = setup();
    await expect(s.handle.callExport("exportData", [], 1000)).resolves.toMatchObject({ ok: false });
    s.start();
    const p = s.handle.callExport("exportData", [], 1000);
    s.handle.dispose();
    await expect(p).resolves.toMatchObject({ ok: false, error: { name: "unavailable" } });
  });
});

describe("dispose", () => {
  test("dispose tears down listeners and timers", () => {
    const s = setup();
    s.start();
    s.handle.dispose();
    expect(s.sent("dispose")).toHaveLength(1);
    expect(s.guest().other.closed).toBe(true);
    expect(s.guest().other.onmessage).toBeNull();
    s.handle.dispose();
    expect(s.sent("dispose")).toHaveLength(1);
    vi.advanceTimersByTime(PING_INTERVAL_MS * 10 + LOAD_TIMEOUTS_MS.initialize * 3);
    expect(vi.getTimerCount()).toBe(0);
    expect(s.sent("ping")).toEqual([]);
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test("after dispose the window listener is gone and no callback fires", () => {
    const s = setup();
    s.handle.dispose();
    s.ready();
    expect(s.frameWindow.postMessage).not.toHaveBeenCalled();
    s.handle.pushTraits({ data: [1] });
    s.handle.setScheme("dark");
    expect(s.opts.onError).not.toHaveBeenCalled();
  });

  test("dispose is safe when the frame is gone", () => {
    const s = setup();
    s.start();
    s.guest().onmessage = () => {
      throw new Error("frame gone");
    };
    expect(() => s.handle.dispose()).not.toThrow();
  });
});

describe("frame", () => {
  test("sandbox and src by user agent", () => {
    expect(FRAME_SANDBOX).toBe("allow-scripts");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
    expect(pluginFrameSrc()).toBe("bdobb-plugin://localhost/");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0)");
    expect(pluginFrameSrc()).toBe("http://bdobb-plugin.localhost/");
  });
});
