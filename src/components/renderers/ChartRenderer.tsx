// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ColumnFiltersState } from '@tanstack/react-table';
import type { ResolveContext } from '../../lib/dateExpressions';
import { useResolvedFilters, useFilteredRows } from '../../hooks/useTableFilters';
import { tableColumns } from '../../lib/tableColumns';
import { filterKindFor } from '../../lib/tableFiltering';
import { lightFinraFigure } from "../../lib/libreFinra";
import { isPlotlyFigure, rowFigure, rowsOf, type PlotlyFigure } from "../../lib/chartShapes";
import type { ColumnSpec } from "../../lib/types";
import { rowRecipeFigure, type RowChartSpec } from "../../lib/rowChart";
import { logError } from "../../lib/logger";
import { followSunburstLevel, followTreemapLevel, followPlotYAxisTicks, followPlotZoom, purgePlot, REGISTERED_TRACE_TYPES,
  renderPlot, resizePlot, restorePlotZoom, type AxisTickFormatter, type PlotZoomRanges } from "../../lib/plotly";
import { MeshViewport } from "./MeshViewport";
import { prepareMeshView, type MeshCameraMemory } from "../../lib/meshCamera";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useResolvedTheme } from "../../hooks/useResolvedTheme";

// Providers generally theme their own figures. The strict Libre FINRA views
// supply one palette for both modes, so adapt their light presentation locally.
function figureFor(
  data: unknown,
  theme: "dark" | "light",
  columns?: ColumnSpec[],
  chartType?: string,
  rowChart?: RowChartSpec,
  libreFinra?: boolean,
): PlotlyFigure | null {
  if (isPlotlyFigure(data)) return libreFinra && theme === "light" ? lightFinraFigure(data) : data;
  const rows = rowsOf(data);
  if (rows === null) return null;
  return rowChart ? rowRecipeFigure(rows, columns, rowChart, theme) : rowFigure(rows, columns, chartType, theme);
}

// Plotly's own default when a trace omits `type` is "scatter" — which is
// registered — so an untyped trace is treated as scatter here rather than as
// missing or unrecognized.
function traceType(trace: unknown): string {
  if (typeof trace === "object" && trace !== null && "type" in trace) {
    const type = (trace as { type?: unknown }).type;
    if (typeof type === "string") return type;
  }
  return "scatter";
}

/** The first trace type this partial bundle never registered, if any. */
function unregisteredTraceType(figure: PlotlyFigure): string | null {
  return figure.data.map((t) => traceType(t)).find((t) => !REGISTERED_TRACE_TYPES.has(t)) ?? null;
}

export type DrawingSurface = { width: number; height: number };

export function readDrawingSurface(surface: Element): DrawingSurface {
  const box = surface.getBoundingClientRect();
  return { width: box.width || surface.clientWidth, height: box.height || surface.clientHeight };
}

