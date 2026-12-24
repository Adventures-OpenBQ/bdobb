// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// core:data:stream: the host-owned, receive-only WebSocket behind a widget's data.streamEndpoint. Ported from
// upstream frontend/src/plugins/stream.ts (Apache-2.0); the one change is that the address is resolved afresh on
// every (re)connect, because a socket ticket is single-use; and that a message is not held for a 100 ms timer. The
// first message since the last display refresh is handed over at once, and those that follow it wait for the next
// refresh as one batch: a plugin that draws once a refresh then has a bar in the refresh after it arrived (holding it
// for the host's own refresh first would make that two), while a burst is still at most two hand-overs a refresh.
// STREAM_BATCH_MS remains the longest a message waits where no refresh comes (a hidden window paints nothing, so its
// frame callback never runs).
//
// onRefresh (not upstream's; BDOBB's own): a plugin's frame has another origin than this page, and WebKit gives such
// a frame about a third of its animation frames until the user has touched it (46 of 120 a second in the macOS
// app's web view). This page is given all of its own, so it says when its display refreshed: at each refresh from
// a message's arrival until STREAM_REFRESH_TAIL_MS after the last one, after that refresh's batch. A plugin that
// draws on it draws at the display's rate; one that ignores it is as it was. None is sent where no refresh comes.

export const STREAM_BATCH_MS = 100;
export const MAX_STREAM_BATCH = 200;
/** How long after a message the refreshes are still told: what the message changed may take a plugin several frames to draw. */
export const STREAM_REFRESH_TAIL_MS = 100;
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
  /** The display refreshed, and messages arrived within STREAM_REFRESH_TAIL_MS before it. */
  onRefresh?: () => void;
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

/** Calls `tell` at each refresh of this page's display from keep() until STREAM_REFRESH_TAIL_MS after the last keep(). */
export function refreshTeller(tell: () => void): { keep: () => void; stop: () => void } {
  let frame: number | undefined;
  let until = 0;
  const run = () => {
    frame = undefined;
    tell();
    if (performance.now() < until) frame = requestAnimationFrame(run);
  };
  return {
    keep() {
      if (typeof requestAnimationFrame !== "function") return;
      until = performance.now() + STREAM_REFRESH_TAIL_MS;
      frame ??= requestAnimationFrame(run);
    },
    stop() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      until = 0;
    },
  };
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

  function send() {
    if (buffer.length === 0) return;
    const messages = buffer;
    buffer = [];
    handlers.onMessages(messages);
  }

  /** The refresh (or, where none comes, the timer) after a hand-over: whatever arrived since goes as one batch. */
  function flush() {
    unschedule();
    send();
  }

  /** A hand-over asks for the next refresh, and for the timer in case none comes; until then messages wait. */
  function schedule() {
    if (fallback !== undefined) return;
    if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(flush);
    fallback = setTimeout(flush, STREAM_BATCH_MS);
  }

  /** A refresh while a plugin may still be drawing: its batch first, then the word that the display refreshed. */
  const refreshes = refreshTeller(() => {
    if (fallback !== undefined) flush();
    handlers.onRefresh?.();
  });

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
          // Nothing handed over since the last refresh: this one goes now. Otherwise it waits for the refresh.
          if (fallback === undefined || buffer.length >= MAX_STREAM_BATCH) send();
          schedule();
          if (handlers.onRefresh) refreshes.keep();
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
      refreshes.stop();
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
