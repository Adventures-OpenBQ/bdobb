// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real HTTP for the off-tab source test below; no other test here has a backend to reach.
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: globalThis.fetch }));
vi.mock("../lib/plotly", () => ({
  renderPlot: () => Promise.resolve(),
  purgePlot: () => {},
  REGISTERED_TRACE_TYPES: new Set(["scatter", "candlestick"]),
}));

vi.mock("react-grid-layout", () => ({
  default: ({
    children,
    onLayoutChange,
    layout,
    resizeHandles,
    className,
    isDraggable,
    isResizable,
    margin,
    containerPadding,
  }: {
    children: React.ReactNode;
    onLayoutChange: (l: unknown[]) => void;
    layout: unknown[];
    resizeHandles?: string[];
    className?: string;
    isDraggable?: boolean;
    isResizable?: boolean;
    margin?: [number, number];
    containerPadding?: [number, number];
  }) => {
    // The real react-grid-layout calls onLayoutChange unconditionally from
    // componentDidMount, with a layout that (after its own normalization)
    // is content-equal to what was passed in as the `layout` prop. This
    // stub reproduces that so DashboardGrid's own unchanged-layout guard is
    // exercised the same way it would be against the real library, without
    // pulling in the real library's drag machinery.
    useEffect(() => {
      onLayoutChange(layout);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
      <div
        data-testid="grid"
        className={className}
        data-layout={JSON.stringify(layout)}
        data-resize-handles={JSON.stringify(resizeHandles ?? null)}
        data-draggable={String(isDraggable)}
        data-resizable={String(isResizable)}
        data-margin={JSON.stringify(margin ?? null)}
        data-container-padding={JSON.stringify(containerPadding ?? null)}
      >
        <button
          type="button"
          onClick={() =>
            onLayoutChange([
              { i: "c1", x: 5, y: 1, w: 10, h: 4 },
              { i: "c2", x: 0, y: 6, w: 8, h: 3 },
            ])
          }
        >
          simulate drag stop
        </button>
        {children}
      </div>
    );
  },
  // DashboardGrid wraps the default export in WidthProvider, which measures
  // its container's width in the real DOM. jsdom has no layout engine, so
  // there is nothing meaningful to measure here and the stub above doesn't
  // consume a `width` prop anyway — an identity pass-through keeps this a
  // test of our wiring, not of container measurement.
  WidthProvider: (Component: unknown) => Component,
}));

import { __resetLoggerForTests } from "../lib/logger";
import { DEFAULT_SETTINGS } from "../lib/settingsFile";
import { useDashboardStore } from "../stores/dashboardStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useWidgetRegistryStore } from "../stores/widgetRegistryStore";
import { __read, __reset as __resetFs } from "../test/memfs";
import { card as makeCard, widget as makeWidget } from "../test/fixtures";
import { DashboardGrid } from "./DashboardGrid";
import { TableExecutionRuntime } from "./TableExecutionRuntime";
import { tableExecutionStore } from "../stores/tableExecutionStore";
import { useBackendsStore } from "../stores/backendsStore";
import { backend } from "../test/fixtures";
import { startMockServer } from "../test/mockServer";
import { Boundary } from "../test/tableWorkerBoundary";

const card = (id: string, y: number) =>
  makeCard({ id, widgetId: "w1", layout: { x: 0, y, w: 20, h: 9 } });

// Several tests below replace store actions with a vi.fn() via setState.
// vi.restoreAllMocks() does not undo that (it only reverts vi.spyOn spies),
// so the real actions are captured once at module load and reinstated here
// before every test.
const REAL_ACTIONS = {
  updateLayouts: useDashboardStore.getState().updateLayouts,
  removeCard: useDashboardStore.getState().removeCard,
};

beforeEach(() => {
  __resetLoggerForTests();
  __resetFs();
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, draft: null });
  useWidgetRegistryStore.setState({
    widgets: [makeWidget({ id: "w1", name: "Price History", endpoint: "equity/price" })],
  });
  useDashboardStore.setState({
    ...REAL_ACTIONS,
    dashboards: [
      { id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards: [card("c1", 0), card("c2", 9)] }] },
    ],
    activeId: "d1",
    activeTabId: "t1",
    maximizedCardId: null,
  });
});