// These installed traces expose the inspection text through mouse hover.
function inspectPlotTaps(plot: HTMLDivElement, kind: 'sankey' | 'annotation' | 'sunburst' | 'treemap') {
  const targetFor = (event: TouchEvent) => {
    if (!(event.target instanceof Element)) return null;
    if (kind === 'sankey') return event.target.closest('.sankey-node, .sankey-link');
    if (kind === 'sunburst') return event.target.closest('.sunburstlayer g.slice');
    if (kind === 'treemap') return event.target.closest('.treemaplayer g.slice');
    return event.target.closest('.annotation-text-g') ? event.target : null;
  };
  let start: { target: Element; touch: Touch; time: number } | undefined;
  let hovered: Element | undefined;
  const moved = (touch: Touch | undefined) => !start || !touch || touch.identifier !== start.touch.identifier
    || Math.hypot(touch.clientX - start.touch.clientX, touch.clientY - start.touch.clientY) > 8;
  function begin(event: TouchEvent) {
    const target = targetFor(event);
    start = target && event.touches.length === 1 ? { target, touch: event.touches[0], time: event.timeStamp } : undefined;
    // D3 installs a scroll-blocking touch drag even on fixed nodes.
    if (target?.classList.contains('sankey-node')) event.stopPropagation();
  }
  function move(event: TouchEvent) {
    if (event.touches.length !== 1 || moved(event.touches[0])) start = undefined;
  }
  function clear() { start = undefined; }
  function end(event: TouchEvent) {
    const target = targetFor(event);
    const touch = event.changedTouches[0];
    const tap = start && start.target === target && !event.touches.length && !moved(touch)
      && event.timeStamp - start.time < 500;
    clear();
    if (!tap || !target || !event.cancelable) return;
    event.preventDefault();
    const mouse = { bubbles: true, clientX: touch.clientX, clientY: touch.clientY };
    if ((kind === 'sunburst' || kind === 'treemap') && hovered === target) {
      target.dispatchEvent(new MouseEvent('click', mouse));
      return;
    }
    if (hovered && hovered !== target && plot.contains(hovered)) hovered.dispatchEvent(new MouseEvent('mouseout', mouse));
    target.dispatchEvent(new MouseEvent('mouseover', mouse));
    target.dispatchEvent(new MouseEvent('mousemove', mouse));
    hovered = target;
  }
  plot.addEventListener('touchstart', begin, { capture: true, passive: true });
  plot.addEventListener('touchmove', move, { passive: true });
  plot.addEventListener('touchcancel', clear);
  plot.addEventListener('touchend', end, { passive: false });
  return () => {
    plot.removeEventListener('touchstart', begin, true);
    plot.removeEventListener('touchmove', move);
    plot.removeEventListener('touchcancel', clear);
    plot.removeEventListener('touchend', end);
  };
}

/**
 * `uirevision` names the question this chart answers — the card's params.
 * While it holds, Plotly.react keeps the user's zoom/pan across a refetch or a
 * theme flip; a new value (new params) resets the view. Absent, the chart
 * keeps one revision for as long as it is mounted.
 */

export type ChartRendererProps = {
  data: unknown;
  uirevision?: string;
  scrollHeight?: number;
  touchScroll?: boolean | 'overflow';
  inspectSankeyOnTouch?: boolean;
  inspectAnnotationsOnTouch?: boolean;
  /** Explicitly sized figures rebuild their layout at the measured width. */
  onPlotWidthChange?: (width: number) => void;
  /** Measure a retained scrolling viewport, even when no figure can be drawn. */
  onViewportWidthChange?: (width: number) => void;
  minPlotWidth?: number;
  /** Measure the actual drawing surface after minimum dimensions and scrollbar gutters. */
  onDrawingSurfaceChange?: (size: DrawingSurface) => void;
  /** An admitted figure may outsize its viewport while its source is stale. */
  retainedSurface?: DrawingSurface;
  formatYAxisTicks?: AxisTickFormatter;
  formatSecondYAxisTicks?: AxisTickFormatter;
  preserveCartesianZoom?: boolean;
  /** Card-owned camera survives a renderer remount. */
  meshCamera?: MeshCameraMemory & { owner: string };
  onSunburstLevelChange?: (id: string) => void;
  onTreemapLevelChange?: (id: string) => void;
  /** The widget's columnsDefs, for their chartDataType. */
  columns?: ColumnSpec[];
  /** The widget's chartView.chartType. */
  chartType?: string;
  /** An explicit saved source recipe; foreign figures and unmarked rows keep their existing paths. */
  rowChart?: RowChartSpec;
  libreFinra?: boolean;
  tableFilters?: ColumnFiltersState;
  dateContext?: ResolveContext;
};
const NO_FILTERS: ColumnFiltersState = [];
export function ChartRenderer(props: ChartRendererProps) {
  // Foreign figures retain their provider-owned layout and data. Ordinary row
  // charts keep the legacy path; only an explicit source recipe opts in.
  return props.rowChart && !isPlotlyFigure(props.data)
    ? <FilteredRecipeChart {...props}/>
    : <ChartCanvas {...props}/>;
}
function FilteredRecipeChart(props: ChartRendererProps) {
  const rows = useMemo(() => rowsOf(props.data) ?? [], [props.data]);
  const columns = useMemo(() => tableColumns(rows, { columns: props.columns ?? [] }), [rows, props.columns]);
  const kinds = useMemo(() => new Map(columns.map(column => [column.field, filterKindFor(column, rows)])), [columns, rows]);
  const filters = useResolvedFilters(props.tableFilters ?? NO_FILTERS, rows, props.dateContext);
  const filtered = useFilteredRows(rows, columns, kinds, filters);
  return <ChartCanvas {...props} data={filtered}/>;
}

