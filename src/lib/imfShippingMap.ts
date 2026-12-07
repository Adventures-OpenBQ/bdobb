// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { isPlotlyFigure } from "./chartShapes";
import { asRecord, isRecord } from "./isRecord";

const PORT = "economy_shipping_port_info_imf_obb_chart";
const CHOKEPOINT = "economy_shipping_chokepoint_info_imf_obb_chart";

import { numbers, plain } from "./plotlyChartFields";

function rankedTable(trace: Record<string, unknown>) {
  const headers = asRecord(trace.header)?.values;
  const columns = asRecord(trace.cells)?.values;
  if (!Array.isArray(headers) || !headers.length || !headers.every(h => typeof h === "string") ||
      !Array.isArray(columns) || columns.length !== headers.length || !Array.isArray(columns[0])) return;
  const count = columns[0].length;
  if (!columns.every(c => Array.isArray(c) && c.length === count &&
      c.every(v => v === null || typeof v === "string" || typeof v === "number"))) return;
  return {title: "Annual Average Vessels by Chokepoint", headers: headers.map(plain),
    rows: Array.from({length: count}, (_, i) => columns.map(c => typeof c[i] === "string" ? plain(c[i]) : c[i]))};
}

const counts = ["Total", "Containers", "Tankers", "Dry Bulk", "General Cargo", "Ro-Ro"];
function chokeDetails(values: unknown[]): string {
  const lines = counts.flatMap((name, i) => typeof values[i] === "number" ? [name + ": " + values[i].toLocaleString("en-US")] : []);
  const industries = values.slice(counts.length).filter((v): v is string => typeof v === "string" && !!v.trim());
  return ["Avg Annual Vessels", ...lines, ...(industries.length ? ["Top Industries", ...industries] : [])].join("\n");
}

type ShippingPoint = { lat: number; lon: number; label: string; details: string; markerColor?: string; radius?: number };

export function imfShippingMap(id: string | undefined, figure: unknown) {
  const ports = id === PORT;
  if ((!ports && id !== CHOKEPOINT) || !isPlotlyFigure(figure)) return null;
  const traces = figure.data.filter(isRecord);
  const trace = traces.find(t => t.type === (ports ? "scattermap" : "scattergeo"));
  if (!trace || figure.data.length !== (ports ? 1 : 2)) return null;
  const tableTrace = traces.find(t => t.type === "table");
  const table = tableTrace && rankedTable(tableTrace);
  if (!ports && !table) return null;

  const lat = numbers(trace.lat), lon = numbers(trace.lon);
  if (!lat || !lon || lat.length !== lon.length || !Array.isArray(trace.customdata) || trace.customdata.length !== lat.length) return null;
  const marker = asRecord(trace.marker);
  const sizes = numbers(marker?.size);
  const ref = typeof marker?.sizeref === "number" && marker.sizeref > 0 ? marker.sizeref : 1;
  const min = typeof marker?.sizemin === "number" ? marker.sizemin : 2;
  const points: ShippingPoint[] = [];
  for (let i = 0; i < lat.length; i++) {
    const values = trace.customdata[i];
    if (!Array.isArray(values) || Math.abs(lat[i]) > 90 || Math.abs(lon[i]) > 180) return null;
    if (ports && typeof values[0] !== "string") return null;
    const details = ports ? plain(values[0]) : chokeDetails(values);
    const label = ports ? details.split("\n", 1)[0] : Array.isArray(trace.text) && trace.text[i];
    if (typeof label !== "string" || !label) return null;
    points.push({lat:lat[i], lon:lon[i], label, details,
      ...(typeof marker?.color === "string" && {markerColor:marker.color}),
      ...(sizes && sizes[i] >= 0 && {radius:Math.max(min, Math.sqrt(sizes[i] / (2 * ref)))})});
  }
  const {layout} = figure;
  const camera = asRecord(layout.map);
  const projection = asRecord(asRecord(layout.geo)?.projection);
  const center = asRecord(ports ? camera?.center : projection?.rotation);
  const view = {center: [typeof center?.lon === "number" ? center.lon : 0, typeof center?.lat === "number" ? center.lat : 0],
    ...(ports ? {zoom: typeof camera?.zoom === "number" ? camera.zoom : 0} : {projection:"globe"})};
  const title = asRecord(layout.title)?.text;
  return {title: typeof title === "string" ? plain(title) : ports ? "Global Ports" : "Global Maritime Chokepoints",
    view, layers:[{id: ports ? "ports" : "chokepoints", name: ports ? "Ports" : "Chokepoints", kind:"points", points,
      ...(typeof marker?.opacity === "number" && {opacity:marker.opacity})}], ...(table && {table})};
}
