// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { Map as LibreMap, NavigationControl, Popup, Marker, setWorkerUrl, setWorkerCount, addProtocol, removeProtocol, type SourceSpecification, type LayerSpecification, type GeoJSONSourceSpecification } from "maplibre-gl";
import { renderMapTable } from "./map-table";
import { normalizeMap } from "./normalize";
import { readMapFile } from "./formats";
import { Geography } from "./geography";
import { readState,stateForSelection,stateSelection,selectionParams,type MapState } from "./interaction";
import { filterTime } from "./timeline";
import {layerColor,layerLegend,quantitativeRamp} from "./colors";
import {resourceProtocol,embeddedOverlay} from "./sources";
import {installSourceControls} from "./source-controls";
import { PackageResources, type Invoke } from "./resources";
import type { MapFeature, MapLayer, RecordValue } from "./model";
export type Model={get:(key:string)=>unknown;set:(key:string,value:unknown)=>void;save_changes:()=>void;on:(event:string,listener:()=>void)=>void;off:(event:string,listener:()=>void)=>void};
type Input={model:Model;el:HTMLElement;signal?:AbortSignal;experimental:{invoke:Invoke}};
const palette=["#38bdf8","#fbbf24","#a78bfa","#34d399","#fb7185","#f97316"];
const featureCollection=(features:MapFeature[])=>({type:"FeatureCollection" as const,features:features.filter(f=>f.geometry).map(f=>({type:"Feature" as const,id:f.id,geometry:f.geometry,properties:{...f.properties,__mapValue:f.display.value,__map:f.display}}))});
function coordinates(value:unknown,out:number[][]=[]) {
  if(Array.isArray(value)) {
    if(typeof value[0]==="number" && typeof value[1]==="number")out.push(value as number[]);
    else value.forEach(v=>coordinates(v,out));
  }
  return out;
}
// The globe's perspective silhouette depends on its distance from the camera.
// Invert that projection for a diameter of 78% of the shorter canvas edge.
function fitGlobe(map:LibreMap,canvas:HTMLElement,center:[number,number]) {
  const {clientWidth:width,clientHeight:height}=canvas;
  if(!width || !height)return;
  const targetRadius=0.39*Math.min(width,height);
  const focalLength=height/(2*Math.tan(map.getVerticalFieldOfView()*Math.PI/360));
  const ratio=targetRadius/focalLength;
  const radius=targetRadius*(ratio+Math.hypot(1,ratio));
  const latitude=Math.min(85.051129,Math.abs(center[1]))*Math.PI/180;
  const zoom=Math.log2(radius*2*Math.PI*Math.cos(latitude)/512);
  map.jumpTo({center,zoom});
}
function featurePoints(features:MapFeature[]) {return features.flatMap(f=>coordinates(f.geometry?.coordinates));}
/** All imported code/worker/CSS lives in the package; no basemap service. */
export async function render({model,el,signal,experimental}:Input) {
  const resources=new PackageResources(experimental.invoke);
  let dead=false,map:LibreMap|undefined,generation=0;
  const markers:Marker[]=[];
  let declaredSources:RecordValue[]=[],embeddedImages:Record<string,Uint8Array>={},protocolRegistered=false;
  const root=document.createElement("section");root.className="bdobb-maps";root.setAttribute("aria-label","Map");
  const canvas=document.createElement("div");canvas.className="bdobb-maps-canvas";
  const controls=document.createElement("div");controls.className="bdobb-maps-layers";controls.setAttribute("aria-label","Map layers");
  const status=document.createElement("output");status.className="bdobb-maps-status";status.setAttribute("aria-live","polite");
  root.append(controls,canvas,status);el.replaceChildren(root);
  const saveState=(patch:Partial<MapState>)=>{model.set("state",readState({...readState(model.get("state")),...patch}));model.save_changes();};
  const select=(properties:RecordValue)=>{
    const params=model.get("params");if(!params || typeof params!=="object")return;
    const edits=selectionParams(params as RecordValue,properties);
    if(Object.keys(edits).length){model.set("params",{...params,...edits});model.save_changes();}
  };
  let refitOnResize:(()=>void)|undefined;
  let resizing=false;
  const releaseMap=()=>{refitOnResize=undefined;markers.splice(0).forEach(m=>m.remove());map?.remove();map=undefined;controls.replaceChildren();root.querySelector(".bdobb-maps-table")?.remove();delete root.dataset.table;delete root.dataset.projection;};
  const dispose=()=>{if(dead)return;dead=true;generation++;observer.disconnect();releaseMap();resources.dispose();if(protocolRegistered)removeProtocol("bdobb-map");for(const event of events)model.off(event,update);signal?.removeEventListener("abort",dispose);root.remove();};
  const observer=new ResizeObserver(()=>{
    if(!map || !canvas.clientWidth || !canvas.clientHeight)return;
    resizing=true;
    try {
      map.resize();
      refitOnResize?.();
    } finally { resizing=false; }
  });
  observer.observe(canvas);
  const events=["change:data","change:widgetData","change:params","change:theme"];
  let workerUrl:string;
  let geography:Geography;
  try {
    const worker=await resources.asset("assets/worker.cjs");
    if(signal?.aborted){dispose();return dispose;}
    workerUrl=resources.blob(worker,"text/javascript");
    setWorkerUrl(workerUrl);setWorkerCount(1);
    geography=new Geography(JSON.parse(new TextDecoder().decode(await resources.asset("assets/geography.json"))));
    if(signal?.aborted){dispose();return dispose;}
  } catch {status.textContent="Map package assets could not be loaded. Reinstall this add-in and retry.";return dispose;}
  addProtocol("bdobb-map",resourceProtocol((request,signal)=>resources.map(request,signal),()=>declaredSources,()=>embeddedImages,()=>generation) as Parameters<typeof addProtocol>[1]);protocolRegistered=true;
  async function update() {
    if(dead)return;
    const current=++generation;releaseMap();declaredSources=[];embeddedImages={};root.setAttribute("aria-busy","true");status.textContent="Loading map…";
    try {
      const params=model.get("params");let d=normalizeMap(model.get("data"),model.get("widgetData"),(params && typeof params==="object" ? params : {}) as RecordValue);
      const warnings:string[]=[];
      if(d.file) {
        const file=d.file;
        if(file.data.length>12*1024*1024)throw Error("Map file input exceeds the size limit.");
        const bytes=["kmz","shapefile"].includes(file.format) ? Uint8Array.from(atob(file.data),c=>c.charCodeAt(0)) : new TextEncoder().encode(file.data);
        const converted=await readMapFile(bytes,file.format);
        if(dead || current!==generation)return;
        warnings.push(...converted.warnings);
        embeddedImages=converted.images;
        d=normalizeMap(converted.geojson,model.get("widgetData"));
      }
      const selection = stateSelection(params);
      const saved = model.get("state");
      let ui = stateForSelection(saved, selection);
      if (!ui.viewport && readState(saved).viewport) {
        model.set("state", ui);
        model.save_changes();
      }
      const timed=filterTime(d,ui.time);d=timed.map;
      const resolved=geography.apply(d);d=resolved.map;warnings.push(...resolved.warnings);
      // Reframe a legacy natural-geography camera when the data now uses US insets.
      const geographicUi=stateForSelection(ui,selection,{stateInsets:d.stateInsets});
      if(ui.viewport && !geographicUi.viewport) {
        model.set("state",geographicUi);
        model.save_changes();
      }
      ui=geographicUi;
      const known=d.layers.flatMap(l=>l.features),points=featurePoints(known);
      const count=known.filter(f=>f.geometry).length;
      const unresolved=known.filter(f=>!f.geometry).length;
      if(unresolved)warnings.push(`${unresolved} named locations are unavailable in the offline index.`);
      declaredSources=d.sources;
      const dark=(model.get("theme") as {mode?:unknown}|undefined)?.mode!=="light";
      root.dataset.theme=dark ? "dark" : "light";
      const globe=d.view.projection==="globe";
      if(globe)root.dataset.projection="globe";
      if(d.table) {
        root.dataset.table="true";
        root.append(renderMapTable(d.table));
      }
      const active=new LibreMap({container:canvas,trackResize:false,style:{version:8,...(globe && {projection:{type:"globe" as const}}),sources:{},layers:[{id:"background",type:"background",paint:{"background-color":globe ? (dark ? "#174567" : "#96cce8") : dark ? "#172131" : "#e5edf5"}}]},center:d.view.center as [number,number]|undefined ?? [-96,38],zoom:d.view.zoom as number|undefined ?? 2,pitch:known.some(f=>typeof f.display.height==="number") ? 50 : 0,attributionControl:{compact:true,customAttribution:geography.attribution},renderWorldCopies:false});
      map=active;active.addControl(new NavigationControl(),"top-right");
      active.on("idle",()=>{if(!dead && current===generation)root.setAttribute("aria-busy","false");});
      active.on("error",()=>{if(!dead && current===generation)status.textContent="Map worker or WebGL drawing failed. Reload this card; other widgets remain available.";});
      active.on("load",()=>{
        if(dead || current!==generation)return;
        try {
          if(!d.stateInsets) {
            active.addSource("base-countries",{type:"geojson",data:geography.outlines()} as GeoJSONSourceSpecification);
            active.addLayer({id:"base-fill",type:"fill",source:"base-countries",paint:{"fill-color":dark ? "#27374c" : "#d1dae5","fill-opacity":0.8}});
            active.addLayer({id:"base-outline",type:"line",source:"base-countries",paint:{"line-color":dark ? "#52647b" : "#8b9bad","line-width":0.6}});
          }
          const selected=new Set(d.layers.filter(l=>l.source && l.visible).map(l=>l.source!));if(d.basemap)selected.add(d.basemap);
          installSourceControls(active,d.sources,selected,ui.visibility,controls,(key,value)=>saveState({visibility:{...readState(model.get("state")).visibility,[key]:value}}),message=>{status.textContent=message;});
          const embeddedLayerIds=new Map<string,string>();
          known.forEach((feature,index)=>{const overlay=embeddedOverlay(feature,embeddedImages);if(overlay){const id=`embedded-${index}`;active.addSource(id,{type:"image",...overlay} as SourceSpecification);active.addLayer({id:id+"-image",type:"raster",source:id,paint:{"raster-opacity":1}});embeddedLayerIds.set(feature.id,id+"-image");}});
          if(d.timeline) {
            const label=document.createElement("label");label.append(document.createTextNode("Time"));
            const chooser=document.createElement("select");chooser.setAttribute("aria-label","Map time");
            for(const value of d.timeline.values){const option=document.createElement("option");option.value=String(value);option.textContent=String(value);option.selected=value===timed.time;chooser.append(option);}
            chooser.addEventListener("change",()=>{const time=d.timeline!.values.find(v=>String(v)===chooser.value);saveState({time});void update();});label.append(chooser);controls.append(label);
          }
          for(const layer of d.layers) {
            const features=layer.features.filter(f=>f.geometry && !embeddedOverlay(f,embeddedImages)),pictureIds=layer.features.map(f=>embeddedLayerIds.get(f.id)).filter((id):id is string=>!!id);if(!features.length && !pictureIds.length)continue;
            const source=`source-${layer.id}`;
            active.addSource(source,{type:"geojson",data:featureCollection(features),...(layer.kind==="clusters" && {cluster:true,clusterRadius:40})} as GeoJSONSourceSpecification);
            const ids:string[]=[...pictureIds];
            const add=(spec:unknown)=>{active.addLayer(spec as LayerSpecification);ids.push((spec as LayerSpecification).id);};
            if(layer.kind==="heat")add({id:`${layer.id}-heat`,type:"heatmap",source,paint:{"heatmap-opacity":layer.opacity,"heatmap-radius":25}});
            else {
              add({id:`${layer.id}-fill`,type:"fill",source,filter:["==",["geometry-type"],"Polygon"],paint:{"fill-color":layerColor(layer),"fill-opacity":layer.kind==="regions" ? layer.opacity : 0.35*layer.opacity}});
              add({id:`${layer.id}-line`,type:"line",source,filter:["in",["geometry-type"],["literal",["LineString","Polygon"]]],paint:{"line-color":layer.kind==="regions" ? "#546171" : palette[1],"line-width":layer.kind==="regions" ? 0.7 : 2,"line-opacity":layer.opacity}});
              const height=features.some(f=>typeof f.display.height==="number");
              if(height)add({id:`${layer.id}-height`,type:"fill-extrusion",source,filter:["==",["geometry-type"],"Polygon"],paint:{"fill-extrusion-color":layerColor(layer),"fill-extrusion-height":["coalesce",["get","height",["get","__map"]],0],"fill-extrusion-opacity":layer.opacity}});
              add({id:`${layer.id}-points`,type:"circle",source,filter:["==",["geometry-type"],"Point"],paint:{"circle-color":layerColor(layer),"circle-radius":["case",["has","radius",["get","__map"]],["number",["get","radius",["get","__map"]]],["==",["typeof",["get","size",["get","__map"]]],"number"],["interpolate",["linear"],["get","size",["get","__map"]],0,5,500,14],6],"circle-stroke-color":"#ffffff","circle-stroke-width":1,"circle-opacity":layer.opacity}} as LayerSpecification);
              if(layer.kind==="clusters")add({id:`${layer.id}-cluster`,type:"circle",source,filter:["has","point_count"],paint:{"circle-color":palette[2],"circle-radius":14}});
            }
            const toggle=document.createElement("input");toggle.type="checkbox";toggle.checked=ui.visibility[layer.id]??layer.visible;
            const label=document.createElement("label");label.append(toggle,document.createTextNode(layer.name+(layer.valueLabel ? ` · ${layer.valueLabel}` : "")));controls.append(label);
            const legend=document.createElement("div");legend.className="bdobb-maps-legend";
            const ramp=quantitativeRamp(layer);
            if(ramp) {
              const scale=document.createElement("div");scale.className="bdobb-maps-scale";
              scale.setAttribute("role","group");scale.setAttribute("aria-label",layer.valueLabel || layer.name);
              const strip=document.createElement("div");strip.className="bdobb-maps-gradient";
              strip.style.backgroundImage=`linear-gradient(to right, ${ramp.low}, ${ramp.high})`;
              const ticks=document.createElement("div");ticks.className="bdobb-maps-ticks";
              for(const value of [ramp.min,ramp.min/2+ramp.max/2,ramp.max]){
                const tick=document.createElement("span");tick.textContent=String(Number(value.toPrecision(7)));ticks.append(tick);
              }
              scale.append(strip,ticks);legend.append(scale);
            }
            for(const entry of layerLegend(layer).filter(e=>!ramp || e.label==="No value")){const span=document.createElement("span"),swatch=document.createElement("i");swatch.style.backgroundColor=entry.color;span.append(swatch,document.createTextNode(entry.label));legend.append(span);}controls.append(legend);
            const visibility=()=>{for(const id of ids)active.setLayoutProperty(id,"visibility",toggle.checked ? "visible" : "none");};toggle.addEventListener("change",()=>{visibility();saveState({visibility:{...readState(model.get("state")).visibility,[layer.id]:toggle.checked}});});visibility();
            for(const f of features)if(f.geometry?.type==="Point" && (f.display.tag!=null || f.display.marker!=null)) {
              const element=document.createElement("span");element.style.cssText="background:#fbbf24;color:#111827;padding:2px 4px;border-radius:4px;font:11px system-ui";
              element.textContent=f.display.tag!=null ? String(f.display.tag) : f.display.marker==="star" ? "★" : String(f.display.marker);
              const marker=new Marker({element}).setLngLat(f.geometry.coordinates as [number,number]).addTo(active);markers.push(marker);
              element.hidden=!toggle.checked;
              element.addEventListener("click",()=>select(f.properties));toggle.addEventListener("change",()=>{element.hidden=!toggle.checked;});
            }
          }
          const v=d.view;
          if(!globe && points.length && !v.center && !v.bounds && !v.place) {
            const bounds=points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]) as [number,number,number,number];
            if(bounds[0]===bounds[2] && bounds[1]===bounds[3])active.jumpTo({center:[bounds[0],bounds[1]],zoom:8});
            else if(markers.length || known.some(f=>f.geometry?.type==="Polygon" || f.geometry?.type==="MultiPolygon")) {
              const fit=()=>{
                const credit=canvas.querySelector(".maplibregl-ctrl-attrib");
                const creditHeight=credit?.getBoundingClientRect().height ?? 0;
                const padding={top:25,right:45,bottom:Math.ceil(creditHeight)+20,left:45};
                active.fitBounds(bounds,{padding,duration:0,maxZoom:17});
              };
              fit();
              refitOnResize=fit;
            } else active.fitBounds(bounds,{padding:45,duration:0,maxZoom:17});
          }
          if(v.bounds) {
            const bounds=v.bounds as [number,number,number,number];
            const fit=()=>active.fitBounds(bounds,{padding:25,duration:0});
            fit();
            if(d.stateInsets)refitOnResize=fit;
          }
          if(v.center)active.jumpTo({center:v.center as [number,number],zoom:v.zoom as number|undefined,bearing:v.bearing as number|undefined,pitch:v.pitch as number|undefined});
          else if(v.pitch!==undefined)active.setPitch(v.pitch as number);
          if(globe && v.zoom===undefined && !v.bounds) {
            const center=(v.center ?? [0,0]) as [number,number];
            refitOnResize=()=>fitGlobe(active,canvas,center);
            refitOnResize();
          }
          // Keep normalized selection/layout scoping while respecting saved/manual cameras.
          if(ui.viewport && ui.viewport.stateInsets===d.stateInsets) {
            refitOnResize=undefined;
            active.jumpTo(ui.viewport);
          }
          active.on("moveend",()=>{if(dead || current!==generation || resizing)return;refitOnResize=undefined;const center=active.getCenter();saveState({viewportSelection:selection,viewport:{center:[center.lng,center.lat],zoom:active.getZoom(),pitch:active.getPitch(),bearing:active.getBearing(),...(d.stateInsets && {stateInsets:true as const})}});});
          if(v.place)warnings.push(`Opening place “${String(v.place)}” is unavailable in the offline index.`);
          status.textContent=[`${count} features · ${d.layers.length} layers`,...warnings].join("\n");
          const pointLayers=d.layers.filter(layer=>layer.features.some(f=>typeof f.properties.details==="string" && f.geometry?.type==="Point")).map(layer=>layer.id+"-points").filter(id=>active.getLayer(id));
          // Hover on desktop, tap to pin on touch. Only explicit detail points
          // participate; keep ordinary map feature selection unchanged.
          const detailLayers = d.layers.filter(layer => layer.pointColor && layer.features.length)
            .map(layer => layer.id + "-points").filter(id => active.getLayer(id));
          let hover: Popup | undefined;
          let pinned: Popup | undefined;
          let last: string | undefined;
          const clearHover = () => { hover?.remove(); hover=undefined; last=undefined; };
          if (detailLayers.length) {
            active.on("mousemove", event => {
              const feature = active.queryRenderedFeatures(event.point,{layers:detailLayers})[0];
              const details = feature?.properties.details;
              if (typeof details !== "string" || pinned?.isOpen()) { clearHover(); return; }
              if (details === last) return;
              clearHover();
              last=details;
              hover = new Popup({closeButton:false,closeOnClick:false,className:"map-event-hover"})
                .setLngLat(event.lngLat).setText(details).addTo(active);
            });
            active.getCanvas().addEventListener("mouseleave", clearHover);
          }
          active.on("click",event=>{
            if (detailLayers.length) {
              clearHover();
              pinned?.remove();
              const eventFeature = active.queryRenderedFeatures(event.point,{layers:detailLayers})[0];
              if (typeof eventFeature?.properties.details === "string") {
                pinned = new Popup({className:"map-event-details"}).setLngLat(event.lngLat)
                  .setText(eventFeature.properties.details).addTo(active);
                return;
              }
            }
            // Query rendered circles so hidden layers and the far side of the globe
            // cannot steal a tap. Choose the nearest center when touch targets overlap.
            if(pointLayers.length) {
              const {x,y}=event.point;
              const hits=active.queryRenderedFeatures([[x-14,y-14],[x+14,y+14]],{layers:pointLayers});
              let best:typeof hits[number]|undefined;
              let distance=Infinity;
              for(const hit of hits) {
                if(hit.geometry.type!=="Point" || typeof hit.properties.details!=="string")continue;
                const pixel=active.project(hit.geometry.coordinates as [number,number]);
                const delta=Math.hypot(pixel.x-x,pixel.y-y);
                if(delta<=14+Math.min(48,Math.max(6,Number(hit.properties.radius)||6)) && delta<distance){best=hit;distance=delta;}
              }
              if(best && best.geometry.type==="Point") {
                select(best.properties);
                new Popup().setLngLat(best.geometry.coordinates as [number,number]).setText(best.properties.details).addTo(active);
                return;
              }
            }
            const f=active.queryRenderedFeatures(event.point).find(f=>f.layer.id!=="background" && !f.layer.id.startsWith("base-"));
            if(f){const {__map,__mapValue,...properties}=f.properties;select(properties);new Popup().setLngLat(event.lngLat).setText(JSON.stringify(properties,null,2)).addTo(active);}
          });
        } catch(error) {status.textContent=error instanceof Error ? error.message : "Map could not draw this payload.";}
      });
    } catch(error) {status.textContent=error instanceof Error ? error.message : "Map could not read this payload.";}
  }
  for(const event of events)model.on(event,update);signal?.addEventListener("abort",dispose,{once:true});update();
  return dispose;
}
export default {render};
