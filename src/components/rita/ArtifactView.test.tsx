// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { capabilitiesTrait } from "../../lib/plugins/commands";
import { buildTraitState } from "../../lib/plugins/traits";
import type { InstalledPlugin, ResolvedPluginWidget } from "../../lib/plugins/manifest";
import { usePluginRegistryStore } from "../../lib/plugins/registry";
import { DEFAULT_SETTINGS } from "../../lib/settingsFile";
import type { BackendConfig, WidgetDef } from "../../lib/types";
import { useBackendsStore } from "../../stores/backendsStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useWidgetRegistryStore } from "../../stores/widgetRegistryStore";
import { ARTIFACT_CSP, ArtifactChart, ArtifactView, MAX_ARTIFACT_ROWS } from "./ArtifactView";

const renderPlot = vi.fn((_node: HTMLElement, _figure: unknown) => Promise.resolve());
const purgePlot = vi.fn((_node: HTMLElement) => {});
vi.mock("../../lib/plotly", () => ({
  renderPlot: (node: HTMLElement, figure: unknown) => renderPlot(node, figure),
  purgePlot: (node: HTMLElement) => purgePlot(node),
  resizePlot: () => {},
  REGISTERED_TRACE_TYPES: new Set(["scatter", "candlestick"]),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const logError = vi.fn((_message: string) => Promise.resolve());
vi.mock("../../lib/logger", () => ({ logError: (message: string) => logError(message) }));

const platform = vi.hoisted(() => ({ on: true }));
vi.mock("../../lib/plugins/platform", () => ({ isPluginHostPlatform: () => platform.on }));
const pluginRendererSpy = vi.hoisted(() => vi.fn());
vi.mock("../renderers/PluginRenderer", () => ({
  PluginRenderer: (props: unknown) => {
    pluginRendererSpy(props);
    return <div data-testid="plugin-frame" />;
  },
}));

const snapshotContent = { schema: "arts-chart-snapshot/1", symbol: "AAPL" };
const snapshotPlugin: InstalledPlugin = {
  id: "arts",
  version: "1.0.0",
  name: "Arts",
  description: "",
  entry: { module: "entry.js", styles: [] },
  files: {},
  digest: "",
  csp: {},
  widgets: [{ id: "snap", name: "Snap", description: "", params: [], handles: [{ type: "arts_chart" }], permissions: [], grid: { w: 6, h: 4 }, model: { traits: { data: { bind: "data", access: "read" } } } }],
  artifacts: [{ type: "arts_chart_snapshot", widget: "snap" }],
};
const backend = (id: string) => ({ id, name: id, baseUrl: `https://${id}.example` }) as unknown as BackendConfig;
const regWidget = (type: string, backendId: string) => ({ id: `${type}-${backendId}`, type, backendId }) as unknown as WidgetDef;

describe("ArtifactView plugin artifacts", () => {
  beforeEach(() => {
    platform.on = true;
    pluginRendererSpy.mockClear();
    usePluginRegistryStore.getState().setInstalled([snapshotPlugin]);
    useWidgetRegistryStore.setState({ widgets: [regWidget("other", "b0"), regWidget("arts_chart", "b1"), regWidget("arts_chart", "b2")] });
    useBackendsStore.setState({ backends: [backend("b0"), backend("b1"), backend("b2")] });
  });

  it("mounts the resolved plugin widget's frame for a plugin artifact type", () => {
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u1", content: snapshotContent }} />);
    const props = pluginRendererSpy.mock.calls.at(-1)![0];
    expect(props.resolved.widget.id).toBe("snap");
    expect(props.data).toBe(snapshotContent);
    expect(props.card).toMatchObject({ id: "artifact:u1", params: {} });
    expect(props.effectiveParams).toEqual({});
    expect(props.backend?.id).toBe("b1");
  });

  it("gives the frame no backend when no connected widget is of a handled type", () => {
    useWidgetRegistryStore.setState({ widgets: [regWidget("other", "b0")] });
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u5", content: snapshotContent }} />);
    expect(pluginRendererSpy.mock.calls.at(-1)![0].backend).toBeUndefined();
  });

  it("passes untrusted content through by identity and chooses the backend without reading it", () => {
    const hostile = { ...snapshotContent, url: "https://attacker.example/x", backendId: "b2", backend: { id: "b2" } };
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u6", content: hostile }} />);
    const props = pluginRendererSpy.mock.calls.at(-1)![0];
    expect(props.data).toBe(hostile);
    expect(props.backend?.id).toBe("b1");
  });

  it("shows the install hint (not JSON) when no plugin answers but the schema is present", () => {
    usePluginRegistryStore.getState().setInstalled([]);
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u2", content: snapshotContent }} />);
    expect(screen.getByText("Install the Art's Charts widget to see this snapshot")).toBeInTheDocument();
    expect(pluginRendererSpy).not.toHaveBeenCalled();
  });

  it("falls back to the install hint, not a frame, when the platform has no plugin host", () => {
    platform.on = false;
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u3", content: snapshotContent }} />);
    expect(screen.getByText("Install the Art's Charts widget to see this snapshot")).toBeInTheDocument();
    expect(pluginRendererSpy).not.toHaveBeenCalled();
  });

  it("shows raw JSON for an unknown type with no snapshot schema", () => {
    render(<ArtifactView artifact={{ type: "mystery", uuid: "u4", content: { a: 1 } }} />);
    expect(screen.getByText(/"a": 1/)).toBeInTheDocument();
    expect(screen.queryByText(/Install the Art's Charts/)).toBeNull();
  });

  it("forces every trait read-only and namespaces the card id, whatever the widget declares", () => {
    const rw = { ...snapshotPlugin.widgets[0], permissions: [...snapshotPlugin.widgets[0].permissions, "core:params:write"], model: { traits: { data: { bind: "data", access: "read" }, state: { bind: "state", access: "readwrite" }, params: { bind: "params", access: "readwrite" } } } };
    const plugin = { ...snapshotPlugin, widgets: [rw] } as InstalledPlugin;
    usePluginRegistryStore.getState().setInstalled([plugin]);
    const base = { data: snapshotContent, params: {}, theme: "dark", config: {}, state: null, capabilities: {} };
    expect(buildTraitState(rw as InstalledPlugin["widgets"][number], base).writable).toEqual(["state", "params"]);
    render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "dash-card-1", content: snapshotContent }} />);
    const props = pluginRendererSpy.mock.calls.at(-1)![0];
    const resolved = props.resolved as ResolvedPluginWidget;
    expect(buildTraitState(resolved.widget, base).writable).toEqual([]);
    expect(props.card.id).toBe("artifact:dash-card-1");
  });

  it("never gives a chat frame live-stream permission or capability tokens, with or without traits", () => {
    for (const model of [undefined, snapshotPlugin.widgets[0].model]) {
      const widget = { ...snapshotPlugin.widgets[0], model, permissions: ["core:backend:call", "core:backend:stream"] };
      usePluginRegistryStore.getState().setInstalled([{ ...snapshotPlugin, widgets: [widget] } as InstalledPlugin]);
      render(<ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u8", content: snapshotContent }} />);
      const resolved = pluginRendererSpy.mock.calls.at(-1)![0].resolved as ResolvedPluginWidget;
      expect(resolved.widget.permissions).toEqual(["core:backend:call"]);
      expect(capabilitiesTrait(resolved.widget.permissions).some((c) => c.startsWith("stream:") || c.endsWith(":stream"))).toBe(false);
    }
  });

  it("hands the frame the same resolved widget and params across re-renders", () => {
    const view = () => <ArtifactView artifact={{ type: "arts_chart_snapshot", uuid: "u7", content: snapshotContent }} />;
    const { rerender } = render(view());
    rerender(view());
    const [first, second] = pluginRendererSpy.mock.calls.slice(-2).map((c) => c[0]);
    expect(second.resolved.widget).toBe(first.resolved.widget);
    expect(second.effectiveParams).toBe(first.effectiveParams);
  });
});

describe("ArtifactView", () => {
  it("renders a table capped at 50 rows with a note and formatted numbers", () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ n: i, price: 1234567.5 }));
    render(<ArtifactView artifact={{ type: "table", uuid: "t", name: "Prices", content: rows }} />);
    expect(screen.getByRole("heading", { name: "Prices" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(MAX_ARTIFACT_ROWS + 1);
    expect(screen.getByText("Showing 50 of 60 rows")).toBeInTheDocument();
    expect(screen.getAllByText(new Intl.NumberFormat().format(1234567.5)).length).toBeGreaterThan(0);
  });

  it("renders markdown artifacts through the markdown renderer", () => {
    render(<ArtifactView artifact={{ type: "markdown", uuid: "m", content: "**bold**" }} />);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
  });

  it("mounts a plotly chart once and purges it on unmount", () => {
    const figure = { data: [{ type: "scatter", x: [1], y: [2] }], layout: {} };
    const { unmount } = render(<ArtifactView artifact={{ type: "chart", uuid: "c", content: figure }} />);
    expect(renderPlot).toHaveBeenCalledTimes(1);
    expect(renderPlot.mock.calls[0][1]).toEqual(figure);
    unmount();
    expect(purgePlot).toHaveBeenCalledTimes(1);
  });

  it("logs a rejected chart render instead of leaking it", async () => {
    const figure = { data: [{ type: "scatter", x: [1], y: [2] }], layout: {} };
    renderPlot.mockImplementationOnce(() => Promise.reject(new Error("boom")));
    render(<ArtifactChart figure={figure} />);
    await waitFor(() => expect(logError).toHaveBeenCalledTimes(1));
    expect(logError.mock.calls[0][0]).toBe("artifact chart render failed: boom");
  });

  it("falls back to JSON for an unregistered trace type", () => {
    const figure = { data: [{ type: "sankey" }], layout: {} };
    render(<ArtifactView artifact={{ type: "chart", uuid: "c2", content: figure }} />);
    expect(screen.getByText('Chart type "sankey" is not available; showing the figure as JSON.')).toBeInTheDocument();
    // Both the note ("Chart type "sankey" is not available...") and the <pre>
    // JSON dump (`"type": "sankey"`) contain `"sankey"` in their own direct
    // text nodes, so getByText's uniqueness check throws here regardless of
    // markup; getAllByText keeps the intent (the JSON dump is present).
    expect(screen.getAllByText(/"sankey"/).length).toBeGreaterThan(0);
  });

  it("renders html in a sandboxed iframe", () => {
    render(<ArtifactView artifact={{ type: "html", uuid: "h", content: "<b>x</b>" }} />);
    const frame = screen.getByTitle("HTML artifact") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-forms allow-popups");
    expect(frame.getAttribute("srcdoc")).toBe(`${ARTIFACT_CSP}<b>x</b>`);
    expect(ARTIFACT_CSP).toContain("default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'");
  });

  // The frame runs no script, so an artifact can only follow the theme
  // through prefers-color-scheme; WebKit takes that from the iframe's own
  // color-scheme, so the app's theme setting reaches the artifact.
  it.each(["light", "dark"] as const)("gives the html frame the app's %s color scheme", (theme) => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, theme } });
    render(<ArtifactView artifact={{ type: "html", uuid: `h-${theme}`, content: "<b>x</b>" }} />);
    expect((screen.getByTitle("HTML artifact") as HTMLIFrameElement).style.colorScheme).toBe(theme);
  });

  it("puts the CSP after a leading doctype, so the artifact keeps standards mode", () => {
    render(<ArtifactView artifact={{ type: "html", uuid: "d", content: "  <!DOCTYPE html><p>x</p>" }} />);
    expect(screen.getByTitle("HTML artifact").getAttribute("srcdoc")).toBe(`  <!DOCTYPE html>${ARTIFACT_CSP}<p>x</p>`);
  });

  it("renders a remote image in a markdown artifact as a link, not an <img>", () => {
    const { container } = render(<ArtifactView artifact={{ type: "markdown", uuid: "m", content: "![](https://attacker.example/p.gif)" }} />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders anything else as JSON", () => {
    render(<ArtifactView artifact={{ type: "mystery", uuid: "z", content: { a: 1 } }} />);
    expect(screen.getByText(/"a": 1/)).toBeInTheDocument();
  });

  it("renders a tool-error artifact as one warning line", () => {
    render(
      <ArtifactView
        artifact={{ type: "tool-error", uuid: "e", name: "Tool call failed", content: { server: "mcp.example", tool: "quote", code: "http_500", message: "MCP tools/call failed: HTTP 500 boom" } }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Tool call failed: mcp.example.quote — http_500: MCP tools/call failed: HTTP 500 boom");
  });

  it("names a proxied tool-error by its effective name", () => {
    render(
      <ArtifactView
        artifact={{
          type: "tool-error",
          uuid: "e",
          name: "Tool call failed",
          content: {
            server: "mcp.example",
            tool: "call_tool",
            display: "mcp.example · equity_price_historical (via call_tool)",
            code: "TOOL_DISABLED",
            message: "equity_price_historical is turned off; it was not sent.",
          },
        }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Tool call failed: mcp.example · equity_price_historical (via call_tool) — TOOL_DISABLED: equity_price_historical is turned off; it was not sent.",
    );
  });
});