describe("DashboardGrid", () => {
  it("renders one card per dashboard card", () => {
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("keeps a throw outside a card's body to that one card, not the whole grid", () => {
    // WidgetCard's own boundary wraps only its body; anything above it -- the
    // header's controls, WidgetTabs, WidgetFormPanel -- would otherwise reach
    // App's boundary for the whole dashboard. The widget lookup stands in for
    // all of them: it is the first thing a card renders.
    const realFind = useWidgetRegistryStore.getState().find;
    useWidgetRegistryStore.setState({
      find: (backendId, widgetId) => {
        if (widgetId === "w-bad") throw new Error("the header exploded");
        return realFind(backendId, widgetId);
      },
    });
    useDashboardStore.setState({
      dashboards: [
        {
          id: "d1",
          name: "Main",
          tabs: [
            {
              id: "t1",
              name: "Main",
              cards: [card("c1", 0), makeCard({ id: "c2", widgetId: "w-bad", layout: { x: 0, y: 9, w: 20, h: 9 } })],
            },
          ],
        },
      ],
    });
    // React reports every error a boundary catches to console.error as well.
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<DashboardGrid onOpenLibrary={() => {}} />);

      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.getByText("the header exploded")).toBeInTheDocument();
    } finally {
      quiet.mockRestore();
      useWidgetRegistryStore.setState({ find: realFind });
    }
  });

  it("derives the layout array from the cards", () => {
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    const layout = JSON.parse(screen.getByTestId("grid").dataset.layout ?? "[]");
    expect(layout).toEqual([
      { i: "c1", x: 0, y: 0, w: 20, h: 9 },
      { i: "c2", x: 0, y: 9, w: 20, h: 9 },
    ]);
  });

  it("does not persist a write when the grid reports the same layout back unchanged (e.g. on mount)", async () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });

    render(<DashboardGrid onOpenLibrary={() => {}} />);

    expect(updateLayouts).not.toHaveBeenCalled();
  });

  it("issues one batched updateLayouts per layout change", async () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });

    render(<DashboardGrid onOpenLibrary={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /simulate drag stop/i }));

    await waitFor(() => expect(updateLayouts).toHaveBeenCalledTimes(1));
    expect(updateLayouts).toHaveBeenCalledWith([
      { i: "c1", x: 5, y: 1, w: 10, h: 4 },
      { i: "c2", x: 0, y: 6, w: 8, h: 3 },
    ]);
  });

  it("removes a card when its close button is clicked", async () => {
    const removeCard = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ removeCard });

    render(<DashboardGrid onOpenLibrary={() => {}} />);
    const closeButtons = screen.getAllByRole("button", { name: /remove card/i });
    await userEvent.click(closeButtons[0]);

    await waitFor(() => expect(removeCard).toHaveBeenCalledWith("c1"));
  });

  it("shows an empty state when no dashboard is active", () => {
    useDashboardStore.setState({ dashboards: [], activeId: null });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByText(/no dashboard selected/i)).toBeInTheDocument();
  });

  it("logs a rejected updateLayouts write via the catch block, proving it actually ran", async () => {
    // updateLayouts persists optimistically but still returns a promise that
    // can reject on a failed disk write; the grid must catch it (and log it)
    // rather than let it surface as an unhandled rejection.
    //
    // Asserting only `toHaveBeenCalledTimes(1)` here would duplicate the
    // batching test above without proving the try/catch exists: in Vitest
    // 2.1.9, a bare `void updateLayouts(...)` with no try/catch produces an
    // identical call count and does NOT trip the unhandled-rejection
    // detector for this call shape (verified empirically while building
    // this test — see task-15-report.md). So instead this asserts on the
    // real, observable side effect of the catch block running: an ERROR
    // line landing in the (fake) log file. If the try/catch were removed,
    // this line would never be written and the test would fail — that is
    // the containment net a call-count assertion alone cannot provide.
    const updateLayouts = vi.fn().mockRejectedValue(new Error("disk full"));
    useDashboardStore.setState({ updateLayouts });

    render(<DashboardGrid onOpenLibrary={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /simulate drag stop/i }));

    await waitFor(() => {
      const log = __read("logs/bdobb.log") ?? "";
      expect(log).toContain("ERROR");
      expect(log).toContain("failed to persist layout change");
    });
  });

  it("shows a tab bar for the active dashboard's tabs", () => {
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByRole("tab", { name: "Main" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows an empty state, but still offers the tab bar's Add button, when the active dashboard has zero tabs", () => {
    useDashboardStore.setState({
      dashboards: [{ id: "d1", name: "Main", tabs: [] }],
      activeId: "d1",
      activeTabId: null,
    });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByText(/no tab selected/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add tab" })).toBeInTheDocument();
  });

  it("renders cards only from the active tab, not another tab on the same dashboard", () => {
    useDashboardStore.setState({
      dashboards: [
        {
          id: "d1",
          name: "Main",
          tabs: [
            { id: "t1", name: "First", cards: [card("c1", 0)] },
            { id: "t2", name: "Second", cards: [card("c2", 0), card("c3", 9)] },
          ],
        },
      ],
      activeId: "d1",
      activeTabId: "t2",
    });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("passes no resizeHandles prop by default, leaving react-grid-layout's own single-handle default", () => {
    useDashboardStore.setState({
      dashboards: [{ id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards: [] }] }],
      activeId: "d1",
      activeTabId: "t1",
    });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-resize-handles", "null");
  });

  it("passes all four corner handles when cornerDragHandles is on", () => {
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, cornerDragHandles: true },
    });
    useDashboardStore.setState({
      dashboards: [{ id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards: [] }] }],
      activeId: "d1",
      activeTabId: "t1",
    });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute(
      "data-resize-handles",
      JSON.stringify(["nw", "ne", "sw", "se"]),
    );
  });

  it("takes the grid gap from widgetGap, on both axes", () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 25 } });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-margin", JSON.stringify([25, 25]));
  });

  it("follows a later change to widgetGap", () => {
    const { rerender } = render(<DashboardGrid onOpenLibrary={() => {}} />);
    // The default is react-grid-layout's own 10, so an untouched install is
    // spaced exactly as it was before the setting existed.
    expect(screen.getByTestId("grid")).toHaveAttribute("data-margin", JSON.stringify([10, 10]));

    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 1 } });
    rerender(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-margin", JSON.stringify([1, 1]));
  });

  it("previews a staged widgetGap draft before it is committed", () => {
    // Staged, not saved: `settings.widgetGap` stays at the default while the
    // draft carries the preview value, so this only passes if DashboardGrid
    // reads the gap through selectEffective rather than s.settings directly.
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS },
      draft: { snapshot: { ...DEFAULT_SETTINGS }, patch: { widgetGap: 30 } },
    });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-margin", JSON.stringify([30, 30]));
  });

  it("pins containerPadding at today's 10px, so the gap slider moves only the gap", () => {
    // Left unset, react-grid-layout falls back to `margin` for the outer
    // padding, and the slider would drag the grid's edge inset along with
    // the gap. Passing it explicitly keeps the first card 10px off the
    // container edge at every gap.
    const { rerender } = render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute(
      "data-container-padding",
      JSON.stringify([10, 10]),
    );

    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 25 } });
    rerender(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid")).toHaveAttribute(
      "data-container-padding",
      JSON.stringify([10, 10]),
    );
  });

  it("adds the corner-handles class when cornerDragHandles is on, and omits it when off", () => {
    useDashboardStore.setState({
      dashboards: [{ id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards: [] }] }],
      activeId: "d1",
      activeTabId: "t1",
    });

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, cornerDragHandles: true },
    });
    const { rerender } = render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid").className).toBe("dashboard-grid dashboard-grid-corner-handles");

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, cornerDragHandles: false },
    });
    rerender(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(screen.getByTestId("grid").className).toBe("dashboard-grid");
  });

  it("puts card-maximized on the maximized card's GRID ITEM, and on no other item", () => {
    useDashboardStore.setState({ maximizedCardId: "c2" });
    render(<DashboardGrid onOpenLibrary={() => {}} />);

    const maximized = document.querySelectorAll(".card-maximized");
    expect(maximized).toHaveLength(1);
    // The wrapper react-grid-layout clones into the .react-grid-item, NOT the
    // card inside it: the item is the transformed element, and a fixed
    // descendant of it would be laid out against it rather than the viewport.
    expect(maximized[0]).not.toHaveClass("widget-card");
    expect(maximized[0].querySelector(".widget-card")).not.toBeNull();
  });

  it("disables drag and resize on the maximized card's layout item only", () => {
    useDashboardStore.setState({ maximizedCardId: "c2" });
    render(<DashboardGrid onOpenLibrary={() => {}} />);

    const layout = JSON.parse(screen.getByTestId("grid").dataset.layout ?? "[]");
    // Per item, off the layout object -- react-grid-layout reads
    // l.isDraggable/l.isResizable there, not off the child. A maximized card
    // is not where its grid slot is, so a drag would move a slot nobody sees.
    expect(layout).toEqual([
      { i: "c1", x: 0, y: 0, w: 20, h: 9 },
      { i: "c2", x: 0, y: 9, w: 20, h: 9, isDraggable: false, isResizable: false },
    ]);
  });
});

