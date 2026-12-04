// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type {MapLayer} from './model';
const palette=['#38bdf8','#fbbf24','#a78bfa','#34d399','#fb7185','#f97316'];
const missing='#64748b',low='#fff1b8',high='#b22236';
const value=['get','__mapValue'];
const categories=(l:MapLayer)=>[...new Set(l.features.map(f=>f.display.category).filter(v=>typeof v==='string'))] as string[];
function domain(l:MapLayer):[number,number]|undefined {
 if(l.valueDomain)return l.valueDomain;
 let min=Infinity,max=-Infinity;
 for(const f of l.features)if(typeof f.display.value==='number' && Number.isFinite(f.display.value)){min=Math.min(min,f.display.value);max=Math.max(max,f.display.value);}
 return min===Infinity ? undefined : [min,max];
}
export function layerColor(l:MapLayer):unknown {
 if(l.pointColor)return l.pointColor;
 const cats=categories(l);if(cats.length>32)throw Error('Map categories exceed the 32-category limit.');
 if(cats.length)return ['match',['get','category',['get','__map']],...cats.flatMap((c,i)=>[c,palette[i%palette.length]]),missing];
 if(l.features.some(f=>f.display.literalColor))return ['to-color',['get','literalColor',['get','__map']],palette[0]];
 if(l.features.some(f=>typeof f.display.markerColor==='string'))return ['match',['get','markerColor',['get','__map']],'positive','#34d399','negative','#fb7185','neutral',missing,palette[0]];
 const d=domain(l);if(!d)return l.kind==='regions' ? missing : palette[0];
 const color=d[0]===d[1] ? high : ['interpolate',['linear'],value,d[0],low,d[1],high];
 return ['case',['==',['typeof',value],'number'],color,missing];
}
export function layerLegend(l:MapLayer):{label:string;color:string}[] {
 if(l.pointColor)return [{label:l.name,color:l.pointColor}];
 const cats=categories(l);if(cats.length)return cats.slice(0,32).map((label,i)=>({label,color:palette[i%palette.length]}));
 const d=domain(l);if(!d)return l.kind==='regions' ? [{label:'No value',color:missing}] : [];
 const entries=[{label:String(d[0]),color:d[0]===d[1] ? high : low}];if(d[0]!==d[1])entries.push({label:String(d[1]),color:high});
 if(l.features.some(f=>typeof f.display.value!=='number' || !Number.isFinite(f.display.value)))entries.push({label:'No value',color:missing});return entries;
}

export function quantitativeRamp(layer:MapLayer) {
 const range=domain(layer);
 if(!range || range[0]===range[1] || categories(layer).length ||
    layer.features.some(f=>typeof f.display.markerColor==='string'))return;
 return {min:range[0], max:range[1], low, high};
}
