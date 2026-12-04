// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type { Geometry, MapDescription, MapFeature, MapLayer, RecordValue } from "./model";
const record = (v: unknown): v is RecordValue => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const fail = (what: string): never => { throw new Error(`Invalid or unsupported map ${what}`); };
const list = (v: unknown, at: string): unknown[] => Array.isArray(v) && v.length <= 100000 ? v : fail(at);
const object = (v: unknown, at: string): RecordValue => record(v) ? v : fail(at);
function position(p: unknown) {
  if (!Array.isArray(p) || p.length < 2 || p.length > 3 || !p.every(finite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) fail("coordinates");
}
function geometry(raw: unknown): Geometry | null {
  if (raw === null) return null;
  const g = object(raw, "geometry");
  if (g.type === "GeometryCollection") return { type: g.type, geometries: list(g.geometries,"geometries").map(v=>geometry(v) ?? fail("null collection geometry")) };
  const depths: Record<string, number> = { Point:0, MultiPoint:1, LineString:1, MultiLineString:2, Polygon:2, MultiPolygon:3 };
  if (typeof g.type !== "string" || !(g.type in depths)) return fail("geometry type");
  const check = (v: unknown, depth: number) => {
    if (!depth) { position(v);return; }
    const a = list(v,"geometry coordinates");if (!a.length) fail("empty geometry");a.forEach(c=>check(c,depth-1));
  };
  check(g.coordinates,depths[g.type]);
  const line = (v: unknown) => { if((v as unknown[]).length<2)fail("line needs two positions"); };
  const ring = (v: unknown) => {
    const points=v as number[][];
    if(points.length<4 || points[0].length!==points.at(-1)!.length || points[0].some((n,i)=>n!==points.at(-1)![i]))fail("polygon ring must close with four positions");
  };
  const coordinates=g.coordinates as unknown[];
  if(g.type==="LineString")line(coordinates);
  if(g.type==="MultiLineString")coordinates.forEach(line);
  if(g.type==="Polygon")coordinates.forEach(ring);
  if(g.type==="MultiPolygon")coordinates.forEach(polygon=>(polygon as unknown[]).forEach(ring));
  return { type:g.type,coordinates:structuredClone(g.coordinates) };
}
function location(value: unknown) {
  if(Array.isArray(value)) { position(value);return; }
  const place=object(value,"location");
  if(!["city","state","country"].some(k=>typeof place[k]==="string" && place[k]))fail("location");
}
function display(row: RecordValue, mapping: RecordValue) {
  const d: RecordValue = {};
  for (const key of ["label","value","radius","size","height","marker","markerColor","tag","category","meaning"]) {
    const field = typeof mapping[key] === "string" ? mapping[key] as string : key;
    if (field in row) d[key] = row[field];
  }
  if(finite(row.radius))d.radius=Math.min(48,Math.max(2,row.radius));
  if(typeof d.markerColor==="string" && /^#[0-9a-f]{6}$/i.test(d.markerColor))d.literalColor=d.markerColor;
  return structuredClone(d);
}
function rowFeature(raw: unknown, mapping: RecordValue, id: string): MapFeature {
  const row = object(raw,"point row");
  const latKey = typeof mapping.lat === "string" ? mapping.lat : "lat", lonKey = typeof mapping.lon === "string" ? mapping.lon : "lon";
  let g: Geometry | null = null, location: RecordValue | undefined;
  if (latKey in row || lonKey in row) { position([row[lonKey],row[latKey]]);g={type:"Point",coordinates:[row[lonKey],row[latKey]]}; }
  else {
    location={};
    for (const key of ["city","country","state"]) { const field=typeof mapping[key]==="string" ? mapping[key] as string : key;if(typeof row[field]==="string" && row[field]) location[key]=row[field]; }
    if (!Object.keys(location).length) fail("point location");
  }
  return { id,geometry:g,properties:structuredClone(row),display:display(row,mapping),...(location && {location}),...(typeof mapping.time==="string" && {time:row[mapping.time]}) };
}
function geoFeatures(payload: RecordValue, mapping: RecordValue, id: string): MapFeature[] {
  const features=payload.type === "FeatureCollection" ? list(payload.features,"features") : payload.type === "Feature" ? [payload] : [{type:"Feature",properties:{},geometry:payload}];
  return features.map((raw,i)=>{
    const f=object(raw,"feature");if(f.type!=="Feature")return fail("feature type");
    const properties=f.properties === null ? {} : object(f.properties ?? {},"properties");
    return {id:typeof f.id==="string" || finite(f.id) ? String(f.id) : `${id}-${i}`,geometry:geometry(f.geometry),properties:structuredClone(properties),display:display(properties,mapping)};
  });
}
function regions(raw: unknown) {
  const r=object(raw,"regions");if(typeof r.set!=="string")return fail("region set");
  const items=list(r.items,"region items").map(v=>{
    const item=object(v,"region item");if(typeof item.code!=="string" || !item.code)return fail("region code");return structuredClone(item);
  });
  return {set:r.set,items,...(r.within!==undefined && {within:structuredClone(r.within)})};
}
function viewOf(payload: RecordValue) {
  const view=structuredClone(object(payload.view ?? {},"view"));
  if (view.projection !== undefined && !["globe","mercator"].includes(String(view.projection))) fail("view projection");
  if ("center" in view)position(view.center);
  if ("bounds" in view) {
    const b=view.bounds;if(!Array.isArray(b) || b.length!==4 || !b.every(finite))fail("bounds");
    const a=b as number[];position(a.slice(0,2));position(a.slice(2));if(a[0]>=a[2] || a[1]>=a[3])fail("bounds");
  }
  if(payload.pitch!==undefined)view.pitch=payload.pitch;
  for(const [k,min,max] of [["zoom",0,22],["pitch",0,85],["bearing",-360,360]] as const)if(view[k]!==undefined && (!finite(view[k]) || (view[k] as number)<min || (view[k] as number)>max))fail(`view ${k}`);
  if(view.place!==undefined && typeof view.place!=="string")fail("view place");
  return view;
}
/** Pure adapter. Region/flow/location descriptors are resolved with packaged
 * attributed geography by the renderer; no implicit network/geocoding here. */
export function normalizeMap(payload: unknown, mapping: unknown = {}, _params: Record<string, unknown> = {}): MapDescription {
  const data=record(mapping) && record(mapping.map) ? mapping.map : record(mapping) ? mapping : {};
  const p=Array.isArray(payload) ? {rows:payload} : object(payload,"payload");
  const result: MapDescription={layers:[],sources:list(data.sources ?? [],"declared sources").map(s=>structuredClone(object(s,"source"))),view:viewOf(p)};
  if(typeof (p.title ?? data.title)==="string")result.title=(p.title ?? data.title) as string;
  if (p.table !== undefined) {
    const table = object(p.table, "table");
    const headers = list(table.headers, "table headers").map(v => typeof v === "string" ? v : fail("table header"));
    if (!headers.length) fail("empty table header");
    const rows = list(table.rows, "table rows").map(raw => {
      const cells = list(raw, "table row");
      if (cells.length !== headers.length) fail("table column count");
      return cells.map(v => v === null || typeof v === "string" || finite(v) ? v : fail("table cell"));
    });
    result.table = {headers, rows, ...(typeof table.title === "string" && {title:table.title})};
  }
  const sourceIds=new Set(result.sources.map(s=>s.id));
  function declared(id: unknown): string {if(typeof id!=="string" || !sourceIds.has(id))return fail("undeclared source");return id;}
  if(record(p.basemap))result.basemap=declared(p.basemap.source);
  const formats=["kml","gpx","kmz","shapefile"];
  const files=formats.filter(f=>f in p);
  if(files.length) {
    if(files.length!==1 || typeof p[files[0]]!=="string")return fail("file format");
    result.file={format:files[0],data:p[files[0]] as string};return result;
  }
  const layers = p.layers!==undefined ? list(p.layers,"layers") : [p];
  layers.forEach((raw,index)=>{
    const layer=object(raw,"layer"),id=typeof layer.id==="string" ? layer.id : `layer-${index}`;
    if(result.layers.some(l=>l.id===id))fail("duplicate layer id");
    let kind=typeof layer.kind==="string" ? layer.kind : layer.type ? "geojson" : layer.regions ? "regions" : "points";
    if(layer.rows && typeof data.state==="string" && !(data.lat && data.lon))kind="regions";
    if(!["geojson","regions","points","lines","flows","heat","clusters","columns","source"].includes(kind))fail(`layer kind ${kind}`);
    const l: MapLayer={id,kind,name:typeof layer.name==="string" ? layer.name : result.title ?? kind,visible:layer.visible!==false,opacity:layer.opacity===undefined ? 1 : finite(layer.opacity) && layer.opacity>=0 && layer.opacity<=1 ? layer.opacity : fail("opacity"),features:[]};
    const units=layer.valueLabel ?? p.valueLabel ?? data.valueLabel;if(typeof units==="string")l.valueLabel=units;
    if (kind === "points" && typeof layer.pointColor === "string" && /^#[a-f0-9]{6}$/i.test(layer.pointColor)) l.pointColor = layer.pointColor;
    if(kind==="source")l.source=declared(layer.source);
    else if(kind==="geojson")l.features=geoFeatures(layer,data,id);
    else if(layer.rows && kind==="regions") {
      const rows=list(layer.rows,"rows").map(v=>object(v,"region row"));
      const state=data.state as string;
      l.regions=regions({set:"us-states",items:rows.map(row=>({...structuredClone(row),code:row[state],value:typeof data.value==="string" ? row[data.value] : row.value,label:typeof data.label==="string" ? row[data.label] : row.label}))});
      if(typeof data.time==="string") {
        const field=data.time; const values=[...new Set(rows.map(row=>row[field]))];
        if(values.some(v=>typeof v!=="string" && !finite(v)))fail("time values");
        result.timeline={field,values:(values as (number|string)[]).sort((a,b)=>typeof a==="number" && typeof b==="number" ? a-b : String(a).localeCompare(String(b)))};
      }
    } else if(kind==="regions" || kind==="columns")l.regions=regions(layer.regions);
    else if(kind==="flows")l.flows=list(layer.flows,"flows").map(v=>{
      const flow=object(v,"flow");location(flow.from);location(flow.to);return structuredClone(flow);
    });
    else if(kind==="lines")l.features=list(layer.shapes,"line shapes").map((raw,i)=>{
      const shape=object(raw,"line shape");if(shape.type!=="line")return fail("line shape type");
      return {id:`${id}-${i}`,geometry:geometry({type:"LineString",coordinates:shape.coordinates}),properties:structuredClone(shape),display:display(shape,{})};
    });
    else {
      const rows=layer.points ?? layer.rows;if(rows===undefined)fail("point rows");
      l.features=list(rows,"point rows").map((row,i)=>rowFeature(row,layer.rows ? data : {},`${id}-${i}`));
    }
    result.layers.push(l);
  });
  return result;
}