describe("viewer mode", () => {
  it("passes isDraggable and isResizable false, so nothing can be moved or resized", () => {
    render(<DashboardGrid onOpenLibrary={vi.fn()} viewer />);

    const grid = screen.getByTestId("grid");
    expect(grid).toHaveAttribute("data-draggable", "false");
    expect(grid).toHaveAttribute("data-resizable", "false");
  });

  it("leaves both enabled in the main window", () => {
    render(<DashboardGrid onOpenLibrary={vi.fn()} />);

    const grid = screen.getByTestId("grid");
    expect(grid).toHaveAttribute("data-draggable", "true");
    expect(grid).toHaveAttribute("data-resizable", "true");
  });

  it("renders no card Remove button", () => {
    render(<DashboardGrid onOpenLibrary={vi.fn()} viewer />);
    expect(screen.queryByRole("button", { name: "Remove card" })).not.toBeInTheDocument();
  });
});

describe("pinned cards (v8)", () => {
  // jsdom has no PointerEvent, so fireEvent.pointerMove would carry no
  // clientY; a MouseEvent stands in -- it has the same coordinate fields.
  beforeAll(() => {
    if (!("PointerEvent" in window)) (window as unknown as { PointerEvent: unknown }).PointerEvent = MouseEvent;
  });

  const pinned = (id: string, y: number, edge: "top" | "bottom", over: Partial<ReturnType<typeof makeCard>> = {}) =>
    ({ ...card(id, y), pinned: edge, ...over });

  function seed(cards: ReturnType<typeof makeCard>[]) {
    useDashboardStore.setState({
      dashboards: [{ id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards }] }],
      activeId: "d1",
      activeTabId: "t1",
    });
  }

  it("renders a pinned card in its band, not in the grid, and leaves it out of the layout", () => {
    seed([card("c1", 0), pinned("c2", 9, "bottom"), pinned("c3", 18, "top")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);

    const grid = screen.getByTestId("grid");
    expect(JSON.parse(grid.dataset.layout ?? "[]")).toEqual([{ i: "c1", x: 0, y: 0, w: 20, h: 9 }]);
    expect(grid.querySelectorAll(".widget-card")).toHaveLength(1);
    expect(document.querySelector(".card-dock-top .widget-card")).not.toBeNull();
    expect(document.querySelector(".card-dock-bottom .widget-card")).not.toBeNull();
    // Top band before the grid, bottom band after it.
    const top = document.querySelector(".card-dock-top")!;
    const bottom = document.querySelector(".card-dock-bottom")!;
    expect(top.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(grid.compareDocumentPosition(bottom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("scrolls the grid in its own region, with the bands outside it", () => {
    seed([card("c1", 0), pinned("c2", 9, "bottom"), pinned("c3", 18, "top")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    const scroll = document.querySelector(".dashboard-scroll")!;
    expect(scroll.querySelector("[data-testid='grid']")).not.toBeNull();
    expect(scroll.querySelector(".card-dock")).toBeNull();
    expect(document.querySelectorAll(".card-dock")).toHaveLength(2);
  });

  it("sizes the band from the card's grid height and the widget gap, and lets a minimized one collapse", () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 6 } });
    seed([pinned("c1", 0, "top"), pinned("c2", 9, "bottom", { minimized: true })]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    // h 9: 9 * 20 + 8 * 6 = 228
    expect(document.querySelector<HTMLElement>(".card-dock-top")!.style.height).toBe("228px");
    expect(document.querySelector<HTMLElement>(".card-dock-bottom")!.style.height).toBe("");
  });

  it("puts card-maximized on the band when the pinned card is maximized, and offers no grip there", () => {
    seed([card("c1", 0), pinned("c2", 9, "bottom")]);
    useDashboardStore.setState({ maximizedCardId: "c2" });
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(document.querySelector(".card-dock-bottom")).toHaveClass("card-maximized");
    expect(document.querySelectorAll(".card-maximized")).toHaveLength(1);
    expect(document.querySelector(".card-dock-handle")).toBeNull();
  });

  it("lets the first card win when a stored file carries two on one edge, and treats a non-edge as unpinned", () => {
    seed([pinned("c1", 0, "top"), pinned("c2", 9, "top"), { ...card("c3", 18), pinned: "left" as never }]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(document.querySelectorAll(".card-dock")).toHaveLength(1);
    expect(JSON.parse(screen.getByTestId("grid").dataset.layout ?? "[]").map((l: { i: string }) => l.i)).toEqual(["c2", "c3"]);
  });

  it("removes a pinned card through the same remove path", async () => {
    const removeCard = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ removeCard });
    seed([pinned("c1", 0, "top")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /remove card/i }));
    await waitFor(() => expect(removeCard).toHaveBeenCalledWith("c1"));
  });

  it("shows the bands of the dashboard a tile names, not the focused one", () => {
    useDashboardStore.setState({
      dashboards: [
        { id: "d1", name: "Main", tabs: [{ id: "t1", name: "Main", cards: [card("c1", 0)] }] },
        { id: "d2", name: "Tile", tabs: [{ id: "t2", name: "Tile", cards: [pinned("c9", 0, "bottom")] }] },
      ],
      activeId: "d1",
      activeTabIds: { d1: "t1", d2: "t2" },
    });
    render(<DashboardGrid dashboardId="d2" onOpenLibrary={() => {}} />);
    expect(document.querySelectorAll(".card-dock-bottom .widget-card")).toHaveLength(1);
  });

  it("puts the grip on the band's inner edge only", () => {
    seed([pinned("c1", 0, "top"), pinned("c2", 9, "bottom")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    expect(document.querySelector(".card-dock-top .card-dock-handle")).toHaveClass("card-dock-handle-bottom");
    expect(document.querySelector(".card-dock-bottom .card-dock-handle")).toHaveClass("card-dock-handle-top");
    expect(screen.getAllByRole("separator", { name: "Resize pinned card" })).toHaveLength(4);
  });

  it("offers no grip in the viewer window or on a minimized band", () => {
    seed([pinned("c1", 0, "top"), { ...pinned("c2", 9, "bottom"), minimized: true }]);
    render(<DashboardGrid onOpenLibrary={() => {}} viewer />);
    expect(document.querySelector(".card-dock-handle")).toBeNull();
  });

  it("dragging a bottom band's top edge up grows it, live, then persists the new height in rows", async () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 10 } });
    seed([card("c1", 0), pinned("c2", 9, "bottom")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    updateLayouts.mockClear();
    const [handle] = screen.getAllByRole("separator", { name: "Resize pinned card" });
    const dock = document.querySelector<HTMLElement>(".card-dock-bottom")!;
    expect(dock.style.height).toBe("260px"); // 9 * 20 + 8 * 10

    // One row is 30px (20 + the 10px gap). 65px up rounds to two rows more.
    fireEvent.pointerDown(handle, { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 435, pointerId: 1 });
    expect(dock.style.height).toBe("320px"); // 11 rows
    fireEvent.pointerUp(handle, { clientY: 435, pointerId: 1 });

    await waitFor(() => expect(updateLayouts).toHaveBeenCalledTimes(1));
    expect(updateLayouts).toHaveBeenCalledWith([{ i: "c2", x: 0, y: 9, w: 20, h: 11 }]);
  });

  it("a top band grows as its bottom edge moves down, and never below two rows", async () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });
    seed([pinned("c1", 0, "top"), card("c2", 9)]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    const [handle] = screen.getAllByRole("separator", { name: "Resize pinned card" });

    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 160, pointerId: 1 }); // +60px = +2 rows at gap 10
    fireEvent.pointerUp(handle, { clientY: 160, pointerId: 1 });
    await waitFor(() => expect(updateLayouts).toHaveBeenCalledWith([{ i: "c1", x: 0, y: 0, w: 20, h: 11 }]));

    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 2 });
    fireEvent.pointerMove(handle, { clientY: -900, pointerId: 2 });
    fireEvent.pointerUp(handle, { clientY: -900, pointerId: 2 });
    await waitFor(() => expect(updateLayouts).toHaveBeenLastCalledWith([{ i: "c1", x: 0, y: 0, w: 20, h: 2 }]));
  });

  it("the drag stops at 40% of the dashboard area, and a card taller than that starts from the cap", async () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, widgetGap: 10 } });
    seed([card("c1", 0), pinned("c2", 9, "bottom"), { ...pinned("c3", 20, "top"), layout: { x: 0, y: 20, w: 20, h: 40 } }]);
    const area = document.body.appendChild(document.createElement("div"));
    area.className = "dashboard-area";
    // 40% of 1000 is 400px; a row is 30px, so 13 rows (13 * 20 + 12 * 10 = 380).
    Object.defineProperty(area, "clientHeight", { value: 1000, configurable: true });
    render(<DashboardGrid onOpenLibrary={() => {}} />, { container: area });
    updateLayouts.mockClear();
    const [top, , bottom] = screen.getAllByRole("separator", { name: "Resize pinned card" });

    fireEvent.pointerDown(bottom, { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(bottom, { clientY: 100, pointerId: 1 }); // +400px would be 22 rows
    expect(document.querySelector<HTMLElement>(".card-dock-bottom")!.style.height).toBe("380px");
    fireEvent.pointerUp(bottom, { clientY: 100, pointerId: 1 });
    await waitFor(() => expect(updateLayouts).toHaveBeenCalledWith([{ i: "c2", x: 0, y: 9, w: 20, h: 13 }]));

    // h 40 is shown at 13 rows; one row up from there is 12, not 39.
    fireEvent.pointerDown(top, { clientY: 500, pointerId: 2 });
    fireEvent.pointerMove(top, { clientY: 470, pointerId: 2 });
    fireEvent.pointerUp(top, { clientY: 470, pointerId: 2 });
    await waitFor(() => expect(updateLayouts).toHaveBeenLastCalledWith([{ i: "c3", x: 0, y: 20, w: 20, h: 12 }]));
    area.remove();
  });

  it("a release without movement persists nothing", () => {
    const updateLayouts = vi.fn().mockResolvedValue(undefined);
    useDashboardStore.setState({ updateLayouts });
    seed([pinned("c1", 0, "top")]);
    render(<DashboardGrid onOpenLibrary={() => {}} />);
    updateLayouts.mockClear();
    const [handle] = screen.getAllByRole("separator", { name: "Resize pinned card" });
    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 100, pointerId: 1 });
    expect(updateLayouts).not.toHaveBeenCalled();
  });
});

