// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { Map as LibreMap, NavigationControl, Popup, Marker, setWorkerUrl, setWorkerCount, type LayerSpecification, type GeoJSONSourceSpecification } from "maplibre-gl";
import { normalizeMap } from "./normalize";
import { PackageResources, type Invoke } from "./resources";
import type { MapFeature, MapLayer, RecordValue } from "./model";
export type Model={get:(key:string)=>unknown;set:(key:string,value:unknown)=>void;save_changes:()=>void;on:(event:string,listener:()=>void)=>void;off:(event:string,listener:()=>void)=>void};
type Input={model:Model;el:HTMLElement;signal?:AbortSignal;experimental:{invoke:Invoke}};
const palette=["#38bdf8","#fbbf24","#a78bfa","#34d399","#fb7185","#f97316"];
const featureCollection=(features:MapFeature[])=>({type:"FeatureCollection" as const,features:features.filter(f=>f.geometry).map(f=>({type:"Feature" as const,id:f.id,geometry:f.geometry,properties:{...f.properties,__map:f.display}}))});
function coordinates(value:unknown,out:number[][]=[]) {
  if(Array.isArray(value)) {
    if(typeof value[0]==="number" && typeof value[1]==="number")out.push(value as number[]);
    else value.forEach(v=>coordinates(v,out));
  }
  return out;
}
function featurePoints(features:MapFeature[]) {return features.flatMap(f=>coordinates(f.geometry?.coordinates));}
function circleColor(layer:MapLayer):unknown {
  const categories=[...new Set(layer.features.map(f=>f.display.category).filter(v=>typeof v==="string"))];
  if(!categories.length) {
    if(layer.features.some(f=>typeof f.display.markerColor==="string"))return ["match",["get","markerColor",["get","__map"]],"positive","#34d399","negative","#fb7185",palette[0]];
    return palette[0];
  }
  return ["match",["get","category",["get","__map"]],...categories.flatMap((v,i)=>[v,palette[i%palette.length]]),palette[0]];
}
/** All imported code/worker/CSS lives in the package; no basemap service. */
export async function render({model,el,signal,experimental}:Input) {
  const resources=new PackageResources(experimental.invoke);
  let dead=false,map:LibreMap|undefined,generation=0;
  const markers:Marker[]=[];
  const root=document.createElement("section");root.className="bdobb-maps";root.setAttribute("aria-label","Map");
  const canvas=document.createElement("div");canvas.className="bdobb-maps-canvas";
  const controls=document.createElement("div");controls.className="bdobb-maps-layers";controls.setAttribute("aria-label","Map layers");
  const status=document.createElement("output");status.className="bdobb-maps-status";status.setAttribute("aria-live","polite");
  root.append(canvas,controls,status);el.replaceChildren(root);
  const releaseMap=()=>{markers.splice(0).forEach(m=>m.remove());map?.remove();map=undefined;controls.replaceChildren();};
  const dispose=()=>{if(dead)return;dead=true;generation++;observer.disconnect();releaseMap();resources.dispose();for(const event of events)model.off(event,update);signal?.removeEventListener("abort",dispose);root.remove();};
  const observer=new ResizeObserver(()=>map?.resize());observer.observe(canvas);
  const events=["change:data","change:widgetData","change:params","change:theme"];
  let workerUrl:string;
  try {
    const worker=await resources.asset("assets/worker.cjs");
    if(signal?.aborted){dispose();return dispose;}
    workerUrl=resources.blob(worker,"text/javascript");
    setWorkerUrl(workerUrl);setWorkerCount(1);
  } catch {status.textContent="Map worker could not be loaded. Reinstall this add-in and retry.";return dispose;}
  function update() {
    if(dead)return;
    const current=++generation;releaseMap();status.textContent="Loading map…";
    try {
      const params=model.get("params");const d=normalizeMap(model.get("data"),model.get("widgetData"),(params && typeof params==="object" ? params : {}) as RecordValue);
      if(d.file)throw Error(`Map ${d.file.format.toUpperCase()} file reader is not available yet.`);
      const warnings:string[]=[];
      const known=d.layers.flatMap(l=>l.features),points=featurePoints(known);
      const count=known.filter(f=>f.geometry).length;
      const unresolved=known.filter(f=>!f.geometry).length;
      if(unresolved)warnings.push(`${unresolved} named locations need a packaged location index.`);
      if(d.layers.some(l=>l.regions || l.flows))warnings.push("Named regions and flow endpoints need a packaged geography index.");
      if(d.layers.some(l=>l.source) || d.basemap)warnings.push("Declared source layers are pending source adapter installation.");
      const dark=(model.get("theme") as {mode?:unknown}|undefined)?.mode!=="light";
      const active=new LibreMap({container:canvas,style:{version:8,sources:{},layers:[{id:"background",type:"background",paint:{"background-color":dark ? "#172131" : "#e5edf5"}}]},center:[-96,38],zoom:2,pitch:known.some(f=>typeof f.display.height==="number") ? 50 : 0,attributionControl:{compact:true},renderWorldCopies:false});
      map=active;active.addControl(new NavigationControl(),"top-right");
      active.on("error",()=>{if(!dead && current===generation)status.textContent="Map worker or WebGL drawing failed. Reload this card; other widgets remain available.";});
      active.on("load",()=>{
        if(dead || current!==generation)return;
        try {
          for(const layer of d.layers) {
            const features=layer.features.filter(f=>f.geometry);if(!features.length)continue;
            const source=`source-${layer.id}`;
            active.addSource(source,{type:"geojson",data:featureCollection(features),...(layer.kind==="clusters" && {cluster:true,clusterRadius:40})} as GeoJSONSourceSpecification);
            const ids:string[]=[];
            const add=(spec:LayerSpecification)=>{active.addLayer(spec);ids.push(spec.id);};
            if(layer.kind==="heat")add({id:`${layer.id}-heat`,type:"heatmap",source,paint:{"heatmap-opacity":layer.opacity,"heatmap-radius":25}});
            else {
              add({id:`${layer.id}-fill`,type:"fill",source,filter:["==",["geometry-type"],"Polygon"],paint:{"fill-color":palette[0],"fill-opacity":0.35*layer.opacity}});
              add({id:`${layer.id}-line`,type:"line",source,filter:["in",["geometry-type"],["literal",["LineString","Polygon"]]],paint:{"line-color":palette[1],"line-width":2,"line-opacity":layer.opacity}});
              const height=features.some(f=>typeof f.display.height==="number");
              if(height)add({id:`${layer.id}-height`,type:"fill-extrusion",source,filter:["==",["geometry-type"],"Polygon"],paint:{"fill-extrusion-color":palette[0],"fill-extrusion-height":["coalesce",["get","height",["get","__map"]],0],"fill-extrusion-opacity":layer.opacity}});
              add({id:`${layer.id}-points`,type:"circle",source,filter:["==",["geometry-type"],"Point"],paint:{"circle-color":circleColor(layer),"circle-radius":["case",["==",["typeof",["get","size",["get","__map"]]],"number"],["interpolate",["linear"],["get","size",["get","__map"]],0,5,500,14],6],"circle-stroke-color":"#ffffff","circle-stroke-width":1,"circle-opacity":layer.opacity}} as LayerSpecification);
              if(layer.kind==="clusters")add({id:`${layer.id}-cluster`,type:"circle",source,filter:["has","point_count"],paint:{"circle-color":palette[2],"circle-radius":14}});
            }
            const toggle=document.createElement("input");toggle.type="checkbox";toggle.checked=layer.visible;
            const label=document.createElement("label");label.append(toggle,document.createTextNode(layer.name+(layer.valueLabel ? ` · ${layer.valueLabel}` : "")));controls.append(label);
            const visibility=()=>{for(const id of ids)active.setLayoutProperty(id,"visibility",toggle.checked ? "visible" : "none");};toggle.addEventListener("change",visibility);visibility();
            for(const f of features)if(f.geometry?.type==="Point" && (f.display.tag!==undefined || f.display.marker!==undefined)) {
              const element=document.createElement("span");element.style.cssText="background:#fbbf24;color:#111827;padding:2px 4px;border-radius:4px;font:11px system-ui";
              element.textContent=f.display.tag!==undefined ? String(f.display.tag) : f.display.marker==="star" ? "★" : String(f.display.marker);
              const marker=new Marker({element}).setLngLat(f.geometry.coordinates as [number,number]).addTo(active);markers.push(marker);
              element.hidden=!layer.visible;toggle.addEventListener("change",()=>{element.hidden=!toggle.checked;});
            }
          }
          const v=d.view;
          if(points.length && !v.center && !v.bounds && !v.place) {
            const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)] as [number,number,number,number];
            if(bounds[0]===bounds[2] && bounds[1]===bounds[3])active.jumpTo({center:[bounds[0],bounds[1]],zoom:8});
            else active.fitBounds(bounds,{padding:45,duration:0,maxZoom:17});
          }
          if(v.bounds)active.fitBounds(v.bounds as [number,number,number,number],{padding:25,duration:0});
          if(v.center)active.jumpTo({center:v.center as [number,number],zoom:v.zoom as number|undefined,bearing:v.bearing as number|undefined,pitch:v.pitch as number|undefined});
          else if(v.pitch!==undefined)active.setPitch(v.pitch as number);
          if(v.place)warnings.push(`Opening place “${String(v.place)}” needs the packaged location index.`);
          status.textContent=[`${count} features · ${d.layers.length} layers`,...warnings].join("\n");
          active.on("click",event=>{
            const f=active.queryRenderedFeatures(event.point).find(f=>f.layer.id!=="background");
            if(f)new Popup().setLngLat(event.lngLat).setText(JSON.stringify(f.properties,null,2)).addTo(active);
          });
        } catch(error) {status.textContent=error instanceof Error ? error.message : "Map could not draw this payload.";}
      });
    } catch(error) {status.textContent=error instanceof Error ? error.message : "Map could not read this payload.";}
  }
  for(const event of events)model.on(event,update);signal?.addEventListener("abort",dispose,{once:true});update();
  return dispose;
}
export default {render};
