// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// The native Day Chart: the KLineChart add-in's day_chart widget, fed by the card.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", async (orig) => ({ ...(await orig<object>()), isTauri: () => true }));
vi.mock("../../lib/dataClient", async (orig) => ({ ...await orig<typeof import("../../lib/dataClient")>(), fetchEndpoint: vi.fn() }));
const quoteFeed = vi.hoisted(() => ({ quotes: {} as Record<string, {price:number;change:number|null;change_percent:number|null;at:number}>, status: "connecting" }));
vi.mock("../../hooks/useDayQuotes", () => ({ useDayQuotes: () => quoteFeed }));
vi.mock("../../lib/mountDayChart", () => ({ mountDayChart: vi.fn() }));

import { DayChartRenderer } from "./DayChartRenderer";
import { fetchEndpoint } from "../../lib/dataClient";
import { mountDayChart, type DayChartBase, type DayChartWrites } from "../../lib/mountDayChart";
import { usePluginRegistryStore } from "../../lib/plugins/registry";
import type { InstalledPlugin } from "../../lib/plugins/manifest";
import type { BackendConfig } from "../../lib/types";

const backend = { id: "b", name: "b", baseUrl: "https://host/backend" } as BackendConfig;
const tile = (symbol: string) => ({ symbol, name: `${symbol} Company`, logo_path: null, session: { date: "2026-11-20", timezone: "America/New_York", label: "Regular session", status: "closed" },
  price: 102, change: 2, change_percent: 2, previous_close: 100, points: [{ time: "2026-11-20T14:30:00Z", value: 100 }], status: "ok", source: "eodhd" });
const kline: InstalledPlugin = {
  id: "bdobb-kline-charts", version: "0.3.0", name: "KLineChart charts", description: "", entry: { module: "entry.js", styles: ["entry.css"] },
  files: {}, digest: "d", csp: {},
  widgets: [
    { id: "live_chart_kline", name: "Live Chart (KLineChart)", description: "", handles: [{ type: "live_chart" }], permissions: [], params: [], grid: { w: 20, h: 12 } },
    { id: "day_chart_kline", name: "Day Chart (KLineChart)", description: "", handles: [{ type: "day_chart" }], params: [], grid: { w: 16, h: 7 },
      permissions: ["core:data:read", "core:data:stream", "core:params:write", "core:state:write"] },
  ],
};
const handle = { update: vi.fn(), quotes: vi.fn(), status: vi.fn(), scheme: vi.fn(), dispose: vi.fn() };
const mounted = () => {
  const call = vi.mocked(mountDayChart).mock.calls.at(-1)!;
  return { addIn: call[1], base: call[2], writes: call[3] as DayChartWrites };
};
const lastBase = () => handle.update.mock.lastCall![0] as DayChartBase;

beforeEach(() => {
  vi.mocked(fetchEndpoint).mockReset().mockImplementation(async (_b, _p, params) => ({ schema_version: 1, tiles: String(params.symbol).split(",").map(tile) }));
  vi.mocked(mountDayChart).mockReset().mockResolvedValue(handle);
  for (const fn of Object.values(handle)) fn.mockReset();
  quoteFeed.quotes = {}; quoteFeed.status = "connecting";
  usePluginRegistryStore.getState().setInstalled([]);
});
afterEach(() => usePluginRegistryStore.getState().setInstalled([]));

it("asks for the KLineChart add-in and fetches nothing without it", async () => {
  render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL,MSFT" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Install the KLineChart add-in (bdobb-kline-charts, from charting-plugins) in Settings → Plugins to draw this chart.");
  await act(async () => {});
  expect(fetchEndpoint).not.toHaveBeenCalled();
  expect(mountDayChart).not.toHaveBeenCalled();
});