describe("DashboardGrid backend table source on another tab", () => {
  it.each(["table", "aggrid-table"])("a linked table resolves from an off-tab %s source with one request", async (type) => {
    vi.stubGlobal("Worker", Boundary);
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const rows = [{ region: "A", revenue: 10 }, { region: "B", revenue: 20 }];
    const payload = type === "aggrid-table" ? { columnDefs: [{ field: "region" }, { field: "revenue" }], rowData: rows } : rows;
    const s = await startMockServer({ "/prices": payload });
    try {
      useBackendsStore.setState({ backends: [backend({ baseUrl: s.url })], statuses: { b1: "online" } });
      useWidgetRegistryStore.getState().seedBuiltins();
      useWidgetRegistryStore.setState((st) => ({ widgets: [...st.widgets, makeWidget({ id: "prices", type, endpoint: "prices" })] }));
      const source = makeCard({ id: "src", widgetId: "prices" });
      const child = makeCard({ id: "child", widgetId: "linked_table", backendId: "builtin", linkedSource: { kind: "widget", sourceWidgetId: "src" } });
      useDashboardStore.setState({
        dashboards: [{ id: "d1", name: "Main", tabs: [{ id: "a", name: "Summary", cards: [child] }, { id: "b", name: "Data", cards: [source] }] }],
        activeId: "d1",
        activeTabId: "a",
      });
      render(<><TableExecutionRuntime /><DashboardGrid onOpenLibrary={() => {}} /></>);
      await waitFor(() => expect(tableExecutionStore.readView("d1", "child").status).toBe("ready"));
      const view = tableExecutionStore.readView("d1", "child");
      const actual = await tableExecutionStore.readExecutor("d1", "child")!.chartData(view.active!, ["region", "revenue"], new AbortController().signal);
      expect(actual.rows.map(row => row.values)).toEqual(rows);
      expect(s.requests.filter((r) => r.path === "/prices")).toHaveLength(1);
      // Visiting tab B mounts the real card, which fetches; the headless runner
      // has stood down, so that is one more request, not two.
      act(() => useDashboardStore.setState({ activeTabId: "b" }));
      await waitFor(() => expect(s.requests.filter((r) => r.path === "/prices")).toHaveLength(2));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
      expect(s.requests.filter((r) => r.path === "/prices")).toHaveLength(2);
    } finally {
      tableExecutionStore.disposeDashboard("d1");
      vi.unstubAllGlobals();
      await s.close();
    }
  });
});

