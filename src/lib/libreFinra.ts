// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { CARD_BG, GRID, TEXT, type PlotlyFigure } from "./chartShapes";
import { isRecord } from "./isRecord";
import type { WidgetDef } from "./types";

/** These two Libre views share a strict endpoint and a fixed dark Plotly palette. */
export function isLibreFinraChart(widget?: WidgetDef): boolean {
  return (widget?.type === "chart" || widget?.type === "plotly")
    && (widget.id === "x_short_volume" || widget.id === "x_darkpool_ats")
    && /^\/?x\/short_volume$/.test(widget.endpoint)
    && !widget.params.some(p => p.paramName === "theme");
}

// Adapt Libre's presentation colors only. Series colors encode financial meaning.
const lightInk = new Map([
  ["#f0efec", TEXT.light], ["#c3c2b7", "#374151"], ["#898781", "#525c69"],
  ["#2c2c2a", GRID.light], ["#383835", "#a5afbc"], ["#222220", "#ffffff"],
  ["rgba(26,26,25,0.75)", "rgba(255,255,255,0.85)"],
]);

function lightStyle(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
    if (key === "font") return [key, lightStyle(entry)];
    return [key, key.endsWith("color") && typeof entry === "string" ? lightInk.get(entry) ?? entry : entry];
  }));
}

export function lightFinraFigure(figure: PlotlyFigure): PlotlyFigure {
  const layout = { ...figure.layout };
  for (const key of ["font", "legend", "hoverlabel", "xaxis", "yaxis", "yaxis2", "yaxis3"]) {
    if (key in layout) layout[key] = lightStyle(layout[key]);
  }
  if (Array.isArray(layout.annotations)) layout.annotations = layout.annotations.map(lightStyle);
  const data = figure.data.map(trace => isRecord(trace) && trace.name === "Close"
    ? { ...trace, line: lightStyle(trace.line) } : trace);
  return { ...figure, layout, data };
}

// Plotly 2.4.0 treats a transparent background as an authored palette. Its
// isolated frame has its own canvas, so use the host card color for that fill.
export function pluginFinraFigure(figure: PlotlyFigure, mode: "dark" | "light"): PlotlyFigure {
  const display = mode === "light" ? lightFinraFigure(figure) : figure;
  const layout = { ...display.layout };
  for (const key of ["paper_bgcolor", "plot_bgcolor"]) {
    const color = layout[key];
    if (color === undefined || color === "transparent" || color === "rgba(0,0,0,0)") {
      layout[key] = CARD_BG[mode];
    }
  }
  return { ...display, layout };
}
