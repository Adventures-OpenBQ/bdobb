// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import {expect,test} from 'vitest';
import {createExpression} from '@maplibre/maplibre-gl-style-spec';
import type {MapLayer} from '../src/model';
import {normalizeMap} from "../src/normalize";
import {layerColor,layerLegend} from '../src/colors';
const layer=(values:unknown[]):MapLayer=>({id:'l',kind:'regions',name:'Rates',visible:true,opacity:1,features:values.map((value,i)=>({id:String(i),geometry:null,properties:{},display:{value}}))});
function color(expression:unknown,value:unknown,category?:string){
 const result=createExpression(expression,'fill-color',{type:'color'});expect(result.result).toBe('success');if(result.result!=='success')throw Error('Invalid MapLibre color expression');
 return result.value.evaluate({zoom:1},{type:'Polygon',properties:{__mapValue:value,__map:{value,category}}});
}
test('actual MapLibre evaluator shades distinct values and preserves missing versus zero',()=>{
 const l=layer([0,5,10,null]),expression=layerColor(l);
 expect(color(expression,0)).not.toEqual(color(expression,10));expect(color(expression,null)).not.toEqual(color(expression,0));expect(color(expression,'')).toEqual(color(expression,null));
 expect(layerLegend(l).map(x=>x.label)).toEqual(['0','10','No value']);
});
test('constant values and categories produce valid colors and explicit legends',()=>{
 const constant=layer([5,5]);expect(color(layerColor(constant),5)).not.toEqual(color(layerColor(constant),null));
 const l=layer([1,2]);l.features[0].display.category='Retail';l.features[1].display.category='Office';
 expect(color(layerColor(l),1,'Retail')).not.toEqual(color(layerColor(l),2,'Office'));expect(layerLegend(l).map(x=>x.label)).toEqual(['Retail','Office']);
});
test('fixed timeline domain keeps a value the same color across slices',()=>{
 const a=layer([2,4]),b=layer([4,8]);a.valueDomain=[0,10];b.valueDomain=[0,10];
 expect(color(layerColor(a),4)).toEqual(color(layerColor(b),4));
});

test('a region layer with only missing values paints its no-value swatch',()=>{
 const empty=layer([null,undefined]);
 expect(layerLegend(empty)).toEqual([{label:'No value',color:layerColor(empty)}]);
});

test("event layers keep their declared severity color on points and in the legend", () => {
  const layer = normalizeMap({layers:[{kind:"points",name:"Orange",pointColor:"#ff7f0e",
    points:[{lat:10,lon:20,radius:8,details:"Event details"}]}]}).layers[0];
  expect(layerColor(layer)).toBe("#ff7f0e");
  expect(layerLegend(layer)).toEqual([{label:"Orange",color:"#ff7f0e"}]);
  expect(layer.features[0].display.radius).toBe(8);
});
