# Plugin Stream Relay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an installed, sandboxed widget receive live candle and study streams through a general host-owned relay, so a dashboard Art's Charts card ticks live instead of polling once a minute.

**Architecture:** The host (bdobb) owns the WebSockets. A widget names one of a fixed list of streams; the host resolves the address, attaches the ticket/credential, relays each text frame into the frame as an `event` message (already raised as `msg:custom` by the shell), and batches delivery to one post per animation frame per card. The widget (Art's Charts) feeds those frames into the chart-stream and study readers it already has, behind a WebSocket-shaped seam, and falls back to polling when the host offers no relay. The gateway's shared socket cap rises to fit eight live cards.

**Tech Stack:** Host — Tauri/React/TypeScript, Vitest, pnpm. Widget — React/TypeScript, Vitest, pnpm, a Vite plugin bundle. Gateway — Node.js ESM, `node --test`.

**Spec:** `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts/docs/superpowers/specs/2026-12-03-plugin-stream-relay-design.md`

## Global Constraints

- Three repos; no file crosses between them. Every task names its repo and uses absolute paths.
  - Host (BDOBB): `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`, branch `claude/main-arts-charts-widget`. Tests `pnpm exec vitest run <path>`; typecheck `pnpm typecheck`.
  - Widget (Art's Charts): `/Users/artcashin/Developer/arts-charts-optional-plugin`, branch `codex/optional-arts-charts-plugin`. Tests `pnpm --dir client test <path>`; typecheck `pnpm --dir client typecheck`; bundle `pnpm --dir client build:plugin`.
  - Backend (gateway): worktree `/Users/artcashin/Developer/openbq-docker-main-chart-perf`, branch `claude/main-chart-stream-perf`. Tests `node --test funnel-gateway/<file>.test.mjs` (run from the repo root).
- Licence headers per repo, matching each file's existing neighbours: host files `SPDX-License-Identifier: AGPL-3.0-only` (Copyright 2026 SecretoftheUniverse.com LLC); widget files `SPDX-License-Identifier: BUSL-1.1` (Copyright 2026 SecretoftheUniverse.com LLC); gateway files keep their own existing header style.
- One commit per task. Commit messages end with: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Never push, tag or publish.
- The frame's sandbox and CSP are unchanged. `shell.js` is NOT modified (its `case "event"` already raises `msg:custom`).
- No address, ticket or credential ever reaches a frame. The host resolves addresses and attaches tickets/credentials exactly as `ticketedWsUrl` does today, on every connect.
- A 1.1.0 ZIP must keep working on the new host; the new 1.2.0 ZIP must poll on an older host.
- Named streams, fixed in the host (the host never names a plugin):
  - `chart-stream` → path `chart_stream_ws` on the first **online** backend whose catalogue advertises `chartStreamV1` (the same backend Live Charts uses). Two-way.
  - `study-series` → path `ta_series_ws` on the **card's own** backend; query parameters restricted to the `ta_snapshot` read allow-list (`symbol, interval, source, macro, indicators, anchor, start, end, provider, basis, session, warmup` — i.e. the gateway's `ta_snapshot` keys, which already exclude `fresh`). One-way (server pushes; the widget sends nothing).
- Bounds: at most 2 open streams per card; one frame may be up to 8 MiB (the gateway's own cap — not enforced by the relay); a stream closes when its frame is unmounted, its socket errors/closes, or more than 16 MiB is queued and undelivered. Control frames: at most 64 KiB and at most 10 per second per stream; the only allowed chart-stream v1 control `type`s are `subscribe`, `resume`, `ack`, `unsubscribe`, `pong`.
- Refusal codes (reuse `CommandError`): no permission → `not_granted`; unknown stream / parameter off the allow-list / a third stream / send on a one-way stream → `invalid_args` or `out_of_scope`; no suitable backend → `unavailable`.
- Delivery event content (one per relayed frame): `{ stream, type: "open" | "message" | "close", data?, code?, reason? }`, where `stream` carries the id returned by `open`, `data` is the server's text frame verbatim (a string) on `message`, and `code`/`reason` accompany `close`. Text frames only.
- Gateway: `maxSockets` default rises 4 → 24 (ceiling 32 unchanged); a settings file that already sets `maxSockets` keeps its value. live-grid's own cap of 64 chart-stream connections is unchanged.
- Widget package → 1.2.0; the dashboard widget gains permission `core:backend:stream`, shown at install as "receives live data".

## Review Focus

- **Relay advertised but no chart-stream backend online.** The new host advertises the relay statically; if no backend serves `chartStreamV1`, `chart-stream` open returns `unavailable` and the candle reader retries forever with nothing drawn, because a card does not switch to polling mid-life. A reasonable person expects a visible note rather than a blank chart. → Task 5 (renderer): the accepted-candle reader surfaces its existing `error`/note when the socket never opens; test that an `unavailable` open leaves a readable note, not a silent blank.
- **Candles and studies disagree because they come from two backends.** Studies are computed by the chart server over live-grid tick history; candles come from the kdb accepted-candle stream. A study frame for a different symbol/interval must not be spliced onto the current candles. → Task 5 test: `useStudySeries` ignores/repaints a `series` frame whose plotted identity differs from the current view (behaviour already in `plotted`); assert the study line tracks the candle's symbol.
- **A third stream, or re-open after the 2-per-card bound.** A frame that opens a third stream, or re-opens without closing, must get a clean refusal and leak no socket. → Task 2 bound test.
- **Malformed / oversized / disallowed control frame, or any send on the one-way study stream.** Must refuse and close that stream, leaving no half-open socket. → Task 2 tests (size, rate, `type` allow-list, send-on-one-way).
- **Reconnect storm at the socket cap.** Eight cards drop together and the readers retry with backoff while the gateway sits at its cap; the 25th socket must be refused cleanly and cards must recover as slots free. → Task 6 (default is 24, over-cap refusal) and Task 7 (live stack).

---

### Task 1: Host — stream permission, command surface, and frame-event delivery

**Repo:** Host — `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/lib/plugins/commands.ts` (add the three stream commands and the `StreamRelay` seam on `CommandContext`)
- Modify: `src/lib/plugins/host.ts` (add `sendEvent` to `PluginHostHandle`)
- Test: `src/lib/plugins/commands.test.ts`, `src/lib/plugins/host.test.ts`

**Interfaces:**
- Produces:
  - `export interface StreamRelay { open(args: { stream: unknown; params?: unknown }): Promise<{ id: string }>; send(args: { id: unknown; text: unknown }): void; close(args: { id: unknown }): void; dispose(): void }` (all throw `CommandError` on refusal) — in `commands.ts`.
  - `CommandContext` gains `streams?: StreamRelay`.
  - `PluginHostHandle` gains `sendEvent(content: unknown): void` — posts `{ t: "event", content }` to the frame only while `running` (no-op otherwise).
- Consumes: existing `CommandError`, `dispatchCommand`, `startPluginHost` internals (`post`, `running`).

- [ ] **Step 1: Write the failing tests** in `commands.test.ts`

```ts
// Permission gate: the three commands need core:backend:stream.
test("stream open without the permission is not_granted", async () => {
  await expect(dispatchCommand(ctxNoStreamPerm, "core:backend:stream:open", { stream: "chart-stream" }))
    .rejects.toMatchObject({ code: "not_granted" });
});
// With the permission but no relay wired: unavailable.
test("stream open with no relay is unavailable", async () => {
  await expect(dispatchCommand(ctxGrantedNoRelay, "core:backend:stream:open", { stream: "chart-stream" }))
    .rejects.toMatchObject({ code: "unavailable" });
});
// Routing: open/send/close reach the relay unchanged.
test("stream commands route to ctx.streams", async () => {
  const relay = fakeRelay(); // records calls, open resolves { id: "s1" }
  const ctx = { ...ctxGranted, streams: relay };
  expect(await dispatchCommand(ctx, "core:backend:stream:open", { stream: "chart-stream" })).toEqual({ value: { id: "s1" } });
  await dispatchCommand(ctx, "core:backend:stream:send", { id: "s1", text: "{}" });
  await dispatchCommand(ctx, "core:backend:stream:close", { id: "s1" });
  expect(relay.calls).toEqual(["open", "send", "close"]);
});
```

And in `host.test.ts`:

```ts
test("sendEvent posts an event message once the frame is running", () => {
  // drive a host to the running state (as existing host.test.ts helpers do), then:
  handle.sendEvent([{ stream: "s1", type: "open" }]);
  expect(lastPosted).toEqual({ t: "event", content: [{ stream: "s1", type: "open" }] });
});
test("sendEvent before running is dropped", () => { /* assert nothing posted */ });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm exec vitest run src/lib/plugins/commands.test.ts src/lib/plugins/host.test.ts`
Expected: FAIL (commands unknown / `sendEvent` not a function).

- [ ] **Step 3: Add the stream commands and the `streams` seam in `commands.ts`**

Add to `IMPLEMENTED`: `"core:backend:stream:open" | "core:backend:stream:send" | "core:backend:stream:close"` all needing `"core:backend:stream"`. Add `streams?: StreamRelay` to `CommandContext`. In `run()`, add three cases that, when `ctx.streams` is absent, `fail("unavailable", …)`, else return `{ value: await ctx.streams.open(args) }` / call `send` / `close` and return `{ value: {} }`. Argument-shape and allow-list validation belong to the relay (Task 2), reached through this seam. Export `StreamRelay`.

- [ ] **Step 4: Add `sendEvent` in `host.ts`**

Add `sendEvent(content)` to the returned `PluginHostHandle`: `if (ended || !running) return; post({ t: "event", content });`. Add it to the `PluginHostHandle` type.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm exec vitest run src/lib/plugins/commands.test.ts src/lib/plugins/host.test.ts` then `pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/plugins/commands.ts src/lib/plugins/host.ts src/lib/plugins/commands.test.ts src/lib/plugins/host.test.ts
git commit -m "feat(plugins): stream command surface and frame-event delivery"
```

---

### Task 2: Host — the stream relay (socket ownership, bounds, batching)

**Repo:** Host — `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Create: `src/lib/plugins/streams.ts`
- Test: `src/lib/plugins/streams.test.ts`

**Interfaces:**
- Consumes: `StreamRelay`, `CommandError` (from `commands.ts`/`protocol.ts`).
- Produces:
  - `export type StreamEvent = { stream: string; type: "open" | "message" | "close"; data?: string; code?: number; reason?: string }`
  - `export type ResolvedStream = { url: string; twoWay: boolean }`
  - `export type StreamResolver = (name: string, params: Record<string, string>) => Promise<ResolvedStream>` (throws `CommandError("unavailable" | "invalid_args", …)`)
  - `export class StreamRelayImpl implements StreamRelay` with constructor options `{ resolve: StreamResolver; emit: (events: StreamEvent[]) => void; makeSocket?: (url: string) => WebSocket; schedule?: (cb: () => void) => void; now?: () => number }`. Defaults: `makeSocket = (u) => new WebSocket(u)`; `schedule = requestAnimationFrame`; `now = () => Date.now()`.
  - `export const STREAM_NAMES = ["chart-stream", "study-series"] as const` and an internal table mapping each to `{ twoWay }` plus the chart-stream control allow-list `CHART_CONTROLS = new Set(["subscribe","resume","ack","unsubscribe","pong"])`.
  - `export const MAX_STREAMS_PER_CARD = 2`, `MAX_QUEUED_BYTES = 16 * 1024 * 1024`, `MAX_CONTROL_BYTES = 64 * 1024`, `MAX_CONTROLS_PER_SECOND = 10`.

- [ ] **Step 1: Write the failing tests** in `streams.test.ts`

Use a fake `makeSocket` returning a controllable socket (set `readyState`, fire `onopen/onmessage/onclose/onerror`, record `send`/`close`), a synchronous `schedule = (cb) => cb()`, and an injectable `now`.

```ts
test("open rejects an unknown stream name", async () => {
  await expect(relay.open({ stream: "nope" })).rejects.toMatchObject({ code: "out_of_scope" });
});
test("open rejects a third stream", async () => {
  await relay.open({ stream: "chart-stream" }); await relay.open({ stream: "study-series" });
  await expect(relay.open({ stream: "chart-stream" })).rejects.toMatchObject({ code: "invalid_args" });
});
test("open relays socket open/message/close as events carrying the id", async () => {
  const { id } = await relay.open({ stream: "chart-stream" });
  socket.fireOpen(); socket.fireMessage("hello"); socket.fireClose(1000, "bye");
  expect(emitted).toEqual([
    [{ stream: id, type: "open" }],
    [{ stream: id, type: "message", data: "hello" }],
    [{ stream: id, type: "close", code: 1000, reason: "bye" }],
  ]);
});
test("send on a one-way stream is refused", async () => {
  const { id } = await relay.open({ stream: "study-series" });
  expect(() => relay.send({ id, text: "{}" })).toThrow(/out_of_scope/);
});
test("a disallowed control type is dropped and closes the stream", async () => {
  const { id } = await relay.open({ stream: "chart-stream" });
  expect(() => relay.send({ id, text: JSON.stringify({ type: "evil" }) })).toThrow(/out_of_scope|invalid_args/);
  expect(socket.closed).toBe(true);
});
test("a control over 64 KiB closes the stream", /* 65 KiB text → throw + socket.closed */);
test("more than 10 controls in a second closes the stream", /* 11th send in <1s → throw + closed */);
test("messages batch to one emit per scheduled frame, in order", /* schedule deferred: two fireMessage → one emit of two events */);
test("queue over 16 MiB closes with a reason", /* fire frames summing >16 MiB before flush → close event with reason */);
test("the ticketed url is never present in any event", /* resolve returns url with ?ticket=SECRET; assert no emitted event stringifies to contain SECRET */);
test("dispose closes every open socket", /* open two; dispose(); both socket.closed */);
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm exec vitest run src/lib/plugins/streams.test.ts`
Expected: FAIL (`streams.ts` not found).

- [ ] **Step 3: Implement `StreamRelayImpl` in `streams.ts`**

`open`: validate `stream` is in `STREAM_NAMES` (else `out_of_scope`) and `params` is a string-record or absent (else `invalid_args`); enforce `MAX_STREAMS_PER_CARD` (else `invalid_args`); `await resolve(name, params)` for `{ url, twoWay }`; allocate a short id (`s${++counter}`); `makeSocket(url)`; wire `onopen/onmessage/onclose/onerror` to enqueue `StreamEvent`s (the message `data` is `String(ev.data)`); return `{ id }`. `send`: look up by id (missing → `invalid_args`); require `twoWay` (else `out_of_scope`); enforce `MAX_CONTROL_BYTES`, the `MAX_CONTROLS_PER_SECOND` sliding window, and `JSON.parse(text).type ∈ CHART_CONTROLS` — any violation closes the stream (socket `close` + a `close` event + forget the id) and throws. `close`/`dispose`: close the socket(s), forget ids. Delivery: push events to a per-relay queue, track queued bytes (`data.length` is adequate), `schedule` one flush that `emit`s the whole queue in order and clears it; when queued bytes exceed `MAX_QUEUED_BYTES`, close that stream with a `close` event carrying a reason. The relay never auto-reconnects.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm exec vitest run src/lib/plugins/streams.test.ts` then `pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plugins/streams.ts src/lib/plugins/streams.test.ts
git commit -m "feat(plugins): host-owned stream relay with bounds and batched delivery"
```

---

### Task 3: Host — capability advertisement and renderer wiring

**Repo:** Host — `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts`

**Files:**
- Modify: `src/lib/plugins/commands.ts` (`capabilitiesTrait`)
- Create: `src/lib/plugins/streamResolver.ts` (the `StreamResolver` that reads the stores)
- Modify: `src/components/renderers/PluginRenderer.tsx` (build the resolver, create the relay, inject `streams`, batch `emit` through `handle.sendEvent`, dispose on unmount)
- Test: `src/lib/plugins/commands.test.ts`, `src/lib/plugins/streamResolver.test.ts`

**Interfaces:**
- Consumes: `StreamRelayImpl`, `StreamResolver`, `ResolvedStream`, `StreamEvent` (Task 2); `buildWidgetWsUrl`, `ticketedWsUrl`, `applyAuthQuery` (`src/lib/dataClient.ts`); `useWidgetRegistryStore` (`src/stores/widgetRegistryStore.ts`), `useBackendsStore` (`src/stores/backendsStore.ts`).
- Produces:
  - `capabilitiesTrait(permissions)` additionally appends `"stream:chart-stream"` and `"stream:study-series"` (sorted into the result) **iff** `permissions` includes `"core:backend:stream"`. The return type stays `string[]`.
  - `export function createStreamResolver(deps: { cardBackend: () => BackendConfig | undefined; findChartStreamBackend: () => { backend: BackendConfig; widget: WidgetDef } | undefined }): StreamResolver`.

- [ ] **Step 1: Write the failing tests**

In `commands.test.ts`:

```ts
test("capabilitiesTrait advertises the streams only when the permission is granted", () => {
  expect(capabilitiesTrait(["core:backend:call"])).not.toContain("stream:chart-stream");
  const caps = capabilitiesTrait(["core:backend:call", "core:backend:stream"]);
  expect(caps).toEqual(expect.arrayContaining(["stream:chart-stream", "stream:study-series", "core:backend:stream"]));
});
```

In `streamResolver.test.ts`:

```ts
test("chart-stream resolves to the online chartStreamV1 backend, ticketed", async () => {
  const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => ({ backend: streamB, widget: streamW }) });
  const { url, twoWay } = await resolve("chart-stream", {});
  expect(twoWay).toBe(true);
  expect(url).toContain("chart_stream_ws"); // ticket attached by ticketedWsUrl stub
});
test("chart-stream with no online backend is unavailable", async () => {
  const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
  await expect(resolve("chart-stream", {})).rejects.toMatchObject({ code: "unavailable" });
});
test("study-series resolves on the card backend with only allow-listed params", async () => {
  const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
  const { url, twoWay } = await resolve("study-series", { symbol: "AAPL", interval: "1m" });
  expect(twoWay).toBe(false);
  expect(url).toContain("ta_series_ws"); expect(url).toContain("symbol=AAPL");
});
test("study-series rejects a parameter off the allow-list", async () => {
  await expect(resolve("study-series", { symbol: "AAPL", fresh: "1" })).rejects.toMatchObject({ code: "invalid_args" });
});
test("study-series with no card backend is unavailable", /* cardBackend() undefined → unavailable */);
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm exec vitest run src/lib/plugins/commands.test.ts src/lib/plugins/streamResolver.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `capabilitiesTrait` change and `createStreamResolver`**

