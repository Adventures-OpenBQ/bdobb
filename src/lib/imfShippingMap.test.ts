// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { imfShippingMap } from "./imfShippingMap";

const port = "economy_shipping_port_info_imf_obb_chart";
const choke = "economy_shipping_chokepoint_info_imf_obb_chart";
const portTrace = {
  type: "scattermap", lat: [2], lon: [3], marker: { size: [4], sizeref: 1, opacity: 0.4 },
  customdata: [["<b>A &amp; B</b><br><b>Avg Annual Vessels</b>:<br>&nbsp;Tankers: 12<br>"]],
};

describe("IMF shipping map adapter", () => {
  it("preserves port coordinates, popup fields and camera without handing HTML to the add-in", () => {
    const map = imfShippingMap(port, {data: [portTrace], layout: {map: {center: {lat: 2, lon: 3}, zoom: 4}}});
    expect(map?.view).toMatchObject({center: [3, 2], zoom: 4});
    expect(map?.layers[0].points[0]).toMatchObject({lat: 2, lon: 3, label: "A & B", details: expect.stringContaining("Tankers: 12")});
    expect(map?.layers[0].points[0].details).not.toContain("<b>");
  });

  it("retains the orthographic center and the provider's full table in ranked order", () => {
    const map = imfShippingMap(choke, {layout: {geo: {projection: {type: "orthographic", rotation: {lon: 70, lat: 20}}}},
      data: [{type: "scattergeo", lat: [20,30], lon: [10,15], text:["B","A"], customdata:[[10],[25]], marker:{size:[10,25]}},
        {type:"table",header:{values:["<b>Chokepoint</b>", "<b>Vessels</b>"]},cells:{values:[["A","B"],["25","10"]]}}]});
    expect(map?.view).toMatchObject({projection:"globe",center:[70,20]});
    expect(map?.table).toMatchObject({headers:["Chokepoint","Vessels"],rows:[["A","25"],["B","10"]]});
    expect(map?.layers[0].points.map(p=>p.label)).toEqual(["B","A"]);
  });

  it("decodes Plotly binary coordinates and sizes and safely rejects damaged vectors", () => {
    const encode = (v: Float64Array | Int32Array, dtype: string) => ({
      dtype, bdata: btoa(String.fromCharCode(...new Uint8Array(v.buffer))),
    });
    const trace = {...portTrace, lat: encode(new Float64Array([29.75]), "f8"),
      lon: encode(new Float64Array([-95.25]), "f8"), marker: {size: encode(new Int32Array([32]), "i4"), sizeref: 1}};
    expect(imfShippingMap(port, {data:[trace],layout:{}})?.layers[0].points[0])
      .toMatchObject({lat:29.75,lon:-95.25,radius:4});
    expect(imfShippingMap(port, {data:[{...trace,lat:{dtype:"f8",bdata:"bad"}}],layout:{}})).toBeNull();
  });

  it("leaves unrelated figures, unknown extra traces and incomplete tables to the original renderer", () => {
    expect(imfShippingMap("other", {data:[portTrace],layout:{}})).toBeNull();
    expect(imfShippingMap(port, {data:[portTrace,{type:"bar"}],layout:{}})).toBeNull();
    expect(imfShippingMap(choke, {data:[{...portTrace,type:"scattergeo"}],layout:{}})).toBeNull();
  });
});
