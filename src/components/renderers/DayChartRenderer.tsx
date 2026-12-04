// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { DayChartStrip } from "../../../plugins/day-charts/DayChartStrip";
import { useDayQuotes } from "../../hooks/useDayQuotes";
import { useDayLogos } from "../../hooks/useDayLogos";
import { useDayCharts } from "../../hooks/useDayCharts";
import { useResolvedTheme } from "../../hooks/useResolvedTheme";
import { daySymbols } from "../../lib/dayChart";
import type { BackendConfig } from "../../lib/types";
import { validDayOrder } from "./dayChartIntent";

const Frame = lazy(async () => {
  const [{ BundledDayChartFrame }, packageModule] = await Promise.all([
    import("./BundledDayChartFrame"), import("virtual:bdobb-day-charts"),
  ]);
  try {
    const bundle = await packageModule.load();
    return {default: (props: Omit<Parameters<typeof BundledDayChartFrame>[0], "bundle">) =>
      <BundledDayChartFrame {...props} bundle={bundle}/>};
  } catch {
    return {default: () => <p role="alert">The bundled Day Charts extension could not be loaded.</p>};
  }
});
const themeTokens = ["--accent", "--bg", "--bg-card", "--bg-elevated", "--border", "--negative", "--positive", "--text", "--text-muted"];

export function DayChartRenderer({backend,params,refreshKey=0,onSnapshot,onSelectSymbol,onReorder,selectionError}:{
  backend:BackendConfig; params:Record<string,string>; refreshKey?:number; onSnapshot?:(at:number|null)=>void;
  onSelectSymbol?:(symbol:string)=>void; onReorder?:(symbols:string)=>void; selectionError?:string;
}) {
  const input = params.symbol ?? "";
  const symbols = useMemo(() => { try { return daySymbols(input); } catch { return []; } }, [input]);
  const [viewport, setViewport] = useState<string[]>([]);
  const nearby = viewport.filter(s => symbols.includes(s));
  const {tiles,fetchedAt} = useDayCharts(backend,symbols,nearby,refreshKey,params.days);
  useEffect(() => { onSnapshot?.(fetchedAt); }, [fetchedAt,onSnapshot]);
  const {quotes,status:quoteStatus} = useDayQuotes(backend,nearby.filter(s => tiles[s] && tiles[s].status !== "error"));
  const native = isTauri();
  const logos = useDayLogos(backend,nearby.filter(s => tiles[s]?.logo_path === `/symbol_logo?symbol=${encodeURIComponent(s)}`),native);
  const mode = useResolvedTheme();
  const colors = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    return { "color-scheme": mode, ...Object.fromEntries(themeTokens.map(name => [name,style.getPropertyValue(name)])) };
  }, [mode]);
  const data = {params,tiles,quotes,quoteStatus,logos,selectionError,colors,selectable:!!onSelectSymbol,reorderable:!!onReorder};
  function handleIntent(raw: unknown) {
    if (!raw || typeof raw !== "object" || !("membership" in raw) || raw.membership !== input || !("kind" in raw) || !("value" in raw)) return;
    const {kind,value} = raw;
    if (kind === "viewport" && Array.isArray(value) && value.length <= symbols.length && value.every(s => symbols.includes(s))) setViewport(value);
    if (kind === "select" && typeof value === "string" && symbols.includes(value)) onSelectSymbol?.(value);
    if (kind === "reorder" && validDayOrder(value,symbols)) onReorder?.(value);
  }
  if (native) return <Suspense fallback={null}><Frame data={data} onIntent={handleIntent} mode={mode}/></Suspense>;
  return <DayChartStrip {...data} onViewport={setViewport} onSelectSymbol={onSelectSymbol} onReorder={onReorder}/>;
}