`capabilitiesTrait`: after the existing `Set`/`filter`, append the two `stream:*` tokens when `core:backend:stream` is present, then sort. `createStreamResolver`: for `"chart-stream"`, read `findChartStreamBackend()` (throw `unavailable` if absent), `buildWidgetWsUrl(backend, widget)` (throw `unavailable` if null), `ticketedWsUrl(backend, url)`, return `{ url, twoWay: true }` (params ignored — the view goes in the subscribe frame). For `"study-series"`, read `cardBackend()` (throw `unavailable` if absent), reject any key not in the `ta_snapshot` allow-list (`invalid_args`), assemble the `ta_series_ws` ws URL directly (join `backend.baseUrl` + `ta_series_ws`, swap scheme to `ws`/`wss`, set each allow-listed param, `applyAuthQuery`), `ticketedWsUrl`, return `{ url, twoWay: false }`.

- [ ] **Step 4: Wire the relay into `PluginRenderer.tsx`**

In the host-start `useLayoutEffect`, after `startPluginHost` returns `handle`, build `findChartStreamBackend` from the stores (`useWidgetRegistryStore.getState().widgets.find(w => w.chartStreamV1 && w.wsEndpoint)` cross-referenced with `useBackendsStore.getState()` for a backend whose `statuses[id] === "online"`), build the resolver with `cardBackend: () => latest.current.backend`, create `new StreamRelayImpl({ resolve, emit: (events) => handle.sendEvent(events) })`, set it on the `commands` context (`commands.streams = relay`), and in the effect's cleanup call `relay.dispose()` before/with `handle.dispose()`. No new render output. (`commands` is the object already passed to `dispatchCommand` via `onInvoke`.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm exec vitest run src/lib/plugins/ src/components/renderers/PluginRenderer*` then `pnpm typecheck`
Expected: PASS (existing PluginRenderer tests still green).

