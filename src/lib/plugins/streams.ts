// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// The host-side stream relay: the host owns each WebSocket and its credentials; the sandboxed frame only sees
// opaque ids and batched events. Every argument arrives from the guest, so each is validated here.
import type { StreamRelay } from "./commands";
import { CommandError } from "./protocol";

export type StreamEvent = { stream: string; type: "open" | "message" | "close"; data?: string; code?: number; reason?: string };
export type ResolvedStream = { url: string; twoWay: boolean };
/** Turns a stream name and its params into a socket address; throws CommandError("unavailable" | "invalid_args"). */
export type StreamResolver = (name: string, params: Record<string, string>) => Promise<ResolvedStream>;

export const STREAM_NAMES = ["chart-stream", "study-series"] as const;
const STREAMS: Record<(typeof STREAM_NAMES)[number], { twoWay: boolean }> = {
  "chart-stream": { twoWay: true },
  "study-series": { twoWay: false },
};
const CHART_CONTROLS = new Set(["subscribe", "resume", "ack", "unsubscribe", "pong"]);

export const MAX_STREAMS_PER_CARD = 2;
export const MAX_QUEUED_BYTES = 16 * 1024 * 1024;
export const MAX_CONTROL_BYTES = 64 * 1024;
export const MAX_CONTROLS_PER_SECOND = 10;

export type StreamRelayOptions = {
  resolve: StreamResolver;
  emit: (events: StreamEvent[]) => void;
  makeSocket?: (url: string) => WebSocket;
  schedule?: (cb: () => void) => void;
  now?: () => number;
};

type Live = { socket: WebSocket; twoWay: boolean; controlTimes: number[] };

const fail = (code: ConstructorParameters<typeof CommandError>[0], message: string): never => {
  throw new CommandError(code, message);
};

const isStringRecord = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

export class StreamRelayImpl implements StreamRelay {
  private readonly live = new Map<string, Live>();
  private pending = 0;
  private counter = 0;
  private disposed = false;
  private queue: StreamEvent[] = [];
  private queuedBytes = 0;
  private scheduled = false;
  private readonly makeSocket: (url: string) => WebSocket;
  private readonly schedule: (cb: () => void) => void;
  private readonly now: () => number;

  constructor(private readonly options: StreamRelayOptions) {
    this.makeSocket = options.makeSocket ?? ((u) => new WebSocket(u));
    this.schedule = options.schedule ?? ((cb) => void requestAnimationFrame(() => cb()));
    this.now = options.now ?? (() => Date.now());
  }

  async open(args: { stream: unknown; params?: unknown }): Promise<{ id: string }> {
    const { stream, params } = args;
    if (typeof stream !== "string" || !Object.hasOwn(STREAMS, stream)) return fail("out_of_scope", "Unknown stream");
    if (params !== undefined && !isStringRecord(params)) return fail("invalid_args", "Stream params are string values");
    if (this.disposed) return fail("unavailable", "Live streams are closed");
    // Opens still resolving count, so a burst of opens cannot pass the limit.
    if (this.live.size + this.pending >= MAX_STREAMS_PER_CARD) return fail("invalid_args", "Too many open streams");
    this.pending++;
    let resolved: ResolvedStream;
    try {
      resolved = await this.options.resolve(stream, params ?? {});
    } finally {
      this.pending--;
    }
    if (this.disposed) return fail("unavailable", "Live streams are closed");
    let socket: WebSocket;
    try {
      socket = this.makeSocket(resolved.url);
    } catch {
      return fail("unavailable", "The stream could not be opened");
    }
    const id = `s${++this.counter}`;
    this.live.set(id, { socket, twoWay: resolved.twoWay && STREAMS[stream as keyof typeof STREAMS].twoWay, controlTimes: [] });
    // Socket callbacks fire on later tasks, so no event can precede the open reply.
    socket.onopen = () => this.enqueue({ stream: id, type: "open" });
    socket.onmessage = (ev) => this.message(id, String(ev.data));
    socket.onclose = (ev) => this.finish(id, ev.code, ev.reason, false);
    socket.onerror = () => this.finish(id, 1006, "error", true);
    return { id };
  }

  send(args: { id: unknown; text: unknown }): void {
    const { id, text } = args;
    const entry = typeof id === "string" ? this.live.get(id) : undefined;
    if (!entry || typeof id !== "string") return fail("invalid_args", "Unknown stream");
    if (!entry.twoWay) return fail("out_of_scope", "This stream is read-only");
    if (typeof text !== "string") return fail("invalid_args", "Expected control text");
    const violation = this.violation(entry, text);
    if (violation) {
      this.finish(id, 1008, "policy violation", true);
      throw violation;
    }
    entry.socket.send(text);
  }

  close(args: { id: unknown }): void {
    const { id } = args;
    if (typeof id !== "string") return fail("invalid_args", "Expected a stream id");
    // Ids are never reused, so closing one the socket already closed is a harmless race, not an error.
    this.finish(id, 1000, "closed", true);
  }

  dispose(): void {
    this.disposed = true;
    for (const { socket } of this.live.values()) this.detach(socket, true);
    this.live.clear();
    this.queue = [];
    this.queuedBytes = 0;
  }

  private violation(entry: Live, text: string): CommandError | null {
    if (text.length > MAX_CONTROL_BYTES || new TextEncoder().encode(text).length > MAX_CONTROL_BYTES)
      return new CommandError("invalid_args", "Control message too large");
    const now = this.now();
    entry.controlTimes = entry.controlTimes.filter((t) => now - t < 1000);
    if (entry.controlTimes.length >= MAX_CONTROLS_PER_SECOND) return new CommandError("invalid_args", "Too many control messages");
    entry.controlTimes.push(now);
    let type: unknown;
    try {
      type = (JSON.parse(text) as { type?: unknown } | null)?.type;
    } catch {
      return new CommandError("invalid_args", "Control message is not JSON");
    }
    return typeof type === "string" && CHART_CONTROLS.has(type) ? null : new CommandError("out_of_scope", "Control type not allowed");
  }

  private message(id: string, data: string): void {
    if (this.queuedBytes + data.length > MAX_QUEUED_BYTES) return void this.finish(id, 1009, "backlog too large", true);
    this.enqueue({ stream: id, type: "message", data });
  }

  /** Forget the stream and tell the frame it closed; `closeSocket` is false when the socket itself reported the close. */
  private finish(id: string, code: number, reason: string, closeSocket: boolean): void {
    const entry = this.live.get(id);
    if (!entry) return;
    this.live.delete(id);
    this.detach(entry.socket, closeSocket);
    this.enqueue({ stream: id, type: "close", code, reason });
  }

  private detach(socket: WebSocket, closeSocket: boolean): void {
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    if (closeSocket) socket.close();
  }

  private enqueue(event: StreamEvent): void {
    if (this.disposed) return;
    this.queue.push(event);
    this.queuedBytes += event.data?.length ?? 0;
    if (this.scheduled) return;
    this.scheduled = true;
    this.schedule(() => {
      this.scheduled = false;
      const batch = this.queue;
      this.queue = [];
      this.queuedBytes = 0;
      if (batch.length && !this.disposed) this.options.emit(batch);
    });
  }
}
