// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const platform = vi.hoisted(() => ({ on: true }));
const mapFetch = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: mapFetch }));
vi.mock("../../lib/plugins/platform", () => ({ canRunPlugins: () => platform.on, isPluginHostPlatform: () => platform.on }));
const loadBundle = vi.hoisted(() => vi.fn());
vi.mock("../../lib/plugins/packages", async (actual) => ({ ...(await actual<object>()), loadBundle }));
// The credential path: a fresh ticket per (re)connect, added host-side.
const ticketedWsUrl = vi.hoisted(() => vi.fn(async (_backend: unknown, url: string) => `${url}&ticket=T`));
vi.mock("../../lib/dataClient", async (actual) => ({ ...(await actual<object>()), ticketedWsUrl }));

import { stubMatchMedia } from "../../test/matchMedia";
import { PluginRenderer } from "./PluginRenderer";
import { BundleIntegrityError } from "../../lib/plugins/packages";
import { FRAME_SANDBOX, pluginFrameSrc } from "../../lib/plugins/frame";
import { SHELL_READY } from "../../lib/plugins/protocol";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import type { BackendConfig, DashboardCard, WidgetDef } from "../../lib/types";
import { DEFAULT_SETTINGS } from "../../lib/settingsFile";
import { useSettingsStore } from "../../stores/settingsStore";
import { useDashboardStore } from "../../stores/dashboardStore";
import { MAX_CONFIG_BYTES } from "../../lib/plugins/limits";
import { usePluginHandles } from "../../lib/plugins/exports";

// Synchronous stand-in for MessageChannel, as in host.test.ts.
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

// jsdom's own iframe window is same-origin (its document is readable), which the host rightly refuses;
// the frame's window is replaced by a stub guest that cannot be read into.
let received: Msg[];
let guest: FakePort | null;
let frameWindow: { postMessage: ReturnType<typeof vi.fn> };

const resolved: ResolvedPluginWidget = {
  plugin: { id: "plotly", version: "1.0.0", name: "Plotly", description: "", entry: { module: "entry.js", styles: [] }, files: {}, digest: "", csp: {}, widgets: [] },
  widget: { id: "fig", name: "Fig", description: "", params: [], handles: [{ type: "plotly" }], permissions: ["core:ui:notify"], grid: { w: 6, h: 4 } },
};
const card = { id: "c1", widgetId: "w", backendId: "b", params: { symbol: "AAPL" } } as unknown as DashboardCard;
const widgetDef = { id: "w", type: "plotly", params: [{ paramName: "symbol", type: "text" }] } as unknown as WidgetDef;
const applyParams = vi.fn().mockResolvedValue(undefined);
const bundle = { entry: new TextEncoder().encode("export default {}").buffer, styles: ["a{}"] };

function ready() {
  const ev = new MessageEvent("message", { data: { type: SHELL_READY } });
  Object.defineProperty(ev, "source", { value: frameWindow });
  act(() => void window.dispatchEvent(ev));
}
// The bundle arrives asynchronously from loadBundle; settle it before the test talks to the frame.
async function render(ui: ReactElement) {
  const result = rtlRender(ui);
  await act(async () => {});
  return result;
}
const send = (m: unknown) => act(() => guest!.postMessage(m));
const sent = (t: string) => received.filter((m) => m.t === t);