- [ ] **Step 6: Commit**

```bash
git add src/lib/plugins/commands.ts src/lib/plugins/streamResolver.ts src/lib/plugins/streamResolver.test.ts src/lib/plugins/commands.test.ts src/components/renderers/PluginRenderer.tsx
git commit -m "feat(plugins): advertise the relay and own its sockets per card"
```

---

### Task 4: Widget — socket-shaped transport over the commands and `msg:custom`

**Repo:** Widget — `/Users/artcashin/Developer/arts-charts-optional-plugin`

**Files:**
- Modify: `client/src/host/index.ts` (add the `createStreamSocket` seam and the `StreamSocket` type)
- Create: `client/plugin/streamSocket.ts` (the `PluginStreamSocket` manager, backed by `invoke` + `msg:custom`)
- Modify: `client/plugin/entry.tsx` (build `createStreamSocket` from the model, provide `chartStreamUrl`)
- Test: `client/plugin/streamSocket.test.tsx`

**Interfaces:**
- Produces (in `host/index.ts`):
  - `export type StreamSocket = { readyState: number; bufferedAmount: number; send(data: string): void; close(): void; onopen: (() => void) | null; onmessage: ((ev: { data: string }) => void) | null; onclose: ((ev: { code?: number; reason?: string }) => void) | null; onerror: (() => void) | null }`
  - `ArtsChartsHost` gains optional `createStreamSocket?: (url: string) => StreamSocket`. Its "url" is a stream name, optionally with a query string (`study-series?symbol=…&interval=…`).
