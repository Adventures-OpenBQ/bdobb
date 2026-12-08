// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const platform = vi.hoisted(() => ({ native: true, installed: false }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => platform.native }));
vi.mock("./plugins/delegatedAddIn", () => ({ useDelegatedAddIn: () => platform.installed
  ? { key: "installed-kline", missing: false, addIn: { plugin: { id: "bdobb-kline-charts" }, widget: { id: "chart" } } }
  : { key: "missing", missing: true } }));
vi.mock("../hooks/useDayCharts", () => ({ useDayCharts: () => ({ tiles: { AAPL: {
  symbol: "AAPL", name: "Synthetic AAPL", logo_path: null, price: 102, change: 2, change_percent: 2, previous_close: 100,
  session: { date: "2026-11-20", timezone: "America/New_York", label: "Regular session", status: "closed" },
  points: [{ time: "2026-11-20T14:30:00Z", value: 100 }, { time: "2026-11-20T14:31:00Z", value: 102 }], status: "ok", source: "fixture",
} }, fetchedAt: 123 }) }));
vi.mock("../hooks/useDayQuotes", () => ({ useDayQuotes: () => ({ quotes: {}, status: "closed" }) }));
vi.mock("../hooks/useDayLogos", () => ({ useDayLogos: () => ({}) }));
vi.mock("../hooks/useResolvedTheme", () => ({ useResolvedTheme: () => "dark" }));
vi.mock("../components/renderers/DayChartAddIn", () => ({ DayChartAddIn: () => <span>Installed Day add-in</span> }));
vi.mock("./klineChart", () => ({ mountKlineCandleChart: vi.fn() }));
vi.mock("./plugins/packages", () => ({ loadBundle: vi.fn() }));
vi.mock("./plugins/host", () => ({ startPluginHost: vi.fn() }));

import { DayChartRenderer } from "../components/renderers/DayChartRenderer";
import { KLINE_MISSING_MESSAGE, useLiveChartEngine } from "./liveChartEngine";
import { mountLiveChart } from "./mountLiveChart";
import { mountKlineCandleChart } from "./klineChart";
import { loadBundle } from "./plugins/packages";
import { startPluginHost } from "./plugins/host";
import type { BackendConfig } from "./types";

beforeEach(() => {
  platform.native = true; platform.installed = false;
  vi.stubEnv("TAURI_ENV_PLATFORM", "android");
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.mocked(mountKlineCandleChart).mockReset(); vi.mocked(loadBundle).mockReset(); vi.mocked(startPluginHost).mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

test.each(["ios", "macos", "windows"])("%s keeps the installed-add-in requirement", host => {
  vi.stubEnv("TAURI_ENV_PLATFORM", host);
  const { result } = renderHook(useLiveChartEngine);
  expect(result.current.missing).toBe(true);
});
test("iOS selects its installed add-in", () => {
  vi.stubEnv("TAURI_ENV_PLATFORM", "ios"); platform.installed = true;
  const { result } = renderHook(useLiveChartEngine);
  expect(result.current.key).toBe("installed-kline"); expect(result.current.addIn).toBeDefined();
});
test("Android needs no installed add-in even if registry data is present", () => {
  platform.installed = true;
  const { result } = renderHook(useLiveChartEngine);
  expect(result.current).toEqual({ key: "klinecharts", missing: false });
});
test("browser mode needs no installed add-in", () => {
  platform.native = false;
  const { result } = renderHook(useLiveChartEngine);
  expect(result.current).toEqual({ key: "klinecharts", missing: false });
});
test("Android draws the real SVG Day strip instead of an impossible install prompt", async () => {
  const { container } = render(<DayChartRenderer backend={{ id: "fixture", baseUrl: "https://fixture.invalid" } as BackendConfig} params={{ symbol: "AAPL" }} />);
  expect(await screen.findByRole("img", { name: "AAPL intraday prices" })).toContainElement(document.querySelector("svg path"));
  expect(container.querySelector(".day-chart-price")).toHaveTextContent("102.00");
  expect(screen.queryByText(KLINE_MISSING_MESSAGE)).toBeNull();
});
test("Android Live mounts the bundled library without reading a package or opening a frame", async () => {
  const handle = { setBars: vi.fn(), updateBar: vi.fn(), applyTheme: vi.fn(), dispose: vi.fn() };
  vi.mocked(mountKlineCandleChart).mockResolvedValue(handle);
  const node = document.createElement("div"), signal = new AbortController().signal;
  const chart = await mountLiveChart(node, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60 }, "AAPL", signal, vi.fn());
  expect(chart).toBe(handle);
  expect(mountKlineCandleChart).toHaveBeenCalledWith(node, { theme: "dark", colors: {}, showVolume: true, barSeconds: 60, symbol: "AAPL" });
  expect(loadBundle).not.toHaveBeenCalled(); expect(startPluginHost).not.toHaveBeenCalled();
  expect(node.querySelector("iframe")).toBeNull(); chart.dispose();
});
