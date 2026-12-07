// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {Geometry,MapDescription,MapFeature,RecordValue} from './model';
type Boundary={id:string;geometry:Geometry;properties?:{ct?:number[]}};
type Place={id:string;names:string[];country:string;coordinates:[number,number]};
type GeoData={version:number;attribution:string;regions:Record<string,{features:Boundary[]}>;places:Place[];regionNames:Record<string,Record<string,string>>;countryNames:Record<string,{id:string;name:string}>};
const key=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function bounds(g:Geometry):[number,number,number,number] {
 let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
 const walk=(v:unknown)=>{if(!Array.isArray(v))return;if(typeof v[0]==='number' && typeof v[1]==='number'){west=Math.min(west,v[0]);east=Math.max(east,v[0]);south=Math.min(south,v[1]);north=Math.max(north,v[1]);}else v.forEach(walk);};walk(g.coordinates);
 return [west,south,east,north];
}
// Fit the displaced state within its inset. Unwrap Aleutian longitudes and
// use Mercator Y so the outline keeps its aspect ratio in the map canvas.
function insetGeometry(geometry:Geometry,west:number,east:number,south:number,north:number):Geometry {
 const rad=Math.PI/180;
 const mercator=(lat:number)=>Math.log(Math.tan(Math.PI/4+lat*rad/2))/rad;
 const latitude=(y:number)=>(2*Math.atan(Math.exp(y*rad))-Math.PI/2)/rad;
 const visit=(node:unknown,point:(x:number,y:number)=>number[]):unknown=>{
   if(!Array.isArray(node))return node;
   if(typeof node[0]==='number')return point(node[0]>0 ? node[0]-360 : node[0],mercator(node[1]));
   return node.map(child=>visit(child,point));
 };
 let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
 visit(geometry.coordinates,(x,y)=>{
   left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
   return [];
 });
 const scale=Math.min((east-west)/(right-left),(mercator(north)-mercator(south))/(top-bottom));
 const coordinates=visit(geometry.coordinates,(x,y)=>[
   (west+east)/2+(x-(left+right)/2)*scale,latitude(mercator(south)+(y-bottom)*scale),
 ]);
 return {...geometry,coordinates};
}
function center(f:Boundary):[number,number] {
 const ct=f.properties?.ct;if(ct?.length===2 && ct.every(Number.isFinite))return [ct[0],ct[1]];
 const [w,s,e,n]=bounds(f.geometry);return [(w+e)/2,(s+n)/2];
}
function arc(a:[number,number],b:[number,number]) {
 const r=Math.PI/180,[lon1,lat1]=a.map(v=>v*r),[lon2,lat2]=b.map(v=>v*r);
 const omega=2*Math.asin(Math.min(1,Math.sqrt(Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2)));
 if(Math.abs(Math.sin(omega))<1e-8)return [a,b];
 return Array.from({length:33},(_,i)=>{const f=i/32,x=Math.sin((1-f)*omega)/Math.sin(omega),y=Math.sin(f*omega)/Math.sin(omega),xx=x*Math.cos(lat1)*Math.cos(lon1)+y*Math.cos(lat2)*Math.cos(lon2),yy=x*Math.cos(lat1)*Math.sin(lon1)+y*Math.cos(lat2)*Math.sin(lon2),zz=x*Math.sin(lat1)+y*Math.sin(lat2);return [Math.atan2(yy,xx)/r,Math.atan2(zz,Math.hypot(xx,yy))/r];});
}
/** Only a bundled, integrity-checked offline index. Never a geocoder fallback. */
export class Geography {
 private readonly data:GeoData;
 private readonly sets=new Map<string,Map<string,Boundary>>();
 private readonly places=new Map<string,Map<string,Place>>();
 private readonly names=new Map<string,Boundary[]>();
 readonly attribution:string;
 constructor(raw:unknown) {
  const d=raw as GeoData;if(d?.version!==1 || !d.regions || !Array.isArray(d.places) || typeof d.attribution!=='string')throw Error('Packaged geography is invalid');this.data=d;this.attribution=d.attribution;
  for(const [set,collection] of Object.entries(d.regions))this.sets.set(set,new Map(collection.features.map(f=>[f.id,f])));
  for(const p of d.places)for(const name of p.names)for(const k of [p.country+'|'+key(name),'|'+key(name)]) {
    const matches=this.places.get(k)??new Map<string,Place>();matches.set(p.id,p);this.places.set(k,matches);
  }
  const add=(name:string,f:Boundary|undefined)=>{if(!f)return;const k=key(name),matches=this.names.get(k)??[];if(!matches.includes(f))matches.push(f);this.names.set(k,matches);};
  for(const [set,names] of Object.entries(d.regionNames))for(const [code,name] of Object.entries(names))add(name,this.sets.get(set)?.get(code));
  for(const c of Object.values(d.countryNames))add(c.name,this.sets.get('countries')?.get(c.id));
 }
 outlines() {return structuredClone({type:'FeatureCollection',features:this.data.regions.countries.features});}
 region(set:string,code:string) {return this.sets.get(set)?.get(code)?.geometry;}
 locate(place:RecordValue):[number,number]|undefined {
  if(typeof place.city==='string') {
   const matches=this.places.get((typeof place.country==='string' ? place.country.toUpperCase() : '')+'|'+key(place.city));
   return matches?.size===1 ? [...matches.values()][0].coordinates : undefined;
  }
  if(typeof place.state==='string') {
   const ca=place.state.startsWith('CA-') ? place.state : place.country==='CA' ? 'CA-'+place.state : undefined;
   const f=ca ? this.sets.get('admin1')?.get(ca) : this.sets.get('us-states')?.get(place.state);return f ? center(f) : undefined;
  }
  if(typeof place.country==='string') {
   const id=this.data.countryNames[place.country]?.id??place.country,f=this.sets.get('countries')?.get(id);return f ? center(f) : undefined;
  }
  return undefined;
 }
 view(name:string):{bounds:[number,number,number,number]}|undefined {
  const matches=this.names.get(key(name));return matches?.length===1 ? {bounds:bounds(matches[0].geometry)} : undefined;
 }
 apply(input:MapDescription):{map:MapDescription;warnings:string[]} {
  const map=structuredClone(input),warnings:string[]=[];
  for(const layer of map.layers) {
   const features:MapFeature[]=[];
   for(const f of layer.features) {
    if(f.geometry){features.push(f);continue;}
    const coordinate=f.location ? this.locate(f.location) : undefined;
    if(coordinate)features.push({...f,geometry:{type:'Point',coordinates:[...coordinate]}});
    else warnings.push('A named location is unavailable or ambiguous in the offline index.');
   }
   if(layer.regions) {
    const region=layer.regions;
    const max=region.items.reduce((m,r)=>typeof r.value==='number' && Number.isFinite(r.value) ? Math.max(m,r.value) : m,1);
    for(const [i,item] of region.items.entries()) {
     const boundary=this.sets.get(region.set)?.get(String(item.code));
     if(!boundary){warnings.push(`Region ${String(item.code).slice(0,80)} is unavailable in the offline index.`);continue;}
     let geometry=boundary.geometry;const display:RecordValue={value:item.value,label:item.label??item.code};
     if(layer.kind==='columns') {
      if(typeof item.value!=='number' || !Number.isFinite(item.value) || item.value<0){warnings.push('A column value is missing or negative.');continue;}
      const [x,y]=center(boundary),s=0.15;geometry={type:'Polygon',coordinates:[[[x-s,y-s],[x+s,y-s],[x+s,y+s],[x-s,y+s],[x-s,y-s]]]};display.height=item.value/max*400000;
     }
     features.push({id:`${layer.id}-${item.code}-${i}`,geometry:structuredClone(geometry),properties:structuredClone(item),display,...(map.timeline && {time:item[map.timeline.field]})});
    }
    if(region.set==='us-states' && layer.kind==='regions' && map.layers.length===1 &&
       !layer.features.length && !map.sources.length && !map.basemap && !Object.keys(map.view).length &&
       features.some(f=>typeof f.display.value==='number')) {
     map.stateInsets=true;
     map.view.bounds=[-131,22,-66,50];
     for(const feature of features) {
       if(feature.properties.code==='AK')feature.geometry=insetGeometry(feature.geometry!,-129.5,-119.5,25.5,32);
       if(feature.properties.code==='HI')feature.geometry=insetGeometry(feature.geometry!,-117,-110,25.5,29.5);
     }
    }
    delete layer.regions;
   }
   if(layer.flows) {
    for(const [i,flow] of layer.flows.entries()) {
     const locate=(v:unknown)=>Array.isArray(v) ? v as [number,number] : this.locate(v as RecordValue);
     const from=locate(flow.from),to=locate(flow.to);
     if(!from || !to){warnings.push('A flow endpoint is unavailable or ambiguous in the offline index.');continue;}
     features.push({id:`${layer.id}-flow-${i}`,geometry:{type:'LineString',coordinates:arc(from,to)},properties:structuredClone(flow),display:{label:flow.label,value:flow.value}});
    }
    delete layer.flows;
   }
   layer.features=features;
  }
  if(typeof map.view.place==='string') {
   const view=this.view(map.view.place);
   if(view){map.view={...map.view,...view};delete map.view.place;}else warnings.push('Opening place is unavailable or ambiguous in the offline index.');
  }
  return {map,warnings};
 }
}