- Produces (in `streamSocket.ts`):
  - `export function makeStreamSockets(deps: { invoke: (command: string, args: object, options?: { signal?: AbortSignal }) => Promise<[unknown, unknown]>; onCustom: (cb: (content: unknown) => void) => () => void }): { create: (url: string) => StreamSocket; dispose: () => void }` — one manager per card: routes batched `StreamEvent[]` from `msg:custom` to the matching socket by `event.stream` (the id).
- Consumes: the host commands `core:backend:stream:open` (→ `{ id }`), `:send`, `:close`.

- [ ] **Step 1: Write the failing tests** in `streamSocket.test.tsx`

```tsx
test("create opens the stream and fires onopen on the open event", async () => {
  const invoke = fakeInvoke({ "core:backend:stream:open": { id: "s1" } });
  const { create } = makeStreamSockets({ invoke, onCustom });
  const ws = create("chart-stream"); const opened = vi.fn(); ws.onopen = opened;
  await flush(); // open resolves
  emitCustom([{ stream: "s1", type: "open" }]);
  expect(opened).toHaveBeenCalled();
  expect(invoke.calls[0]).toEqual(["core:backend:stream:open", { stream: "chart-stream", params: undefined }]);
});
test("a message event fires onmessage with the raw string", /* emit {stream:s1,type:message,data:"{}"} → onmessage({data:"{}"}) */);
test("a batch of events dispatches in order to the right sockets", /* two ids, interleaved batch */);
test("send routes to core:backend:stream:send with the id", /* ws.send("{}") → invoke :send {id:"s1",text:"{}"} */);
test("close routes to core:backend:stream:close and a close event fires onclose", /* code/reason surfaced */);
test("study-series url carries its params to open", /* create("study-series?symbol=AAPL&interval=1m") → open {stream:"study-series", params:{symbol:"AAPL",interval:"1m"}} */);
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --dir client test client/plugin/streamSocket.test.tsx`
Expected: FAIL (`streamSocket.ts` not found).

