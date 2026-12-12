// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// core:data:stream: the host-owned, receive-only WebSocket behind a widget's data.streamEndpoint. Ported from
// upstream frontend/src/plugins/stream.ts (Apache-2.0); the one change is that the address is resolved afresh on
// every (re)connect, because a socket ticket is single-use; and that messages are handed over at the next display
// refresh, not on a 100 ms timer: a chart draws once a refresh, so a bar that waits 100 ms is up to 100 ms late and
// the chart moves ten times a second at most. STREAM_BATCH_MS remains the longest a message waits where no refresh
// comes (a hidden window paints nothing, so its frame callback never runs).

export const STREAM_BATCH_MS = 100;
export const MAX_STREAM_BATCH = 200;
export const MAX_STREAM_MESSAGE_CHARS = 256_000;
export const STREAM_RETRY_MAX_MS = 15_000;

export type StreamState = "connecting" | "live" | "retrying" | "closed";

export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close: () => void;
}

export type SocketFactory = (url: string) => SocketLike;

export interface StreamHandlers {
  onMessages: (messages: unknown[]) => void;
  onState: (state: StreamState, retryInSeconds?: number) => void;
  socket?: SocketFactory;
}

export interface Stream {
  close: () => void;
  reconnect: () => void;
}

export function messageOf(data: unknown): { message: unknown } | null {
  if (typeof data !== "string" || data.length === 0 || data.length > MAX_STREAM_MESSAGE_CHARS) return null;
  try {
    return { message: JSON.parse(data) };
  } catch {
    return null;
  }
}

export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, STREAM_RETRY_MAX_MS);
}

/** `url` is asked once per connect; a rejection is retried like a drop. */
export function openStream(url: () => Promise<string>, handlers: StreamHandlers): Stream {
  const open: SocketFactory = handlers.socket ?? ((target) => new WebSocket(target) as unknown as SocketLike);
  let socket: SocketLike | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let stopped = false;
  let cycle = 0;
  let buffer: unknown[] = [];
  let frame: number | undefined;
  let fallback: ReturnType<typeof setTimeout> | undefined;

  function unschedule() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearTimeout(fallback);
    frame = undefined;
    fallback = undefined;
  }

  function flush() {
    unschedule();
    if (buffer.length === 0) return;
    const messages = buffer;
    buffer = [];
    handlers.onMessages(messages);
  }

  /** The first message of a batch asks for the next refresh, and for the timer in case none comes. */
  function schedule() {
    if (fallback !== undefined) return;
    if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(flush);
    fallback = setTimeout(flush, STREAM_BATCH_MS);
  }

  function release(current: SocketLike) {
    current.onopen = null;
    current.onmessage = null;
    current.onclose = null;
    current.onerror = null;
    current.close();
  }

  function retry() {
    const delay = retryDelay(attempt);
    attempt += 1;
    handlers.onState("retrying", Math.round(delay / 1000));
    retryTimer = setTimeout(connect, delay);
  }

  function connect() {
    clearTimeout(retryTimer);
    if (socket) release(socket);
    socket = null;
    if (stopped) return;
    const own = ++cycle;
    handlers.onState("connecting");
    url().then(
      (address) => {
        if (stopped || own !== cycle) return;
        let current: SocketLike;
        try {
          current = open(address);
        } catch {
          return retry();
        }
        socket = current;
        let ended = false;
        const end = () => {
          if (ended || stopped || socket !== current) return;
          ended = true;
          release(current);
          socket = null;
          retry();
        };
        current.onopen = () => {
          attempt = 0;
          handlers.onState("live");
        };
        current.onmessage = (event) => {
          const parsed = messageOf(event.data);
          if (!parsed) return;
          buffer.push(parsed.message);
          if (buffer.length >= MAX_STREAM_BATCH) flush();
          else schedule();
        };
        current.onclose = end;
        current.onerror = end;
      },
      () => {
        if (!stopped && own === cycle) retry();
      },
    );
  }

  connect();

  return {
    close() {
      stopped = true;
      unschedule();
      clearTimeout(retryTimer);
      if (socket) release(socket);
      socket = null;
      buffer = [];
      handlers.onState("closed");
    },
    reconnect() {
      if (stopped) return;
      attempt = 0;
      connect();
    },
  };
}