function ChartCanvas({
  data,
  uirevision = "chart",
  columns,
  chartType,
  rowChart,
  libreFinra,
  scrollHeight,
  touchScroll = false,
  inspectSankeyOnTouch = false,
  inspectAnnotationsOnTouch = false,
  onPlotWidthChange,
  onViewportWidthChange,
  minPlotWidth,
  onDrawingSurfaceChange,
  retainedSurface,
  formatYAxisTicks,
  formatSecondYAxisTicks,
  preserveCartesianZoom,
  meshCamera,
  onSunburstLevelChange,
  onTreemapLevelChange,
}: ChartRendererProps) {
  const node = useRef<HTMLDivElement | null>(null);
  const localCamera = useRef<MeshCameraMemory["current"]>(null);
  const resolvedTheme = useResolvedTheme();
  const figure = useMemo(
    () => figureFor(data, resolvedTheme, columns, chartType, rowChart, libreFinra),
    [data, resolvedTheme, columns, chartType, rowChart, libreFinra],
  );
  const unregisteredType = useMemo(
    () => (figure ? unregisteredTraceType(figure) : null),
    [figure],
  );
  const drawable = figure && unregisteredType === null ? figure : null;

  // A ref callback, not a plain object ref, because node.current is only
  // backed by a real element while `drawable` is truthy — the render below
  // swaps the div for a <p> otherwise — so tying resize/purge setup to a
  // mount-only effect could miss the node if it first appears on a later
  // render. This callback fires whenever the actual DOM node this div is
  // mounted on is attached or detached, whichever render that happens on.
  //
  // react-grid-layout resizes this element without ever resizing the
  // window, which is the only event plotly's own `responsive: true` listens
  // for; without observing it directly, a chart would keep its old pixel
  // size until the OS window itself was resized.
  //
  // Plotly attaches its own DOM and listeners to the node; without the purge
  // in this cleanup, it keeps them after React drops the element.
  // Only resize when the box ACTUALLY changed. ResizeObserver also fires when
  // plotly redraws its own SVG inside this node -- including on a click -- and
  // Plotly.Plots.resize relayouts, which rebuilds the drag layer. Plotly
  // detects a double-click by counting two clicks within a delay on the SAME
  // drag layer, so an unconditional resize between the two clicks discards the
  // count and "double-click to reset zoom" silently stops working.
  const inspectSunburstOnTouch = !!onSunburstLevelChange;
  const inspectTreemapOnTouch = !!onTreemapLevelChange;
  const attachNode = useCallback((el: HTMLDivElement | null) => {
    node.current = el;
    if (!el) return;
    const stopInspecting = inspectSankeyOnTouch ? inspectPlotTaps(el, 'sankey')
      : inspectAnnotationsOnTouch ? inspectPlotTaps(el, 'annotation')
        : inspectSunburstOnTouch ? inspectPlotTaps(el, 'sunburst')
          : inspectTreemapOnTouch ? inspectPlotTaps(el, 'treemap') : undefined;
    let last = { w: 0, h: 0 };
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      // Rounded: sub-pixel jitter from a redraw is not a resize.
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      if (w === last.w && h === last.h) return;
      if (onPlotWidthChange) {
        if (w > 0 && w !== last.w) onPlotWidthChange(w);
      } else resizePlot(el);
      last = { w, h };
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      stopInspecting?.();
      if (node.current === el) node.current = null;
      // React can immediately reattach the same node, including during a draw.
      queueMicrotask(() => { if (node.current !== el) purgePlot(el); });
    };
  }, [inspectSankeyOnTouch, inspectAnnotationsOnTouch, inspectSunburstOnTouch, inspectTreemapOnTouch, onPlotWidthChange]);

  // Reconciles the existing plot in place via Plotly.react (renderPlot)
  // rather than purging and redrawing on every new `data`/`drawable`
  // identity — that would tear the plot down on every refresh, discarding
  // the user's zoom/pan and defeating the point of Plotly.react. The plot is
  // only ever purged in attachNode's cleanup above, when the node itself
  // goes away (i.e. on unmount).
  const scrolling = scrollHeight !== undefined;
  const coarsePointer = useMediaQuery(scrolling && touchScroll ? "(pointer: coarse)" : null) === true;
  const measureOverflow = coarsePointer && touchScroll === 'overflow';
  const [overflows, setOverflows] = useState(false);
  const coarseScroll = coarsePointer && (touchScroll === true || overflows);
  const draw = useMemo(() => ({
    figure: coarseScroll && drawable ? { ...drawable, layout: { ...drawable.layout, dragmode: false } } : drawable,
    id: Symbol(), uirevision, scrolling,
  }), [drawable, uirevision, scrolling, coarseScroll]);
  const liveDraw = useRef<symbol>(undefined);
  const zoom = useRef<{ revision: string; ranges: PlotZoomRanges }>(undefined);
  useLayoutEffect(() => {
    liveDraw.current = draw.id;
    return () => { liveDraw.current = undefined; };
  }, [draw.id]);
  const [failure, setFailure] = useState<{ id: symbol; message: string }>();
  const hasPlot = Boolean(drawable && failure?.id !== draw.id);
  const measured = Boolean(onViewportWidthChange || onDrawingSurfaceChange);
  const observeViewport = useCallback((viewport: HTMLDivElement | null) => {
    if (!viewport || (!measureOverflow && !onViewportWidthChange && !onDrawingSurfaceChange)) return;
    const surface = viewport.firstElementChild;
    let previousWidth = 0;
    let previousHeight = 0;
    const measure = () => {
      if (measureOverflow) {
        // An old Plotly SVG can still overflow while the CSS surface is
        // shrinking. Its DOM overflow may settle without another resize event.
        // Compare the retained box in the same rounded pixels as CSSOM client dimensions.
        const requiredHeight = Math.max(Math.round(retainedSurface?.height ?? 0),
          (onDrawingSurfaceChange ? surface?.clientHeight : scrollHeight) ?? 0);
        const requiredWidth = Math.max(Math.round(retainedSurface?.width ?? 0),
          onDrawingSurfaceChange ? surface?.clientWidth ?? 0 : viewport.clientWidth);
        setOverflows(hasPlot && (requiredHeight > viewport.clientHeight || requiredWidth > viewport.clientWidth));
      }
      if (viewport.clientWidth > 0) onViewportWidthChange?.(viewport.clientWidth);
      if (surface && onDrawingSurfaceChange) {
        const { width, height } = readDrawingSurface(surface);
        if (width > 0 && height > 0 && (width !== previousWidth || height !== previousHeight)) {
          previousWidth = width;
          previousHeight = height;
          onDrawingSurfaceChange({ width, height });
        }
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    // Plot height changes when the watchlist reflows, even if its viewport stays the same size.
    if (surface && (hasPlot || onDrawingSurfaceChange)) observer.observe(surface);
    return () => observer.disconnect();
  }, [hasPlot, measureOverflow, onDrawingSurfaceChange, onViewportWidthChange, retainedSurface, scrollHeight]);
  useEffect(() => {
    const el = node.current;
    const figure = draw.figure;
    if (!el || !figure) return;
    let active = true;
    let stopFollowingTicks: (() => void) | undefined;
    let stopFollowingLevel: (() => void) | undefined;
    let stopFollowingZoom: (() => void) | undefined;
    let stopFollowingCamera: (() => void) | undefined;
    const current = () => active && liveDraw.current === draw.id && node.current === el && el.isConnected;
    function initialTicks(axis: 'yaxis' | 'yaxis2', side: 'l' | 'r') {
      const value = figure?.layout[axis] as { range?: number[]; tickvals?: number[]; ticktext?: string[] } | undefined;
      if (value?.range && value.tickvals && value.ticktext) return {
        range: value.range, tickvals: value.tickvals, ticktext: value.ticktext,
        ...(formatSecondYAxisTicks && { margin: (figure?.layout.margin as Partial<{ l: number; r: number }> | undefined)?.[side] }),
      };
    }
    const firstTicks = formatYAxisTicks && initialTicks('yaxis', 'l');
    const secondTicks = formatSecondYAxisTicks && initialTicks('yaxis2', 'r');
    const failDraw = (error: unknown) => {
      if (!current()) return;
      active = false;
      stopFollowingTicks?.();
      stopFollowingLevel?.();
      stopFollowingZoom?.();
      stopFollowingCamera?.();
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 400);
      void logError(`chart render failed: ${message}`);
      setFailure({ id: draw.id, message });
    };
    const render = async () => {
      try {
        // Measured worker figures can be redrawn both for viewport changes and
        // touch mode. Plotly mutates nested ranges during gestures and react.
        const chart = onDrawingSurfaceChange ? { ...figure, layout: structuredClone(figure.layout) } : figure;
        const camera = meshCamera ?? localCamera;
        const view = prepareMeshView(chart, JSON.stringify([meshCamera?.owner, draw.uirevision]), camera);
        await renderPlot(el, view?.figure ?? chart, draw.uirevision);
        if (!current()) return;
        stopFollowingCamera = view?.follow(el);
        if (preserveCartesianZoom) {
          if (zoom.current?.revision !== draw.uirevision) zoom.current = { revision: draw.uirevision, ranges: {} };
          const { ranges } = zoom.current;
          stopFollowingZoom = followPlotZoom(el, ranges);
          await restorePlotZoom(el, ranges);
          if (!current()) return;
        }
        if (onSunburstLevelChange) {
          stopFollowingLevel = followSunburstLevel(el, onSunburstLevelChange);
        } else if (onTreemapLevelChange) {
          stopFollowingLevel = followTreemapLevel(el, id => { if (current()) onTreemapLevelChange(id); });
        }
        if (formatYAxisTicks && firstTicks) {
          const second = formatSecondYAxisTicks && secondTicks ? { initial: secondTicks, format: formatSecondYAxisTicks } : undefined;
          stopFollowingTicks = followPlotYAxisTicks(el, formatYAxisTicks, firstTicks, failDraw, second);
          if (!active) stopFollowingTicks();
        }
      } catch (error) { failDraw(error); }
    };
    void render();
    return () => { active = false; stopFollowingTicks?.(); stopFollowingLevel?.(); stopFollowingZoom?.(); stopFollowingCamera?.(); };
  }, [draw, formatYAxisTicks, formatSecondYAxisTicks, onDrawingSurfaceChange, onSunburstLevelChange, onTreemapLevelChange, preserveCartesianZoom, meshCamera]);

  const problem = failure?.id === draw.id ? <p role="alert">Chart could not be drawn. {failure.message}</p>
    : !figure ? (measured ? null : <p className="empty-state">Nothing chartable in this payload.</p>)
      : unregisteredType !== null ? <p className="empty-state">
        This chart needs a trace type this build does not include: {unregisteredType}.
      </p> : null;
  const surfaceStyle = scrolling ? { height: scrollHeight, minWidth: minPlotWidth } : undefined;
  const plot = hasPlot
    ? <div className="chart-plot" ref={attachNode} data-testid="chart-plot" style={surfaceStyle}/>
    : onDrawingSurfaceChange ? <div className="chart-plot chart-surface-placeholder" aria-hidden="true" style={surfaceStyle}/>
    : problem;
  if (!scrolling && hasPlot && drawable?.data.some(trace => traceType(trace) === "mesh3d")) {
    return <MeshViewport figure={drawable}>{plot}</MeshViewport>;
  }
  if (!scrolling || (!measured && !hasPlot)) return plot;
  const viewportClass = 'chart-scroll-viewport' + (measured ? ' chart-scroll-viewport--measured' : '')
    + (measureOverflow && overflows ? ' chart-scroll-viewport--touch-scroll' : '')
    + (minPlotWidth ? ' chart-scroll-viewport--wide' : '');
  // Plotly handles a tap on touchend. A second synthetic mouse sequence clears its hover label.
  return <>{onDrawingSurfaceChange && problem}<div className={viewportClass} ref={observeViewport}
    onTouchEnd={coarseScroll && !inspectSankeyOnTouch && !inspectAnnotationsOnTouch && !inspectSunburstOnTouch && !inspectTreemapOnTouch ? event => event.preventDefault() : undefined}>{plot}</div></>;
}