- [ ] **Step 3: Implement `makeStreamSockets` and the host seam**

Parse the "url" into a stream name and params (split on the first `?`; `URLSearchParams` for the rest; `undefined` when empty). On `create`, synchronously return a `StreamSocket` (`readyState = 0` CONNECTING, `bufferedAmount = 0` — shortcut: the host owns real backpressure, add it only if a reader needs it); call `invoke("core:backend:stream:open", { stream, params })`, and on the resolved `{ id }` register the socket under the id. A single `onCustom` subscription iterates each `StreamEvent[]` batch and dispatches by `event.stream`: `open` → `readyState = 1`, `onopen()`; `message` → `onmessage({ data })`; `close` → `readyState = 3`, `onclose({ code, reason })` and forget the id. `send(data)` → `invoke(":send", { id, text: data })`. `close()` → `invoke(":close", { id })`. Events for an unknown id are dropped. Add `createStreamSocket?: (url: string) => StreamSocket` to `ArtsChartsHost`.

- [ ] **Step 4: Build the seam in `entry.tsx`**

In the dashboard-widget `render` branch, create one manager: `const sockets = makeStreamSockets({ invoke: command, onCustom: (cb) => { const h = (content) => cb(content); model.on("msg:custom", h); return () => model.off("msg:custom", h); } })`, and add to the `configureArtsCharts({ … })` object: `createStreamSocket: (url) => sockets.create(url)` and `chartStreamUrl: async () => "chart-stream"`. Dispose the manager in the render teardown. (`model.on/off` carry `msg:custom`; see `shell.js` `case "event"`.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm --dir client test client/plugin/streamSocket.test.tsx client/plugin/entry.test.tsx` then `pnpm --dir client typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add client/src/host/index.ts client/plugin/streamSocket.ts client/plugin/streamSocket.test.tsx client/plugin/entry.tsx
git commit -m "feat(plugin): socket-shaped stream transport over host commands"
```

---

### Task 5: Widget — readers and renderer use the relay, with manifest and version bumps

**Repo:** Widget — `/Users/artcashin/Developer/arts-charts-optional-plugin`

**Files:**
- Modify: `client/src/hooks/useAcceptedCandles.ts` (take its socket from `getHost().createStreamSocket`; skip URL/ticket checks on that path)
- Modify: `client/src/hooks/useReconnectingSocket.ts` (accept an optional `makeSocket` factory)
- Modify: `client/src/hooks/useStudySeries.ts` (open the study socket via the factory on the relay path)
- Modify: `client/src/components/renderers/ArtsChartsRenderer.tsx` (choose relay vs polling once at draw)
- Modify: `client/plugin/plugin.json` (dashboard widget gains `core:backend:stream`; `version` → `1.2.0`)
- Test: `client/src/hooks/useAcceptedCandles.test.tsx`, `client/src/hooks/useReconnectingSocket.test.ts`, `client/src/hooks/useStudySeries.test.tsx`, `client/src/components/renderers/ArtsChartsRenderer.test.tsx` (add if absent), `client/plugin/entry.test.tsx`

**Interfaces:**
- Consumes: `getHost().createStreamSocket` and `StreamSocket` (Task 4); the `capabilities` trait string list including `"stream:chart-stream"`/`"stream:study-series"` on the new host (Task 3).
- Produces: a `relay` predicate in the renderer — `capabilities.includes("stream:chart-stream") && capabilities.includes("stream:study-series")` — that selects the candle and study source and does not change for the life of the card.

- [ ] **Step 1: Write the failing tests**

```tsx
// useAcceptedCandles: driven by the host socket factory, no real WebSocket, URL check skipped.
test("useAcceptedCandles drives from createStreamSocket when the host provides one", async () => {
  // host.createStreamSocket returns a controllable StreamSocket; chartStreamUrl returns "chart-stream".
  // render with enabled:true; fire onopen + a snapshot/candles frame; assert candles appear and no new URL(...) throw.
});
// useReconnectingSocket: factory override.
test("useReconnectingSocket opens through makeSocket when given", () => {
  // pass { makeSocket }; assert makeSocket(url) was used, not globalThis.WebSocket.
});
// useStudySeries: study socket over the factory on the relay path (readSnapshot undefined).
test("useStudySeries opens the study socket via makeSocket and splices deltas", /* series then delta frames */);
// Renderer: relay path vs polling path.
test("renderer uses accepted candles + study socket when streams are advertised", /* capabilities include stream:*; assert createStreamSocket used, useSeriesBars/readStudySnapshot not polling */);
test("renderer polls when no relay is advertised", /* capabilities without stream:*; assert 60s poll path, createStreamSocket unused */);
// Manifest.
test("plugin.json: dashboard widget has core:backend:stream and version is 1.2.0", /* parse the JSON */);
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --dir client test client/src/hooks/useAcceptedCandles.test.tsx client/src/hooks/useReconnectingSocket.test.ts client/src/hooks/useStudySeries.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Thread the socket factory through the readers**

`useAcceptedCandles`: `const make = getHost().createStreamSocket; const ws = make ? make(url) : new globalThis.WebSocket(url);` and skip the `new URL(url)` protocol/credential guard when `make` is set (on that path `url` is the stream name from `chartStreamUrl`). `useReconnectingSocket`: add `makeSocket?: (url: string) => WebSocketLike` to its options, default `(u) => new globalThis.WebSocket(u)`, and use it at connect. `useStudySeries`/`useFeed`: when `getHost().createStreamSocket` exists and no `readSnapshot` is supplied, pass that factory as `makeSocket` to `useReconnectingSocket`.

- [ ] **Step 4: Choose relay vs polling in the renderer**

Compute `relay` once from the `capabilities` trait. Call both candle hooks unconditionally (hook rules), gating connection with `enabled`: `useAcceptedCandles({ backend, view, enabled: relay })` for the main series and `useSeriesBars({ …, enabled: !relay && … })`; select `candles` from the relay source when `relay`, else the polled source. For studies, when `relay` set `studyUrl = "study-series?" + <allow-listed params as a query string>` and pass `readSnapshot: undefined` to `useStudySeries`; else keep the existing `studyUrl` and `readSnapshot: getHost().readStudySnapshot`. Do not switch `relay` mid-life. On the relay path, when the accepted-candle reader reports its `error`/incomplete note (e.g. the socket never opens because `chart-stream` is `unavailable`), keep surfacing that note (Review Focus item 1).

- [ ] **Step 5: Bump the manifest**

In `client/plugin/plugin.json`: add `"core:backend:stream"` to the `arts_charts` widget's `permissions`; set top-level `"version"` to `"1.2.0"`. Leave the `arts_chart_snapshot` widget untouched.

- [ ] **Step 6: Run the tests and the bundle**

Run: `pnpm --dir client test client/src/hooks/ client/src/components/renderers/ArtsChartsRenderer.test.tsx client/plugin/entry.test.tsx` then `pnpm --dir client typecheck` then `pnpm --dir client build:plugin`
Expected: PASS; the bundle builds.

- [ ] **Step 7: Commit**

```bash
git add client/src/hooks/useAcceptedCandles.ts client/src/hooks/useReconnectingSocket.ts client/src/hooks/useStudySeries.ts client/src/components/renderers/ArtsChartsRenderer.tsx client/plugin/plugin.json client/src/hooks/*.test.tsx client/src/hooks/useReconnectingSocket.test.ts client/src/components/renderers/ArtsChartsRenderer.test.tsx
git commit -m "feat(plugin): stream live candles and studies when the host relays; poll otherwise"
```

---

### Task 6: Gateway — raise the shared socket cap and document it

**Repo:** Backend — `/Users/artcashin/Developer/openbq-docker-main-chart-perf`

**Files:**
- Modify: `funnel-gateway/config.mjs:72` (`settings.maxSockets ?? 4` → `?? 24`)
- Modify: `funnel-gateway/gateway.test.mjs` (the default-value assertion near line 165)
- Modify: `funnel-gateway/settings.example.json` (the `maxSockets` example)
- Modify: `funnel-gateway/README.md` (the `maxSockets` caps line, line ~82, and the settings section, line ~204)
- Test: `funnel-gateway/gateway.test.mjs`

**Interfaces:**
- Consumes: `validateConfig(settings, secrets)` and the `bounded(value, label)` guard (ceiling 32, unchanged).
- Produces: default `maxSockets` of 24.

- [ ] **Step 1: Update the failing assertion in `gateway.test.mjs`**

Change the default-tuple assertion from `[8, 4, null, null]` to `[8, 24, null, null]`. Keep the bounds assertion `[1, 32] → [1, 32]` unchanged (the over-cap refusal is already covered by the `maxSockets: 1` socket-slot tests — this plan does not open 24 live sockets).

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test funnel-gateway/gateway.test.mjs`
Expected: FAIL on the default-tuple assertion (`4 !== 24`).

- [ ] **Step 3: Raise the default in `config.mjs`**

`const maxSockets = bounded(settings.maxSockets ?? 24, "Max sockets");`

- [ ] **Step 4: Update `settings.example.json` and `README.md`**

`settings.example.json`: set `"maxSockets"` to `24`. `README.md`: in the caps line, change `maxSockets` `(4, ≤ 32, …)` to `(24, ≤ 32, …)`; add that a settings file that already sets `maxSockets` keeps its value, so a stack sized for the old default **must raise it** for eight live Art's Charts cards (8 × 2 streams + the quote grid + Live Charts + headroom), and that where `LIVE_GRID_CHART_STREAM` is off the framed widget polls (no chart-stream to relay). Note that the cap is gateway-wide (one count for every open socket), so two users with eight live cards each exceed 24 — out of scope here, but say so. Keep `maxConcurrent` and the 32 ceiling as written.

- [ ] **Step 5: Run the test to verify it passes**

Run: `node --test funnel-gateway/gateway.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add funnel-gateway/config.mjs funnel-gateway/gateway.test.mjs funnel-gateway/settings.example.json funnel-gateway/README.md
git commit -m "feat(gateway): raise default maxSockets to 24 for eight live cards"
```

---

### Task 7: Live-stack verification (manual harness — not automatable in unit tests)

**Repo:** Host — `/Users/artcashin/Developer/openbq-bdobb-main-arts-charts` (record the results under `docs/superpowers/` or the PR description; this task writes no production code).

This task **requires a running stack** (gateway + live-grid with `LIVE_GRID_CHART_STREAM` on, the chart server, and a desktop build of the host with the 1.2.0 widget installed and `core:backend:stream` granted). It cannot be exercised by Vitest or `node --test`. Perform each check and record the stated evidence.

- [ ] **Step 1: Confirm `LIVE_GRID_CHART_STREAM` in the shipped compose files**

Grep the stack's shipped `docker-compose*.yml` / profile env for `LIVE_GRID_CHART_STREAM`. Record, per shipped profile, whether it is on. Confirm the README line added in Task 6 (widget polls where it is off) matches what the shipped profiles actually set. **Evidence:** the file+line for each profile and its on/off value.

- [ ] **Step 2: Eight live cards tick without polling**

Open one dashboard with 8 Art's Charts cards on a stream-capable backend. **Evidence:** a screen capture showing all 8 last candles advancing; confirm in devtools/network that the per-minute `series`/`ta_snapshot` polls are absent on these cards and that WebSocket frames are flowing.

- [ ] **Step 3: Studies track the candle (the two-backend risk)**

On at least one card with a study (e.g. `sma`, `rsi`), confirm the last study point trails the last candle by no more than about a second. **Evidence:** timestamps of the last candle and the last study point, their delta, sampled a few times.

- [ ] **Step 4: CPU against the same dashboard polling**

Measure host CPU with the 8 cards on the relay, then with the same 8 cards polling (1.1.0 widget, or `core:backend:stream` withheld). **Evidence:** both CPU figures and the measurement window, plus the socket count observed at the gateway (should stay within `maxSockets`).

- [ ] **Step 5: iPad Origin confirmation (named, separately reportable)**

On the physical iPad build, confirm the gateway mints a ticket for the relay sockets under the Origins `tauri://localhost` / `http://tauri.localhost` (the same rule Live Charts already relies on) and that an iPad card ticks live. **Evidence:** pass/fail on the device, reported on its own line. If it fails, report that the widget polls on iPad and that the gateway Origin change is a separate decision (do not make it here).

- [ ] **Step 6: Record the results**

Collect Steps 1–5 into the PR description (or a short note under `docs/superpowers/`). No commit of production code in this task; if a results note is committed, end its message with the Co-Authored-By line.
