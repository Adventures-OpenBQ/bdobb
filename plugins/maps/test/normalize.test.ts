// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import fixtures from "./fixtures/reference.json";
import { normalizeMap } from "../src/normalize";

const fixture = (id: string, param?: string) => fixtures.find(c => c.id === id && (!param || Object.values(c.params).includes(param)))!;
describe("actual updated reference payloads", () => {
  test.each(fixtures.map((c, i) => [c.id + JSON.stringify(c.params), i] as const))("normalizes %s without mutation", (_, i) => {
    const c = fixtures[i], before = JSON.stringify(c.payload);
    const result = normalizeMap(c.payload, c.mapping, c.params);
    expect(result.layers.length + (result.file ? 1 : 0)).toBeGreaterThan(0);
    expect(new Set(result.layers.map(l => l.id)).size).toBe(result.layers.length);
    expect(normalizeMap(c.payload, c.mapping, c.params)).toEqual(result);
    expect(JSON.stringify(c.payload)).toBe(before);
  });
  test("coordinate rows preserve identifier strings, original properties and units", () => {
    const c = fixture("maps_points", "coordinates"); const m = normalizeMap(c.payload, c.mapping, c.params);
    expect(m.layers[0].features[0]).toMatchObject({ geometry: { type: "Point", coordinates: [-74.006, 40.7128] }, properties: { store_id: "S001", revenue_musd: 4 }, display: { label: "New York", value: 4, size: 77 } });
    expect(m.layers[0].valueLabel).toContain("USD m");
  });
  test("regions retain zero-padded codes and place resolution descriptors", () => {
    const c = fixture("maps_regions", "counties");const m = normalizeMap(c.payload, c.mapping, c.params);
    expect(m.layers[0].regions?.items[0].code).toBe("19001");
    const city = fixture("maps_points", "city");
    expect(normalizeMap(city.payload, city.mapping, city.params).layers[0].features[0]).toMatchObject({ geometry: null, location: { city: "New York", country: "US" } });
  });
  test("mixed layers preserve visibility and opening view", () => {
    const c=fixture("maps_layers", "tilted"), m=normalizeMap(c.payload,c.mapping,c.params);
    expect(m.layers.map(l=>l.kind)).toEqual(["regions","lines","heat","points"]);
    expect(m.layers[2].visible).toBe(false); expect(m.view).toMatchObject({ center: [-93.5,42], zoom:6.5,bearing:-20,pitch:50 });
  });
  test("time rows retain all years without zero coercion", () => {
    const c=fixture("maps_time"), m=normalizeMap(c.payload,c.mapping,c.params);
    expect(m.timeline?.field).toBe("year"); expect(m.timeline?.values).toEqual([2016,2017,2018,2019,2020,2021,2022,2023,2024,2025]);
    expect(m.layers[0].regions?.items.length).toBe((c.payload as unknown[]).length);
  });
  test("declared sources remain ids, never arbitrary transport URLs", () => {
    const c=fixture("maps_sources", "demo-grid"),m=normalizeMap(c.payload,c.mapping,c.params);
    expect(m.basemap).toBe("demo-grid");expect(m.sources).toHaveLength(5);
    expect(()=>normalizeMap({layers:[{kind:"source",source:"undeclared"}]}, {}, {})).toThrow(/declared/i);
  });
});

describe("invalid data is explicit", () => {
  test.each([null,42,{}, {layers:[{kind:"unknown"}]}, {points:[{lat:"",lon:null}]}, {points:[{lat:91,lon:0}]}, {points:[{lat:0,lon:181}]}, {type:"FeatureCollection",features:[{type:"Feature",properties:{},geometry:{type:"Point",coordinates:[null,1]}}]}])("refuses invalid geometry or unsupported payload %j", p => {
    expect(()=>normalizeMap(p,{},{})).toThrow();
  });
  test("missing values stay missing, valid zeros stay zero", () => {
    const m=normalizeMap({points:[{lat:0,lon:0,value:null},{lat:1,lon:1,value:0}]},{},{});
    expect(m.layers[0].features[0].display.value).toBeNull();expect(m.layers[0].features[1].display.value).toBe(0);
  });
  test("duplicate layer IDs and invalid view bounds fail explicitly", () => {
    expect(()=>normalizeMap({layers:[{id:"a",kind:"points",points:[]},{id:"a",kind:"points",points:[]}]},{},{})).toThrow(/duplicate/i);
    expect(()=>normalizeMap({points:[],view:{bounds:[1,2,0,3]}},{},{})).toThrow(/bounds/i);
  });
});

// Geometries must be renderable, not merely nested numeric arrays.
test.each([
  {type:"LineString",coordinates:[[0,0]]},
  {type:"Polygon",coordinates:[[[0,0],[1,0],[1,1],[0,1]]]},
  {type:"Polygon",coordinates:[[[0,0],[1,0],[0,0]]]},
  {type:"MultiLineString",coordinates:[[[0,0]]]},
  {type:"MultiPolygon",coordinates:[[[[0,0],[1,0],[1,1],[0,1]]]]},
])("rejects malformed geometry topology %j", geometry => {
  expect(()=>normalizeMap({type:"Feature",properties:{},geometry},{},{})).toThrow();
});
