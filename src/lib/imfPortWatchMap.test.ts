// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { imfPortWatchMap } from "./imfPortWatchMap";
const id = "imf_portwatch_disruptions_map_imf_obb_chart";
const point = {type:"scattergeo", mode:"markers", name:"Red", lon:[-90], lat:[29], marker:{color:"#d62728", size:[14], opacity:.85},
  customdata:[["<b>Event</b><br>Alert: Red<br>Affected ports: 7<br>Country: A &amp; B<br>"]]};
const figure = {data:[point],layout:{}};
describe("PortWatch event chart", () => {
  it("preserves alert, position, diameter and plain hover details", () => {
    expect(imfPortWatchMap(id,figure)).toMatchObject({layers:[{name:"Red",pointColor:"#d62728",points:[
      {lat:29,lon:-90,radius:7,details:"Event\nAlert: Red\nAffected ports: 7\nCountry: A & B"}]}]});
  });
  it("reads typed coordinates and preserves an explicit empty result", () => {
    const typed={dtype:"f8",bdata:btoa(String.fromCharCode(...new Uint8Array(new Float64Array([-90]).buffer)))};
    expect(imfPortWatchMap(id,{...figure,data:[{...point,lon:typed}]})).toMatchObject({layers:[{points:[{lon:-90}]}]});
    expect(imfPortWatchMap(id,{data:[],layout:{annotations:[{text:"No georeferenced disruptions to display."}]}})).toEqual({message:"No georeferenced disruptions to display."});
  });
  it("leaves unrelated widgets and malformed coordinates alone", () => {
    expect(imfPortWatchMap("other",figure)).toBeNull();
    expect(imfPortWatchMap(id,{...figure,data:[{...point,lat:[129]}]})).toBeNull();
  });
});