beforeEach(() => {
  platform.on = true;
  applyParams.mockClear();
  mapFetch.mockReset();
  received = [];
  guest = null;
  frameWindow = {
    postMessage: vi.fn((_msg: unknown, _origin: string, transfer: FakePort[]) => {
      guest = transfer[0];
      guest.onmessage = (e) => void received.push(e.data as Msg);
    }),
  };
  loadBundle.mockReset().mockResolvedValue(bundle);
  vi.stubGlobal("MessageChannel", FakeChannel);
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(frameWindow as unknown as Window);
});
afterEach(() => {
  cleanup();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS, draft: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PluginRenderer", () => {
  test("off the desktop it shows the plain message and no iframe", async () => {
    platform.on = false;
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(screen.getByText("This widget type is not available here.")).toBeTruthy();
    expect(container.querySelector("iframe")).toBeNull();
  });

  test("on the desktop the iframe loads the plugin scheme in an opaque-origin sandbox", async () => {
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe(pluginFrameSrc());
    expect(frame.getAttribute("sandbox")).toBe(FRAME_SANDBOX);
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  test("the module is read from the installed package through loadBundle", async () => {
    await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(loadBundle).toHaveBeenCalledWith(resolved.plugin);
  });

  test("a package file that fails verification shows a card message naming it and no frame", async () => {
    loadBundle.mockRejectedValue(new BundleIntegrityError("entry.js", "aa", "bb"));
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(screen.getByText(/entry\.js does not match the installed version/)).toBeTruthy();
    expect(container.querySelector("iframe")).toBeNull();
    expect(frameWindow.postMessage).not.toHaveBeenCalled();
  });

  test("with a bundle, a valid hello receives load seeded from the card", async () => {
    await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    const [load] = sent("load");
    expect(load).toMatchObject({
      styles: ["a{}"],
      state: {
        data: [1],
        params: { symbol: "AAPL" },
        theme: { mode: expect.stringMatching(/^(dark|light)$/) },
        config: {},
        state: undefined,
        capabilities: ["core:default", "core:ui:notify"],
      },
      writable: [],
      permissions: ["core:ui:notify"],
    });
    expect((load.entry as ArrayBuffer).byteLength).toBe(bundle.entry.byteLength);
    // A copy per mount: the transfer must never detach the caller's buffer.
    expect(load.entry).not.toBe(bundle.entry);
  });

  test("exposes only raw widget declarations and effective grouped params", async () => {
    const mapping = { map: { latitude: "lat", longitude: "lon" } };
    const mapped = { ...widgetDef, pluginData: mapping };
    await render(<PluginRenderer widget={mapped} data={[1]} card={card} resolved={resolved} params={{ symbol: "MSFT" }} onApplyParams={applyParams} />);
    ready(); send(HELLO);
    expect(sent("load")[0]).toMatchObject({ state: { widgetData: mapping, params: { symbol: "MSFT" } } });
    expect(sent("load")[0].state).not.toHaveProperty("backend");
  });

  test("sends the widget's data[type] as the definition, {} when absent", async () => {
    const definition = { lat: "latitude" };
    const schema = { type: "object", additionalProperties: false, properties: { lat: { type: "string", maxLength: 64 } } };
    const withSchema = { ...resolved, widget: { ...resolved.widget, handles: [{ type: "plotly", definition: schema }] } };
    await render(<PluginRenderer widget={{ ...widgetDef, pluginData: { plotly: definition } }} data={[1]} card={card} resolved={withSchema} params={{}} onApplyParams={applyParams} />);
    ready(); send(HELLO);
    expect(sent("load")[0]).toMatchObject({ state: { definition } });
  });

  test("an explicit handle type with no data under it gets an empty definition", async () => {
    const definition = { lat: "latitude" };
    await render(<PluginRenderer widget={{ ...widgetDef, type: "imf", pluginData: { plotly: definition } }} handleType="imf" data={[1]} card={card} resolved={resolved} params={{}} onApplyParams={applyParams} />);
    ready(); send(HELLO);
    expect(sent("load")[0]).toMatchObject({ state: { definition: {} } });
  });

  test("a definition the handle's schema refuses shows the problems and starts no frame", async () => {
    const schema = { type: "object", additionalProperties: false, properties: { lat: { type: "string", maxLength: 8 } } };
    const strict = { ...resolved, widget: { ...resolved.widget, handles: [{ type: "plotly", definition: schema }] } };
    const { container } = await render(<PluginRenderer widget={{ ...widgetDef, pluginData: { plotly: { lat: 5 } } }} data={[1]} card={card} resolved={strict} params={{}} onApplyParams={applyParams} />);
    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText(/configuration does not match what Plotly expects: data\.plotly\/lat: must be string/)).toBeTruthy();
    cleanup();
    await render(<PluginRenderer widget={{ ...widgetDef, pluginData: { plotly: {} } }} data={[1]} card={card} resolved={resolved} params={{}} onApplyParams={applyParams} />);
    expect(screen.getByText(/takes no configuration for the type/)).toBeTruthy();
  });

  test("an add-in that reads widgetData rather than definition is not refused for having one", async () => {
    const older = { ...resolved, widget: { ...resolved.widget, model: { traits: { widgetData: { bind: "widgetData", access: "read" as const } } } } };
    const { container } = await render(<PluginRenderer widget={{ ...widgetDef, pluginData: { plotly: { lat: "x" } } }} data={[1]} card={card} resolved={older} params={{}} onApplyParams={applyParams} />);
    expect(container.querySelector("iframe")).not.toBeNull();
  });

  test("core:backend:call map-resource reads the card's declared source and answers bytes", async () => {
    const backend = { id: "b", name: "B", baseUrl: "https://backend.example", authLocation: "header" as const, validateWidgets: true };
    const map = { sources: [{ id: "r", kind: "geojson", endpoint: "maps/r.geojson" }] };
    const handler = { ...resolved, widget: { ...resolved.widget, permissions: ["core:backend:call"], routes: ["map-resource"], handles: [{ type: "map" }] } };
    mapFetch.mockResolvedValue(new Response('{"type":"FeatureCollection","features":[]}', { headers: { "Content-Type": "application/geo+json" } }));
    const schema = { type: "object", properties: { sources: { type: "array", maxItems: 32, items: { type: "object", properties: { id: { type: "string", maxLength: 128 }, kind: { type: "string", maxLength: 16 }, endpoint: { type: "string", maxLength: 2048 } } } } } };
    const mapped = { ...handler, widget: { ...handler.widget, handles: [{ type: "map", definition: schema }] } };
    await render(<PluginRenderer widget={{ ...widgetDef, type: "map", pluginData: { map } }} backend={backend} data={[1]} card={card} resolved={mapped} params={{}} onApplyParams={applyParams} />);
    ready(); send(HELLO); send({ t: "loaded", exports: [] });
    await act(async () => guest!.postMessage({ t: "invoke", id: 7, name: "core:backend:call", msg: { route: "map-resource", args: { id: "r", endpoint: "/ignored.geojson", kind: "geojson" } } }));
    await act(async () => {});
    expect(mapFetch).toHaveBeenCalledOnce();
    expect(mapFetch.mock.calls[0][0]).toBe("https://backend.example/maps/r.geojson");
    expect(sent("result").find((m) => m.id === 7)).toMatchObject({ ok: true, value: { contentType: "application/geo+json", size: 42 } });
  });

  test("parameter writes use the supplied group-aware callback and refuse undeclared names", async () => {
    const mapping = { map: { latitude: "lat" } };
    const writable = { ...resolved, widget: { ...resolved.widget, permissions: ["core:params:write"], model: { traits: {
      params: { bind: "params", access: "readwrite" as const },
      selection: { bind: "param:symbol", access: "readwrite" as const },
      unknown: { bind: "param:undeclared", access: "readwrite" as const },
      metadata: { bind: "widgetData", access: "readwrite" as const },
    } } } };
    const patch = vi.spyOn(useDashboardStore.getState(), "applyCardParams");
    await render(<PluginRenderer widget={{ ...widgetDef, pluginData: mapping }} data={[1]} card={card} resolved={writable} params={{ symbol: "MSFT" }} onApplyParams={applyParams} />);
    ready(); send(HELLO); send({ t: "loaded", exports: [] });
    send({ t: "write", traits: { params: { symbol: "AMD", undeclared: "ignored" }, metadata: { changed: true } } });
    expect(applyParams).toHaveBeenCalledExactlyOnceWith({ symbol: "AMD" });
    expect(patch).not.toHaveBeenCalled();
    expect(sent("echo").at(-1)).toMatchObject({ traits: { params: { symbol: "AMD" }, metadata: mapping } });
    applyParams.mockClear();
    send({ t: "write", traits: { selection: "INTC", unknown: "ignored" } });
    expect(applyParams).toHaveBeenCalledExactlyOnceWith({ symbol: "INTC" });
    expect(sent("echo").at(-1)).toMatchObject({ traits: { selection: "INTC", unknown: undefined } });
  });

  test("changed group values and metadata reach the existing frame without remounting", async () => {
    const { container, rerender } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} params={{ symbol: "MSFT" }} onApplyParams={applyParams} />);
    const frame = container.querySelector("iframe");
    ready(); send(HELLO); send({ t: "loaded", exports: [] });
    const mapping = { map: { latitude: "lat" } };
    rerender(<PluginRenderer widget={{ ...widgetDef, pluginData: mapping }} data={[1]} card={card} resolved={resolved} params={{ symbol: "AMD" }} onApplyParams={applyParams} />);
    expect(sent("push").at(-1)).toMatchObject({ traits: { params: { symbol: "AMD" }, widgetData: mapping } });
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("dispose")).toHaveLength(0);
  });

  test("a parameter change cancels an old map resource even when transport resolves late", async () => {
    const backend = { id: "b", name: "B", baseUrl: "https://backend.example", authLocation: "header" as const, validateWidgets: true };
    const mapped = { ...widgetDef, pluginData: { map: { sources: [{ id: "r", kind: "geojson", endpoint: "maps/r.geojson" }] } } };
    const handler = { ...resolved, widget: { ...resolved.widget, permissions: ["core:map:resource"] } };
    let finish!: () => void;
    mapFetch.mockImplementation(() => new Promise<Response>(resolve => { finish = () => resolve(new Response("{}", { headers: { "Content-Type": "application/geo+json" } })); }));
    const data = [1];
    const { container, rerender } = await render(<PluginRenderer widget={mapped} backend={backend} data={data} card={card} resolved={handler} params={{ symbol: "MSFT" }} onApplyParams={applyParams} />);
    const frame = container.querySelector("iframe");
    ready(); send(HELLO); send({ t: "loaded", exports: [] });
    await act(async () => guest!.postMessage({ t: "invoke", id: 19, name: "core:map:resource", msg: { id: "r" } }));
    expect(mapFetch).toHaveBeenCalledOnce();
    rerender(<PluginRenderer widget={mapped} backend={backend} data={data} card={card} resolved={handler} params={{ symbol: "AMD" }} onApplyParams={applyParams} />);
    await act(async () => {});
    await act(async () => finish());
    expect(sent("result").filter(m => m.id === 19)).toEqual([{ t: "result", id: 19, ok: false, error: { name: "unavailable", message: expect.stringContaining("canceled") } }]);
    expect(container.querySelector("iframe")).toBe(frame);
  });

  test("pushes a new effective symbol and identifies the link without remounting", async () => {
    const boundParams = ["symbol"];
    const props = { widget: widgetDef, card, resolved, data: null, boundParams, onApplyParams: applyParams };
    const { rerender, container } = await render(<PluginRenderer {...props} params={{ symbol: "AAPL" }} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    rerender(<PluginRenderer {...props} params={{ symbol: "MSFT" }} />);
    expect(container.querySelector("iframe")).toBe(frame);
    // The link is in the capabilities the frame loaded with; a push carries only what changed (ON-7 D8).
    expect(sent("load")[0]).toMatchObject({ state: { capabilities: ["bound:symbol", "core:default", "core:ui:notify"] } });
    expect(sent("push").at(-1)).toEqual({ t: "push", traits: { params: { symbol: "MSFT" } } });
  });

  test("a Plotly add-in draws the Libre FINRA figure in both palettes on the same frame", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "dark" } });
    const widget = { ...widgetDef, id: "x_darkpool_ats", endpoint: "/x/short_volume" };
    const figure = { data: [{ type: "bar", y: [324000] }], layout: { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", legend: { font: { color: "#c3c2b7" } } } };
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widget} data={figure} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    const darkFigure = { ...figure, layout: { ...figure.layout, paper_bgcolor: "#1e242e", plot_bgcolor: "#1e242e" } };
    expect(sent("load")[0]).toMatchObject({ state: { data: darkFigure, theme: { mode: "dark" } } });
    act(() => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "light" } }));
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("push").at(-1)).toMatchObject({ traits: { data: { data: figure.data, layout: { paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff", legend: { font: { color: "#374151" } } } }, theme: { mode: "light" } } });
    act(() => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "dark" } }));
    expect(sent("push").at(-1)).toMatchObject({ traits: { data: darkFigure, theme: { mode: "dark" } } });
    expect(figure.layout.paper_bgcolor).toBe("rgba(0,0,0,0)");
  });

  test("keeps an authored FINRA plot fill while supplying missing paper in the plugin frame", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "dark" } });
    const widget = { ...widgetDef, id: "x_short_volume", endpoint: "/x/short_volume" };
    const figure = { data: [{ type: "bar", y: [34200] }], layout: { plot_bgcolor: "#112233" } };
    await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widget} data={figure} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    expect(sent("load")[0]).toMatchObject({ state: { data: {
      data: figure.data, layout: { paper_bgcolor: "#1e242e", plot_bgcolor: "#112233" },
    } } });
  });

  test("a theme change reaches the running frame without remounting it", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "dark" } });
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    act(() => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "light" } }));
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("scheme").at(-1)).toEqual({ t: "scheme", mode: "light" });
    expect(sent("push").at(-1)).toMatchObject({ traits: { theme: { mode: "light", tokens: { card: "#ffffff", foreground: "#1a1f28" } } } });
  });

  test("the Art's Charts theme binding follows system appearance in place", async () => {
    const media = stubMatchMedia(true);
    try {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "system" } });
      const arts = { ...resolved, widget: { ...resolved.widget, id: "arts_charts", handles: [{ type: "arts-charts" }],
        model: { traits: { theme: { bind: "theme", access: "read" as const } } } } };
      const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams}
        widget={{ ...widgetDef, type: "arts-charts" }} data={[]} card={card} resolved={arts} />);
      const frame = container.querySelector("iframe");
      ready();
      send(HELLO);
      send({ t: "loaded", exports: [] });
      expect(sent("load")[0]).toMatchObject({ state: { theme: { mode: "dark", tokens: { card: "#1e242e" } } } });
      act(() => media.set(false));
      expect(container.querySelector("iframe")).toBe(frame);
      expect(sent("push").at(-1)).toMatchObject({ traits: { theme: { mode: "light", tokens: { card: "#ffffff" } } } });
    } finally {
      media.restore();
    }
  });

  test("a re-render with an equal but fresh resolved object keeps the running host", async () => {
    const { container, rerender } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    rerender(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={{ ...resolved }} />);
    await act(async () => {});
    expect(loadBundle).toHaveBeenCalledTimes(1);
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("dispose")).toEqual([]);
    send(HELLO);
    expect(sent("load")).toHaveLength(1);
  });

  test("a module error shows in the card as a plain message", async () => {
    await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    send({ t: "error", phase: "render", message: "boom" });
    expect(screen.getByText(/boom/)).toBeTruthy();
  });

  // ON-12 (run 4 W2): a frame that reloaded itself was refused (403) and the card read "Not responding" for good.
  // The host reloads the frame by its own navigation, and the card runs again.
  test("a frame that stops answering is reloaded by the host and the card runs again", async () => {
    vi.useFakeTimers();
    try {
      const src = vi.spyOn(HTMLIFrameElement.prototype, "src", "set");
      await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} params={card.params} onApplyParams={applyParams} />);
      ready();
      send(HELLO);
      send({ t: "loaded", exports: [] });
      guest!.close();
      act(() => void vi.advanceTimersByTime(20_000));
      expect(src).toHaveBeenCalledWith(pluginFrameSrc());
      ready();
      send(HELLO);
      expect(sent("load")).toHaveLength(2);
      send({ t: "loaded", exports: [] });
      expect(screen.queryByText("Not responding")).toBeNull();
      expect(document.querySelector("iframe")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("an invoke is answered through the command dispatcher and a notice shows in the card", async () => {
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    await act(async () => void guest!.postMessage({ t: "invoke", id: 1, name: "core:ui:notify", msg: { level: "info", text: "hello" } }));
    expect(sent("result")).toEqual([{ t: "result", id: 1, ok: true, value: {} }]);
    expect(screen.getByRole("status").textContent).toBe("Plotly: hello");
    // The notice must not remount the frame: it posts ws-shell-ready only once.
    expect(container.querySelector("iframe")).toBe(frame);
  });

  test("a card notice clears itself after 8 seconds", async () => {
    await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => void guest!.postMessage({ t: "invoke", id: 1, name: "core:ui:notify", msg: { level: "info", text: "hello" } }));
      expect(screen.getByRole("status").textContent).toBe("Plotly: hello");
      act(() => void vi.advanceTimersByTime(7999));
      expect(screen.queryByRole("status")).not.toBeNull();
      act(() => void vi.advanceTimersByTime(1));
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("an unavailable or ungranted command is refused and the card stays alive", async () => {
    const { container } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    await act(async () => void guest!.postMessage({ t: "invoke", id: 1, name: "core:proxy:call", msg: {} }));
    await act(async () => void guest!.postMessage({ t: "invoke", id: 2, name: "core:clipboard:write", msg: { text: "x" } }));
    expect(sent("result")).toEqual([
      { t: "result", id: 1, ok: false, error: { name: "unavailable", message: expect.any(String) } },
      { t: "result", id: 2, ok: false, error: { name: "not_granted", message: expect.any(String) } },
    ]);
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("dispose")).toEqual([]);
  });

  // MS-1b: FINOS writes a multiSelect param as an array; BDOBB stores lists as a comma string.
  describe("params writes", () => {
    const pw: ResolvedPluginWidget = {
      ...resolved,
      widget: {
        ...resolved.widget,
        permissions: [...resolved.widget.permissions, "core:params:write"],
        model: { traits: { params: { bind: "params", access: "readwrite" } } },
      },
    };
    const listed = { id: "w", type: "plotly", params: [{ paramName: "symbol", type: "text", multiSelect: true }, { paramName: "interval", type: "text" }] } as unknown as WidgetDef;
    async function running(onParamEdit: (changes: Record<string, string>) => void) {
      await render(<PluginRenderer widget={listed} data={[1]} card={card} resolved={pw} params={{ symbol: "AAPL", interval: "1d" }} onApplyParams={async (changes) => onParamEdit(changes)} />);
      ready();
      send(HELLO);
      send({ t: "loaded", exports: [] });
    }

    test("an array of strings for a multiSelect param is applied joined with commas", async () => {
      const edit = vi.fn();
      await running(edit);
      send({ t: "write", traits: { params: { symbol: ["AAPL", "MSFT"], interval: "1d" } } });
      expect(edit).toHaveBeenCalledWith({ symbol: "AAPL,MSFT", interval: "1d" });
    });

    test("an array for a param that is not multiSelect is refused, as every non-string value is", async () => {
      const edit = vi.fn();
      await running(edit);
      send({ t: "write", traits: { params: { symbol: "AAPL", interval: ["1d", "1w"] } } });
      expect(edit).not.toHaveBeenCalled();
    });
  });

  describe("config/state writes", () => {
    const rw: ResolvedPluginWidget = {
      ...resolved,
      widget: {
        ...resolved.widget,
        permissions: [...resolved.widget.permissions, "core:state:write"],
        settings: { schema: { properties: { mode: { enum: ["a", "b"] } } }, defaults: {} },
        model: { traits: { config: { bind: "config", access: "readwrite" }, zoom: { bind: "config:zoom", access: "readwrite" }, state: { bind: "state", access: "readwrite" } } },
      },
    };
    const rwCard = { ...card, plugin: { config: { mode: "a" }, state: { s: 1 } } } as DashboardCard;
    let patch: ReturnType<typeof vi.fn>;
    const realPatch = useDashboardStore.getState().patchCardField;
    beforeEach(() => {
      patch = vi.fn().mockResolvedValue(undefined);
      useDashboardStore.setState({ patchCardField: patch as never });
    });
    afterEach(() => useDashboardStore.setState({ patchCardField: realPatch }));
    async function running(ui = <PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={rwCard} resolved={rw} />) {
      const result = await render(ui);
      ready();
      send(HELLO);
      send({ t: "loaded", exports: [] });
      return result;
    }

    test("a config write persists on the card and is echoed as accepted", async () => {
      await running();
      send({ t: "write", traits: { config: { mode: "b" } } });
      expect(patch).toHaveBeenCalledWith("c1", "plugin", { config: { mode: "b" } });
      expect(sent("echo").at(-1)).toEqual({ t: "echo", traits: { config: { mode: "b" } } });
    });

    test("a config:key write merges into the card's config; a state write persists state", async () => {
      await running();
      send({ t: "write", traits: { zoom: 3, state: { s: 2 } } });
      expect(patch).toHaveBeenCalledWith("c1", "plugin", { config: { mode: "a", zoom: 3 }, state: { s: 2 } });
      expect(sent("echo").at(-1)).toEqual({ t: "echo", traits: { zoom: 3, state: { s: 2 } } });
    });

    test("an oversized write is not persisted and the previous value is echoed back", async () => {
      await running();
      send({ t: "write", traits: { config: { big: "x".repeat(MAX_CONFIG_BYTES) } } });
      expect(patch).not.toHaveBeenCalled();
      expect(sent("echo").at(-1)).toEqual({ t: "echo", traits: { config: { mode: "a" } } });
    });

    test("a settings change reaches the running frame as a push, without restarting the host", async () => {
      const { container, rerender } = await running();
      const frame = container.querySelector("iframe");
      rerender(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={{ ...rwCard, plugin: { ...rwCard.plugin, config: { mode: "b" } } }} resolved={rw} />);
      expect(sent("push").at(-1)).toMatchObject({ traits: { config: { mode: "b" } } });
      expect(container.querySelector("iframe")).toBe(frame);
      expect(sent("dispose")).toEqual([]);
      expect(sent("load")).toHaveLength(1);
    });

    // ON-7 D8 (BDOBB browser mode): the frame writes its state, then its params. The host's render for the state
    // write pushed EVERY trait, so params it had not yet heard the frame change went back as the frame's new value,
    // and Art's Charts followed them as a host edit (its interval reverted). Upstream pushes only what changed.
    test("a state change pushes the state alone, not params the frame already holds", async () => {
      const ui = (c: DashboardCard) => <PluginRenderer widget={widgetDef} data={[1]} card={c} resolved={rw} params={{ symbol: "AAPL" }} onApplyParams={applyParams} />;
      const { rerender } = await running(ui(rwCard));
      rerender(ui({ ...rwCard, plugin: { ...rwCard.plugin, state: { s: 2 } } }));
      expect(sent("push").at(-1)).toEqual({ t: "push", traits: { state: { s: 2 } } });
    });

    test("the settings form draws into the card's settings host and writes {config}", async () => {
      const host = document.createElement("div");
      document.body.append(host);
      await running(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={rwCard} resolved={rw} settingsHost={host} />);
      const select = host.querySelector("select")!;
      act(() => {
        select.value = "1";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(patch).toHaveBeenCalledWith("c1", "plugin", { config: { mode: "b" } });
      host.remove();
    });

    test("a settings save the store refuses shows the reason in the form", async () => {
      patch.mockRejectedValue(new RangeError("too big"));
      const host = document.createElement("div");
      document.body.append(host);
      await running(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={rwCard} resolved={rw} settingsHost={host} />);
      const select = host.querySelector("select")!;
      await act(async () => {
        select.value = "1";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/not saved/i);
      host.remove();
    });
  });

  test("unmount disposes the host", async () => {
    const { unmount } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    unmount();
    expect(sent("dispose")).toHaveLength(1);
  });

  test("the live host is shared per card once the module loads, and removed on unmount", async () => {
    const { unmount } = await render(<PluginRenderer params={card.params} onApplyParams={applyParams} widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    expect(usePluginHandles.getState().live[card.id]).toBeUndefined();
    send({ t: "loaded", exports: ["exportOptions", "exportData"] });
    const live = usePluginHandles.getState().live[card.id];
    expect(live?.exports).toEqual(["exportOptions", "exportData"]);
    expect(typeof live?.handle.callExport).toBe("function");
    unmount();
    expect(usePluginHandles.getState().live[card.id]).toBeUndefined();
  });

  describe("core:data:stream", () => {
    class FakeWebSocket {
      static all: FakeWebSocket[] = [];
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      closed = false;
      constructor(readonly url: string) {
        FakeWebSocket.all.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    const streaming: ResolvedPluginWidget = { ...resolved, widget: { ...resolved.widget, permissions: ["core:data:stream"] } };
    const chart = {
      id: "w", type: "plotly", streamEndpoint: "/arts_chart_ws",
      params: [{ paramName: "symbol", type: "text", value: "AAPL" }, { paramName: "interval", type: "text", value: "1d" }],
    } as unknown as WidgetDef;
    const backend = { id: "b", name: "b", baseUrl: "http://h/charts" } as BackendConfig;
    const events = () => sent("event").map((m) => m.content);
    const ui = (r: ResolvedPluginWidget, widget: WidgetDef, params: Record<string, string>) => (
      <PluginRenderer widget={widget} data={[1]} card={card} resolved={r} backend={backend} params={params} onApplyParams={applyParams} />
    );
    async function running(r: ResolvedPluginWidget, widget = chart, params = { symbol: "AAPL" }) {
      const result = await render(ui(r, widget, params));
      ready();
      send(HELLO);
      send({ t: "loaded", exports: [] });
      await act(async () => {});
      return result;
    }
    beforeEach(() => {
      FakeWebSocket.all = [];
      ticketedWsUrl.mockClear();
      vi.stubGlobal("WebSocket", FakeWebSocket);
    });

    test("once the frame runs, the host opens streamEndpoint with the card's params and a ticket, and sends its events", async () => {
      await running(streaming);
      expect(FakeWebSocket.all.map((s) => s.url)).toEqual(["ws://h/charts/arts_chart_ws?symbol=AAPL&interval=1d&ticket=T"]);
      expect(ticketedWsUrl).toHaveBeenCalledWith(backend, "ws://h/charts/arts_chart_ws?symbol=AAPL&interval=1d");
      const socket = FakeWebSocket.all[0];
      act(() => socket.onopen!());
      act(() => socket.onmessage!({ data: '{"kind":"candles","type":"change","candles":[]}' }));
      await act(() => new Promise((r) => setTimeout(r, 150)));
      const refresh = { kind: "workspace-event", name: "refresh" };
      expect(events().filter((event) => (event as { name?: string }).name !== "refresh")).toEqual([
        { kind: "workspace-event", name: "stream-status", state: "connecting" },
        { kind: "workspace-event", name: "stream-status", state: "live" },
        { kind: "workspace-event", name: "stream", messages: [{ kind: "candles", type: "change", candles: [] }] },
      ]);
      // BDOBB's own third event: the display's refreshes, told for a short while after a message and not before one.
      expect(events().slice(0, 3).some((event) => (event as { name?: string }).name === "refresh")).toBe(false);
      expect(events().slice(3).length).toBeGreaterThan(0);
      expect(events().slice(3).every((event) => JSON.stringify(event) === JSON.stringify(refresh))).toBe(true);
    });

    test("a param change reconnects with the new query", async () => {
      const { rerender } = await running(streaming);
      await act(async () => void rerender(ui(streaming, chart, { symbol: "MSFT" })));
      await act(async () => {});
      expect(FakeWebSocket.all[0].closed).toBe(true);
      expect(FakeWebSocket.all.map((s) => s.url).at(-1)).toBe("ws://h/charts/arts_chart_ws?symbol=MSFT&interval=1d&ticket=T");
    });

    test("new params reach the guest before the replacement stream connects", async () => {
      const { rerender } = await running(streaming);
      const before = received.length;
      await act(async () => void rerender(ui(streaming, chart, { symbol: "MSFT" })));
      const changed = received.slice(before);
      const push = changed.findIndex((m) => m.t === "push");
      const connecting = changed.findIndex((m) => m.t === "event" &&
        (m.content as { state?: string })?.state === "connecting");
      expect(push).toBeGreaterThanOrEqual(0);
      expect(connecting).toBeGreaterThan(push);
      expect(changed[push]).toMatchObject({ traits: { params: { symbol: "MSFT" } } });
    });

    test("closing the card closes the stream", async () => {
      (await running(streaming)).unmount();
      expect(FakeWebSocket.all[0].closed).toBe(true);
    });

    test("no stream opens without the permission, or without a streamEndpoint", async () => {
      (await running(resolved)).unmount();
      (await running(streaming, { ...chart, streamEndpoint: undefined })).unmount();
      expect(FakeWebSocket.all).toEqual([]);
    });
  });
});