describe("DashboardGrid symbol group fed from another tab (spec 2026-11-13)", () => {
  it("runs a group's backend source headless and writes its column into the group", async () => {
    vi.stubGlobal("Worker", Boundary);
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const s = await startMockServer({ "/prices": [{ ticker: "aapl", revenue: 10 }, { ticker: "msft", revenue: 20 }] });
    try {
      useBackendsStore.setState({ backends: [backend({ baseUrl: s.url })], statuses: { b1: "online" } });
      useWidgetRegistryStore.getState().seedBuiltins();
      useWidgetRegistryStore.setState((st) => ({ widgets: [...st.widgets, makeWidget({ id: "prices", type: "table", endpoint: "prices" })] }));
      useDashboardStore.setState({
        dashboards: [{
          id: "d1", name: "Main",
          groups: [{ id: "g", name: "Watch", paramName: "symbol", groupType: "symbol", value: "OLD", source: { sourceWidgetId: "src", columnId: "ticker" } }],
          tabs: [{ id: "a", name: "Summary", cards: [] }, { id: "b", name: "Data", cards: [makeCard({ id: "src", widgetId: "prices" })] }],
        }],
        activeId: "d1",
        activeTabId: "a",
      });
      render(<DashboardGrid onOpenLibrary={() => {}} />);
      await waitFor(() => expect(useDashboardStore.getState().dashboards[0].groups![0].value).toBe("AAPL,MSFT"));
      expect(s.requests.filter((r) => r.path === "/prices")).toHaveLength(1);
    } finally {
      tableExecutionStore.disposeDashboard("d1");
      vi.unstubAllGlobals();
      await s.close();
    }
  });
});
