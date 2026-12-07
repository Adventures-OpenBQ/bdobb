// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Host half of the FINOS Workspace plugin protocol, ported from upstream host/PluginFrame.tsx (Apache-2.0)
// without React. The frame's origin is opaque ("null"), so the frame is identified only by event.source.
import {
  COMMAND_TIMEOUT_MS,
  GUEST_MESSAGE_RATE,
  LOAD_TIMEOUTS_MS,
  MAX_PENDING_COMMANDS,
  MISSED_PINGS,
  PING_INTERVAL_MS,
  RECOVERY_LIMIT,
  VIOLATION_LIMIT,
} from "./limits";
import {
  AFM_VERSION,
  CommandError,
  type GuestMessage,
  MAX_EXPORT_BYTES,
  MAX_GUEST_MESSAGE_BYTES,
  RUNTIME_VERSION,
  SHELL_PORT,
  SHELL_READY,
  approximateSize,
  checkGuestMessage,
} from "./protocol";

export type PluginHostOptions = {
  module: ArrayBuffer;
  styles: string[];
  initialTraits: Record<string, unknown>;
  writable: string[];
  permissions: string[];
  onInvoke(name: string, msg: unknown, buffers?: ArrayBuffer[]): Promise<{ value: unknown; buffers?: ArrayBuffer[] }>;
  onWrite(traits: Record<string, unknown>): Record<string, unknown>;
  onError(phase: string, message: string): void;
  onLoaded(exports: string[]): void;
  onLog(level: string, text: string): void;
  onCsp(directive: string, origin: string): void;
  timeouts?: { initialize: number; render: number };
  /** Navigate the frame to its page again. Given, a frame that stops answering is reloaded rather than ended. */
  reload?(): void;
};

export type ExportResult = { ok: boolean; value?: unknown; error?: { name: string; message: string } };

export type PluginHostHandle = {
  pushTraits(traits: Record<string, unknown>): void;
  setScheme(mode: "light" | "dark"): void;
  callExport(member: string, args: unknown[], timeoutMs: number): Promise<ExportResult>;
  /** Delivers `content` to the frame as an event; dropped unless the frame is running. */
  sendEvent(content: unknown): void;
  dispose(): void;
};

// Grace on host-side deadlines so the guest's own timeout message, which names the cause, arrives first.
const GRACE_MS = 2000;

