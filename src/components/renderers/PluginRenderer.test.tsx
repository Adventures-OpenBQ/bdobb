// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const platform = vi.hoisted(() => ({ on: true }));
vi.mock("../../lib/plugins/platform", () => ({ isPluginHostPlatform: () => platform.on }));
const loadBundle = vi.hoisted(() => vi.fn());
vi.mock("../../lib/plugins/packages", async (actual) => ({ ...(await actual<object>()), loadBundle }));

import { PluginRenderer } from "./PluginRenderer";
import { BundleIntegrityError } from "../../lib/plugins/packages";
import { FRAME_SANDBOX, pluginFrameSrc } from "../../lib/plugins/frame";
import { SHELL_READY } from "../../lib/plugins/protocol";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import type { DashboardCard, WidgetDef } from "../../lib/types";
import { DEFAULT_SETTINGS } from "../../lib/settingsFile";
import { useSettingsStore } from "../../stores/settingsStore";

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
const widgetDef = { id: "w", type: "plotly" } as unknown as WidgetDef;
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
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(screen.getByText("This widget type is not available here.")).toBeTruthy();
    expect(container.querySelector("iframe")).toBeNull();
  });

  test("on the desktop the iframe loads the plugin scheme in an opaque-origin sandbox", async () => {
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe(pluginFrameSrc());
    expect(frame.getAttribute("sandbox")).toBe(FRAME_SANDBOX);
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  test("the module is read from the installed package through loadBundle", async () => {
    await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(loadBundle).toHaveBeenCalledWith(resolved.plugin);
  });

  test("a package file that fails verification shows a card message naming it and no frame", async () => {
    loadBundle.mockRejectedValue(new BundleIntegrityError("entry.js", "aa", "bb"));
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    expect(screen.getByText(/entry\.js does not match the installed version/)).toBeTruthy();
    expect(container.querySelector("iframe")).toBeNull();
    expect(frameWindow.postMessage).not.toHaveBeenCalled();
  });

  test("with a bundle, a valid hello receives load seeded from the card", async () => {
    await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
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

  test("a theme change reaches the running frame without remounting it", async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "dark" } });
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    send(HELLO);
    send({ t: "loaded", exports: [] });
    act(() => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: "light" } }));
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("scheme").at(-1)).toEqual({ t: "scheme", mode: "light" });
    expect(sent("push").at(-1)).toMatchObject({ traits: { theme: { mode: "light" } } });
  });

  test("a re-render with an equal but fresh resolved object keeps the running host", async () => {
    const { container, rerender } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    const frame = container.querySelector("iframe");
    ready();
    rerender(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={{ ...resolved }} />);
    await act(async () => {});
    expect(loadBundle).toHaveBeenCalledTimes(1);
    expect(container.querySelector("iframe")).toBe(frame);
    expect(sent("dispose")).toEqual([]);
    send(HELLO);
    expect(sent("load")).toHaveLength(1);
  });

  test("a module error shows in the card as a plain message", async () => {
    await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    send(HELLO);
    send({ t: "error", phase: "render", message: "boom" });
    expect(screen.getByText(/boom/)).toBeTruthy();
  });

  test("an invoke is answered through the command dispatcher and a notice shows in the card", async () => {
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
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

  test("an unavailable or ungranted command is refused and the card stays alive", async () => {
    const { container } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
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

  test("unmount disposes the host", async () => {
    const { unmount } = await render(<PluginRenderer widget={widgetDef} data={[1]} card={card} resolved={resolved} />);
    ready();
    unmount();
    expect(sent("dispose")).toHaveLength(1);
  });
});
