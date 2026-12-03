// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, test, vi } from "vitest";

const ticket = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../dataClient", async (actual) => ({ ...(await actual<object>()), ticketedWsUrl: (b: unknown, u: string) => ticket.fn(b, u) }));

import type { BackendConfig, WidgetDef } from "../types";
import { COMMAND_TIMEOUT_MS } from "./limits";
import { createStreamResolver } from "./streamResolver";

const cardB = { id: "card", baseUrl: "https://card.example.com", authLocation: "header", headerName: "X-Key", headerValue: "SECRETKEY" } as unknown as BackendConfig;
const streamB = { id: "stream", baseUrl: "https://stream.example.com", authLocation: "header", headerName: "X-Key", headerValue: "SECRETKEY" } as unknown as BackendConfig;
const streamW = { id: "cs", backendId: "stream", wsEndpoint: "chart_stream_ws", chartStreamV1: true } as unknown as WidgetDef;

afterEach(() => {
  vi.useRealTimers();
  ticket.fn.mockReset();
});
const withTicket = () => ticket.fn.mockImplementation(async (_b: unknown, u: string) => `${u}${u.includes("?") ? "&" : "?"}ticket=T`);

describe("createStreamResolver", () => {
  test("chart-stream resolves to the online chartStreamV1 backend, ticketed", async () => {
    withTicket();
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => ({ backend: streamB, widget: streamW }) });
    const { url, twoWay } = await resolve("chart-stream", {});
    expect(twoWay).toBe(true);
    expect(url).toBe("wss://stream.example.com/chart_stream_ws?ticket=T");
  });
  test("chart-stream with no online backend is unavailable", async () => {
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
    await expect(resolve("chart-stream", {})).rejects.toMatchObject({ code: "unavailable" });
  });
  test("chart-stream whose widget has no socket path is unavailable", async () => {
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => ({ backend: streamB, widget: { ...streamW, wsEndpoint: undefined } }) });
    await expect(resolve("chart-stream", {})).rejects.toMatchObject({ code: "unavailable" });
  });
  test("study-series resolves on the card backend with only allow-listed params", async () => {
    withTicket();
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
    const { url, twoWay } = await resolve("study-series", { symbol: "AAPL", interval: "1m" });
    expect(twoWay).toBe(false);
    expect(url).toBe("wss://card.example.com/ta_series_ws?symbol=AAPL&interval=1m&ticket=T");
  });
  test("a query-placed credential rides the study-series URL", async () => {
    withTicket();
    const q = { ...cardB, baseUrl: "http://localhost:6900", authLocation: "query", headerName: "key", headerValue: "k1" } as unknown as BackendConfig;
    const { url } = await createStreamResolver({ cardBackend: () => q, findChartStreamBackend: () => undefined })("study-series", { symbol: "AAPL" });
    expect(url).toBe("ws://localhost:6900/ta_series_ws?symbol=AAPL&key=k1&ticket=T");
  });
  test("study-series rejects a parameter off the allow-list", async () => {
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
    await expect(resolve("study-series", { symbol: "AAPL", fresh: "1" })).rejects.toMatchObject({ code: "invalid_args" });
    await expect(resolve("study-series", { constructor: "x" })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("study-series with no card backend is unavailable", async () => {
    const resolve = createStreamResolver({ cardBackend: () => undefined, findChartStreamBackend: () => undefined });
    await expect(resolve("study-series", { symbol: "AAPL" })).rejects.toMatchObject({ code: "unavailable" });
  });
  test("an unknown stream name is out of scope", async () => {
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
    await expect(resolve("nope", {})).rejects.toMatchObject({ code: "out_of_scope" });
  });
  test("a stalled ticket mint gives up before the command deadline, without leaking the URL or credential", async () => {
    vi.useFakeTimers();
    ticket.fn.mockImplementation(() => new Promise(() => {}));
    const resolve = createStreamResolver({ cardBackend: () => cardB, findChartStreamBackend: () => undefined });
    const outcome = resolve("study-series", { symbol: "AAPL" }).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS - 1);
    const err = (await outcome) as Error & { code: string };
    expect(err.code).toBe("unavailable");
    expect(err.message).not.toMatch(/example\.com|SECRETKEY|ticket|ws/i);
  });
});