it("draws with the add-in's day_chart widget, fetching only the tiles it says are visible", async () => {
  usePluginRegistryStore.getState().setInstalled([kline]);
  render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL,MSFT", scale: "percent" }} config={{ upColor: "#0f0" }}
    onSelectSymbol={vi.fn()} onReorder={vi.fn()} />);
  await waitFor(() => expect(mountDayChart).toHaveBeenCalledTimes(1));
  const { addIn, base, writes } = mounted();
  expect(addIn).toMatchObject({ plugin: { id: "bdobb-kline-charts" }, widget: { id: "day_chart_kline" } });
  expect(base).toMatchObject({ data: { schema_version: 1, tiles: [], logos: {} }, params: { symbol: "AAPL,MSFT", scale: "percent" },
    config: { upColor: "#0f0" }, state: { visible: [] }, theme: { mode: expect.any(String) } });
  expect(fetchEndpoint).not.toHaveBeenCalled();
  act(() => { expect(writes.state({ visible: ["MSFT"] })).toBe(true); });
  await waitFor(() => expect(lastBase().data).toMatchObject({ tiles: [{ symbol: "MSFT" }] }));
  expect(vi.mocked(fetchEndpoint).mock.calls[0][2]).toEqual({ symbol: "MSFT" });
  expect(lastBase().state).toEqual({ visible: ["MSFT"] });
  expect(writes.state({ visible: ["NOPE"] })).toBe(false);
  expect(writes.state("bad")).toBe(false);
  expect(handle.status).toHaveBeenCalledWith("connecting");
  expect(mountDayChart).toHaveBeenCalledTimes(1);
});

it("takes select and reorder writes from the add-in, checked against the watchlist", async () => {
  usePluginRegistryStore.getState().setInstalled([kline]);
  const onSelectSymbol = vi.fn(), onReorder = vi.fn();
  render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL,MSFT" }} onSelectSymbol={onSelectSymbol} onReorder={onReorder} />);
  await waitFor(() => expect(mountDayChart).toHaveBeenCalled());
  const { writes } = mounted();
  expect(writes.param("selected_symbol", "MSFT")).toBe(true);
  expect(onSelectSymbol).toHaveBeenCalledWith("MSFT");
  expect(writes.param("selected_symbol", "TSLA")).toBe(false);
  expect(writes.param("symbol", "MSFT,AAPL")).toBe(true);
  expect(onReorder).toHaveBeenCalledWith("MSFT,AAPL");
  expect(writes.param("symbol", "MSFT,TSLA")).toBe(false);
  expect(writes.param("rows", "2")).toBe(false);
  expect(onReorder).toHaveBeenCalledTimes(1);
});

it("turns select and reorder off for a read-only card or a group clash, and says why above the chart", async () => {
  usePluginRegistryStore.getState().setInstalled([kline]);
  render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL" }} config={{ select: true }} selectionError="Choose a different group." />);
  await waitFor(() => expect(mountDayChart).toHaveBeenCalled());
  const { base, writes } = mounted();
  expect(base.config).toEqual({ select: false, reorder: false });
  expect(screen.getByRole("status")).toHaveTextContent("Choose a different group.");
  expect(writes.param("selected_symbol", "AAPL")).toBe(false);
  expect(writes.param("symbol", "AAPL")).toBe(false);
});

it("sends each changed quote once, as a live-grid row, and the socket state", async () => {
  usePluginRegistryStore.getState().setInstalled([kline]);
  const at = Date.parse("2026-12-04T15:00:00Z");
  quoteFeed.quotes = { AAPL: { price: 101, change: 1, change_percent: 1, at } };
  const view = render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL,MSFT" }} />);
  await waitFor(() => expect(handle.quotes).toHaveBeenCalled());
  expect(handle.quotes).toHaveBeenLastCalledWith([{ symbol: "AAPL", price: 101, change: 1, change_percent: 0.01, updated_ts: "2026-12-04T15:00:00.000Z" }]);
  const msft = { price: 400, change: -2, change_percent: null, at };
  quoteFeed.quotes = { ...quoteFeed.quotes, MSFT: msft }; quoteFeed.status = "live";
  view.rerender(<DayChartRenderer backend={backend} params={{ symbol: "AAPL,MSFT" }} />);
  expect(handle.quotes).toHaveBeenLastCalledWith([{ symbol: "MSFT", price: 400, change: -2, change_percent: null, updated_ts: "2026-12-04T15:00:00.000Z" }]);
  expect(handle.status).toHaveBeenLastCalledWith("live");
});

it("shows the add-in's start failure in place of the chart", async () => {
  usePluginRegistryStore.getState().setInstalled([kline]);
  vi.mocked(mountDayChart).mockRejectedValue(new Error("Day Chart package did not start"));
  render(<DayChartRenderer backend={backend} params={{ symbol: "AAPL" }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Day Chart package did not start");
});
