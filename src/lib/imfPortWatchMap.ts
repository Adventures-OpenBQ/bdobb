// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { isPlotlyFigure } from "./chartShapes";
import { isRecord } from "./isRecord";

import { numbers, plain } from "./plotlyChartFields";

type EventPoint = { lat: number; lon: number; radius: number; details: string };
type EventLayer = { id: string; kind: "points"; name: string; pointColor: string; points: EventPoint[]; opacity?: number };

export function imfPortWatchMap(id: string | undefined, figure: unknown) {
  if (id !== "imf_portwatch_disruptions_map_imf_obb_chart" || !isPlotlyFigure(figure)) return null;
  const layers: EventLayer[] = [];
  for (const trace of figure.data) {
    if (!isRecord(trace) || trace.type !== "scattergeo" || trace.mode !== "markers" ||
        typeof trace.name !== "string" || !isRecord(trace.marker)) return null;
    const {color, opacity} = trace.marker;
    if (typeof color !== "string" || !/^#[a-f0-9]{6}$/i.test(color)) return null;
    const lat = numbers(trace.lat), lon = numbers(trace.lon), size = numbers(trace.marker.size);
    const details = trace.customdata;
    if (!lat || !lon || !size || !Array.isArray(details) ||
        [lon, size, details].some(values => values.length !== lat.length)) return null;
    const points: EventPoint[] = [];
    for (let i = 0; i < lat.length; i++) {
      const row = details[i];
      if (!Array.isArray(row) || typeof row[0] !== "string" ||
          Math.abs(lat[i]) > 90 || Math.abs(lon[i]) > 180 || size[i] < 0) return null;
      points.push({lat:lat[i], lon:lon[i], radius:size[i] / 2, details:plain(row[0])});
    }
    layers.push({id:`alert-${layers.length}`, kind:"points", name:trace.name,
      pointColor:color, points, ...(typeof opacity === "number" && {opacity})});
  }
  if (!layers.some(layer => layer.points.length)) {
    const notes = figure.layout.annotations;
    const note = Array.isArray(notes) && notes.find(n => isRecord(n) && typeof n.text === "string" && /^No /i.test(n.text));
    return {message: note ? plain(note.text) : "No georeferenced disruptions to display."};
  }
  return {title:"PortWatch disruptions", layers};
}
