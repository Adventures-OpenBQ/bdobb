// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef, useState } from "react";
import { isPluginHostPlatform } from "../../lib/plugins/platform";
import { DayChartAddIn } from "./DayChartAddIn";
import { DayChartStrip } from "./DayChartStrip";
import { useDayQuotes } from "../../hooks/useDayQuotes";
import { useDayLogos } from "../../hooks/useDayLogos";
import { useDayCharts } from "../../hooks/useDayCharts";
import { useResolvedTheme } from "../../hooks/useResolvedTheme";
import { daySymbols } from "../../lib/dayChart";
import { KLINE_MISSING_MESSAGE } from "../../lib/liveChartEngine";
import type { DayChartBase } from "../../lib/mountDayChart";
import { useDelegatedAddIn } from "../../lib/plugins/delegatedAddIn";
import type { BackendConfig } from "../../lib/types";
import { validDayOrder } from "./dayChartIntent";

export const DAY_CHART_TYPE = "day_chart";
/** bdobb's colours under the FINOS Workspace theme token names the add-in reads. */
const finosTokens: Record<string,string> = {background:"--bg", card:"--bg-card", "card-foreground":"--text", foreground:"--text", border:"--border",
  accent:"--accent", "alert-success":"--positive", "alert-error":"--negative"};

/**
 * The Day Chart. The card fetches in both editions: tiles for the symbols near
 * the viewport (`day_charts`), quotes over `live_grid_ws`, logos. Browser and Android fallback modes
 * draw them with the SVG strip. Supported packaged plugin hosts hand them to the installed
 * KLineChart add-in's `day_chart` widget (charting-plugins 0.3.0, 2026-12-06);
 * without it the card says how to install it, and with no strip asking for
 * tiles nothing is fetched.
 */
export function DayChartRenderer({backend,params,refreshKey=0,onSnapshot,onSelectSymbol,onReorder,selectionError,config}:{
  backend:BackendConfig; params:Record<string,string>; refreshKey?:number; onSnapshot?:(at:number|null)=>void;
  onSelectSymbol?:(symbol:string)=>void; onReorder?:(symbols:string)=>void; selectionError?:string;
  /** The card's settings for the add-in (its `config` trait). */
  config?:Record<string,unknown>;
}) {
  const input = params.symbol ?? "";
  const symbols = useMemo(() => { try { return daySymbols(input); } catch { return []; } }, [input]);
  const [viewport, setViewport] = useState<string[]>([]);
  const nearby = viewport.filter(s => symbols.includes(s));
  const {tiles,fetchedAt} = useDayCharts(backend,symbols,nearby,refreshKey,params.days);
  useEffect(() => { onSnapshot?.(fetchedAt); }, [fetchedAt,onSnapshot]);
  const {quotes,status:quoteStatus} = useDayQuotes(backend,nearby.filter(s => tiles[s] && tiles[s].status !== "error"));
  const native = isPluginHostPlatform();
  const logos = useDayLogos(backend,nearby.filter(s => tiles[s]?.logo_path === `/symbol_logo?symbol=${encodeURIComponent(s)}`),native);
  const mode = useResolvedTheme();
  const engine = useDelegatedAddIn(DAY_CHART_TYPE);
  const base = useDayChartBase({tiles,logos,params,mode,config,selectable:!!onSelectSymbol,reorderable:!!onReorder,viewport});
  const writes = useMemo(() => ({
    param(name: string, value: unknown) {
      if (name === "selected_symbol" && typeof value === "string" && symbols.includes(value) && onSelectSymbol) { onSelectSymbol(value); return true; }
      if (name === "symbol" && validDayOrder(value,symbols) && onReorder) { onReorder(value); return true; }
      return false;
    },
    state(value: unknown) {
      const visible = value && typeof value === "object" && "visible" in value ? value.visible : undefined;
      if (!Array.isArray(visible) || visible.length > symbols.length || !visible.every(s => typeof s === "string" && symbols.includes(s))) return false;
      setViewport(visible);
      return true;
    },
  }), [symbols,onSelectSymbol,onReorder]);
  if (native) {
    if (!engine.addIn) return <p className="day-chart-addin-missing" role="alert">{KLINE_MISSING_MESSAGE}</p>;
    return <DayChartAddIn key={engine.key} addIn={engine.addIn} base={base} quotes={quotes} quoteStatus={quoteStatus} mode={mode}
      selectionError={selectionError} writes={writes}/>;
  }
  return <DayChartStrip params={params} tiles={tiles} quotes={quotes} quoteStatus={quoteStatus} logos={logos} selectionError={selectionError}
    onViewport={setViewport} onSelectSymbol={onSelectSymbol} onReorder={onReorder}/>;
}

/**
 * The add-in's card values. `data` is a new object only when tiles or logos
 * change, so a quote or a viewport change never re-sends the history. A
 * read-only card, or one whose selection would replace its watchlist, turns
 * the add-in's reorder or select off.
 */
function useDayChartBase({tiles,logos,params,mode,config,selectable,reorderable,viewport}:{
  tiles:Record<string,unknown>; logos:Record<string,string>; params:Record<string,string>; mode:"light"|"dark";
  config?:Record<string,unknown>; selectable:boolean; reorderable:boolean; viewport:string[];
}): DayChartBase {
  const stableTiles = useShallowStable(tiles), stableLogos = useShallowStable(logos);
  const data = useMemo(() => ({schema_version:1, tiles:Object.values(stableTiles), logos:stableLogos}), [stableTiles,stableLogos]);
  const theme = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const tokens = Object.fromEntries(Object.entries(finosTokens).map(([token,name]) => [token,style.getPropertyValue(name).trim()]).filter(([,v]) => v));
    const font = getComputedStyle(document.body).fontFamily;
    return {mode, tokens: font && font.length <= 200 ? {...tokens, "font-family": font} : tokens};
  }, [mode]);
  const settings = useMemo(() => ({...config, ...(selectable ? {} : {select:false}), ...(reorderable ? {} : {reorder:false})}),
    [config,selectable,reorderable]);
  const state = useMemo(() => ({visible:viewport}), [viewport]);
  return useMemo(() => ({data, params, theme, config:settings, state}), [data,params,theme,settings,state]);
}

/** The previous record while every entry is the same value: the day hooks answer a fresh `{}` while they settle. */
function useShallowStable<T>(record: Record<string,T>): Record<string,T> {
  const last = useRef(record);
  const keys = Object.keys(record), prior = last.current;
  const same = keys.length === Object.keys(prior).length && keys.every(k => Object.hasOwn(prior,k) && prior[k] === record[k]);
  useEffect(() => { if (!same) last.current = record; });
  return same ? prior : record;
}