export function startPluginHost(frameWindow: Window, opts: PluginHostOptions): PluginHostHandle {
  const timeouts = opts.timeouts ?? LOAD_TIMEOUTS_MS;
  const traits: Record<string, unknown> = { ...opts.initialTraits };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const pendingExports = new Map<number, { member: string; settle: (r: ExportResult) => void }>();
  const violations: number[] = [];
  const recoveries: number[] = [];
  let port: MessagePort | null = null;
  let ended = false;
  let loadSent = false;
  let running = false;
  let scheme: "light" | "dark" | null = null;
  let held: Record<string, unknown> | null = null;
  let tokens: number = GUEST_MESSAGE_RATE.burst;
  let refilled = Date.now();
  let missedPings = 0;
  let pingSeq = 0;
  let pendingCommands = 0;
  let nextExport = 1;
  let loadTimer: ReturnType<typeof setTimeout> | undefined;
  let helloTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;

  const post = (message: unknown, transfer: Transferable[] = []) => port?.postMessage(message, transfer);

  const after = (ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
    return timer;
  };
  const cancel = (timer: ReturnType<typeof setTimeout>) => {
    clearTimeout(timer);
    timers.delete(timer);
  };

  function dispose() {
    if (ended) return;
    ended = true;
    running = false;
    window.removeEventListener("message", onWindowMessage);
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    if (pingTimer) clearInterval(pingTimer);
    if (port) {
      try {
        post({ t: "dispose" });
      } catch {
        // the frame may already be gone
      }
      port.onmessage = null;
      port.close();
      port = null;
    }
    for (const { settle } of pendingExports.values())
      settle({ ok: false, error: { name: "unavailable", message: "the widget stopped" } });
    pendingExports.clear();
  }

  // A second ready is the frame's document reloaded (ON-10, ON-7 m3): its port went with the old document, so it
  // starts over -- a new port, the sandbox check, and a full load of what the host holds (onHello).
  function restart() {
    if (!port) return;
    port.onmessage = null;
    port.close();
    port = null;
    if (loadTimer) cancel(loadTimer);
    if (helloTimer) cancel(helloTimer);
    if (pingTimer) clearInterval(pingTimer);
    loadSent = false;
    running = false;
    held = null;
    missedPings = 0;
    for (const { settle } of pendingExports.values())
      settle({ ok: false, error: { name: "unavailable", message: "the widget reloaded" } });
    pendingExports.clear();
  }

  // The load deadline starts at hello, so a document that took the port and never said hello -- a first load or a
  // reload -- was never timed out (ON-12, ON-10 review m8). Every handover, and a host reload, waits this long.
  function awaitHello(phase: string, message: string) {
    if (helloTimer) cancel(helloTimer);
    helloTimer = after(timeouts.initialize + GRACE_MS, () => end(phase, message));
  }

  // A frame that stopped answering is reloaded by the host when it can (ON-12, run 4 W2): a reload the frame starts
  // itself comes from its opaque origin, which the web server's cross-site guard refuses, so the old document is
  // gone and no ready comes. The host's own navigation is same-origin and served; its ready re-handshakes as any
  // reload does, and counts toward the same violation limit.
  // Recoveries come ~20 s apart, which the violation limit never counts as too often, so they have their own cap: a
  // frame that goes silent after every load ends as not responding rather than reloading for good (ON-12 fix round 1).
  function recover() {
    const now = Date.now();
    while (recoveries.length && recoveries[0] <= now - RECOVERY_LIMIT.windowMs) recoveries.shift();
    if (recoveries.length >= RECOVERY_LIMIT.count) return end("runtime", "Not responding");
    recoveries.push(now);
    violation("the frame stopped responding");
    if (ended) return;
    restart();
    opts.reload!();
    awaitHello("runtime", "Not responding");
  }

  function end(phase: string, message: string) {
    if (ended) return;
    opts.onError(phase, message);
    dispose();
  }

  function violation(reason: string) {
    const now = Date.now();
    violations.push(now);
    while (violations[0] <= now - VIOLATION_LIMIT.windowMs) violations.shift();
    if (violations.length >= VIOLATION_LIMIT.count) end("runtime", reason);
  }

  function takeToken(): boolean {
    const now = Date.now();
    tokens = Math.min(GUEST_MESSAGE_RATE.burst, tokens + ((now - refilled) / 1000) * GUEST_MESSAGE_RATE.perSecond);
    refilled = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  }

  function onHello(message: Extract<GuestMessage, { t: "hello" }>) {
    if (loadSent) return;
    if (helloTimer) cancel(helloTimer);
    const failed = message.canary.filter((c) => !c.ok).map((c) => (c.detail ? `${c.name}: ${c.detail}` : c.name));
    let readable = false;
    try {
      readable = frameWindow.document != null;
    } catch {
      readable = false;
    }
    if (readable) failed.push("host-isolation");
    if (message.runtime !== RUNTIME_VERSION || message.afm !== AFM_VERSION) failed.push("runtime-version");
    if (failed.length || !message.canary.length) {
      end("load", `The plugin sandbox check failed: ${failed.join(", ") || "no checks reported"}`);
      return;
    }
    loadSent = true;
    // Every trait as the host holds it now, which is what the frame then holds; a copy of the module, since a
    // transferred buffer is gone and a reloaded frame needs it again (ON-10).
    const entry = opts.module.slice(0);
    held = null;
    post(
      {
        t: "load",
        entry,
        styles: opts.styles,
        state: { ...traits },
        writable: opts.writable,
        permissions: opts.permissions,
        timeouts: { initialize: timeouts.initialize, render: timeouts.render },
      },
      [entry],
    );
    loadTimer = after(timeouts.initialize + timeouts.render + GRACE_MS, () =>
      end("initialize", "The plugin did not finish loading in time"),
    );
  }

  function onLoaded(exports: string[]) {
    if (!loadSent || running) return;
    running = true;
    if (loadTimer) cancel(loadTimer);
    pingTimer = setInterval(() => {
      if (missedPings >= MISSED_PINGS) {
        if (opts.reload) recover();
        else end("runtime", "Not responding");
        return;
      }
      missedPings += 1;
      post({ t: "ping", seq: ++pingSeq });
    }, PING_INTERVAL_MS);
    opts.onLoaded(exports);
    if (held) post({ t: "push", traits: held });
    held = null;
  }

  function onWrite(written: Record<string, unknown>) {
    const echoed: Record<string, unknown> = {};
    const allowed: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(written)) {
      if (opts.writable.includes(name)) allowed[name] = value;
      else echoed[name] = traits[name];
    }
    if (Object.keys(allowed).length) {
      let accepted: Record<string, unknown>;
      try {
        accepted = opts.onWrite(allowed);
      } catch {
        accepted = {};
      }
      for (const name of Object.keys(allowed)) echoed[name] = name in accepted ? accepted[name] : traits[name];
    }
    Object.assign(traits, echoed);
    post({ t: "echo", traits: echoed });
  }

  async function onInvoke(message: Extract<GuestMessage, { t: "invoke" }>) {
    const { id } = message;
    // A result belongs to the document that asked: after a reload it is not posted to the new one.
    const from = port;
    const post = (reply: unknown, transfer: Transferable[] = []) => { if (port === from) from?.postMessage(reply, transfer); };
    if (pendingCommands >= MAX_PENDING_COMMANDS) {
      post({ t: "result", id, ok: false, error: { name: "rate_limited", message: "too many pending commands" } });
      return;
    }
    pendingCommands += 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        opts.onInvoke(message.name, message.msg, message.buffers),
        new Promise<never>((_, reject) => {
          timer = after(COMMAND_TIMEOUT_MS, () =>
            reject(new CommandError("timeout", `${message.name} did not answer in time`)),
          );
        }),
      ]);
      post({ t: "result", id, ok: true, ...result }, result.buffers ?? []);
    } catch (error) {
      const name = error instanceof CommandError ? error.code : "unavailable";
      const text = error instanceof Error ? error.message : String(error);
      post({ t: "result", id, ok: false, error: { name, message: text } });
    } finally {
      if (timer) cancel(timer);
      pendingCommands -= 1;
    }
  }

  function handle(message: GuestMessage) {
    switch (message.t) {
      case "hello":
        return onHello(message);
      case "loaded":
        return onLoaded(message.exports);
      case "error":
        return end(message.phase, message.message);
      case "write":
        return onWrite(message.traits);
      case "invoke":
        void onInvoke(message);
        return;
      case "export-result": {
        const pending = pendingExports.get(message.id);
        if (!pending) return;
        pendingExports.delete(message.id);
        pending.settle(
          message.ok ? { ok: true, value: message.value } : { ok: false, error: message.error ?? { name: "Error", message: "the export failed" } },
        );
        return;
      }
      case "pong":
        missedPings = 0;
        return;
      case "csp":
        return opts.onCsp(message.directive, message.origin);
      case "log":
        return opts.onLog(message.level, message.text);
      case "disposed":
        return;
    }
  }

  function onPortMessage(event: MessageEvent) {
    if (ended) return;
    if (!takeToken()) return violation("message rate exceeded");
    const data = event.data as { t?: unknown; id?: unknown } | null;
    const member =
      data?.t === "export-result" && typeof data.id === "number" ? pendingExports.get(data.id)?.member : undefined;
    const limit = member === "exportData" || member === "copilotRows" ? MAX_EXPORT_BYTES : MAX_GUEST_MESSAGE_BYTES;
    if (approximateSize(event.data, limit) > limit) return violation("message too large");
    const checked = checkGuestMessage(event.data);
    if (!checked.ok) return violation(`message not understood: ${checked.reason}`);
    handle(checked.msg);
  }

  // Only the frame's own window may hand over (again after a reload); parent-document events (e.g. the
  // securitypolicyviolation the frame's eval probe raises here) are never read.
  function onWindowMessage(event: MessageEvent) {
    if (event.source !== frameWindow || (event.data as { type?: unknown } | null)?.type !== SHELL_READY) return;
    if (port) {
      // Each re-handshake costs a port and a module copy: a frame that keeps reloading is ended like any misbehaviour.
      violation("the frame reloaded too often");
      if (ended) return;
      restart();
    }
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = onPortMessage;
    frameWindow.postMessage({ type: SHELL_PORT }, "*", [channel.port2]);
    awaitHello("load", "The plugin did not start in time");
    if (scheme) post({ t: "scheme", mode: scheme });
  }

  window.addEventListener("message", onWindowMessage);

  return {
    pushTraits(all) {
      if (ended) return;
      // Only what differs from what the frame holds, as upstream PluginFrame: a render for one trait must not
      // re-send another the frame has since written (ON-7 D8, a reverted interval).
      const next = Object.fromEntries(Object.entries(all).filter(([name, value]) =>
        value !== traits[name] && JSON.stringify(value ?? null) !== JSON.stringify(traits[name] ?? null)));
      if (!Object.keys(next).length) return;
      Object.assign(traits, next);
      if (running) post({ t: "push", traits: next });
      else held = { ...held, ...next };
    },
    setScheme(mode) {
      if (ended) return;
      scheme = mode;
      post({ t: "scheme", mode });
    },
    sendEvent(content) {
      if (ended || !running) return;
      post({ t: "event", content });
    },
    callExport(member, args, timeoutMs) {
      return new Promise((resolve) => {
        if (!running || !port) {
          resolve({ ok: false, error: { name: "unavailable", message: "the widget is not running" } });
          return;
        }
        const id = nextExport++;
        const timer = after(timeoutMs + GRACE_MS, () => {
          pendingExports.delete(id);
          resolve({ ok: false, error: { name: "timeout", message: `${member} did not answer in time` } });
        });
        pendingExports.set(id, {
          member,
          settle: (result) => {
            cancel(timer);
            resolve(result);
          },
        });
        post({ t: "call-export", id, member, args, timeout: timeoutMs });
      });
    },
    dispose,
  };
}
