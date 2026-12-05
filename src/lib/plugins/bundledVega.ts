// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import type { PluginWidgetDef, ResolvedPluginWidget } from "./manifest";
import type { VerifiedBundle } from "./packages";

const widget: PluginWidgetDef = {
  id: "vega", name: "Vega", description: "Bundled Vega and Vega-Lite charts",
  handles: [{type:"chart-vegalite"}], permissions: ["core:data:read"], params: [],
  model: {traits:{data:{bind:"data", access:"read"}, theme:{bind:"theme", access:"read"}}}, grid: {w:20, h:12},
};
export const bundledVega: ResolvedPluginWidget = {
  widget, plugin: {id:"bdobb-vega", version:"0.1.0", name:"Vega", description:widget.description,
    widgets:[widget], entry:{module:"entry.js",styles:[]}, csp:{}, files:{}, digest:"bundled"},
};
let pending: Promise<VerifiedBundle> | undefined;
export function loadBundledVega() {
  return pending ??= import("virtual:bdobb-vega").then(({default:source}) => ({
    entry:new TextEncoder().encode(source).buffer,
    styles:["html,body,#root,#root > div{height:100%;width:100%;margin:0} #root svg{display:block}"],
  })).catch(error => {pending = undefined; throw error;});
}
