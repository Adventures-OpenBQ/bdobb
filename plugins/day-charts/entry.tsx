// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { createRoot } from "react-dom/client";
import { DayChartStrip, type StripData } from "./DayChartStrip";

export type DayChartData = StripData & {
  selectable: boolean;
  reorderable: boolean;
  colors: Record<string,string>;
};
type Model = {
  get(name: "data"): Omit<DayChartData,"tiles"|"logos"|"quotes">;
  get<K extends "tiles"|"logos"|"quotes">(name: K): DayChartData[K];
  set(name: "intent", value: unknown): void;
  save_changes(): void;
  on(event: string, fn: () => void): void;
  off(event: string, fn: () => void): void;
};

export default {
  render({ model, el }: { model: Model; el: HTMLElement }) {
    const root = createRoot(el);
    let membership: string;
    function send(kind: string, value: unknown) {
      model.set("intent", { kind, value, membership });
      model.save_changes();
    }
    const viewport = (symbols: string[]) => send("viewport", symbols);
    const select = (symbol: string) => send("select", symbol);
    const reorder = (symbols: string) => send("reorder", symbols);
    const data: DayChartData = {...model.get("data"), tiles:model.get("tiles"), quotes:model.get("quotes"), logos:model.get("logos")};
    const draw = () => {
      membership = data.params.symbol ?? "";
      for (const [name, value] of Object.entries(data.colors)) el.style.setProperty(name, value);
      root.render(<DayChartStrip {...data} onViewport={viewport}
        onSelectSymbol={data.selectable ? select : undefined}
        onReorder={data.reorderable ? reorder : undefined} />);
    };
    const listeners = {
      data: () => { Object.assign(data, model.get("data")); draw(); },
      tiles: () => { data.tiles = model.get("tiles"); draw(); },
      quotes: () => { data.quotes = model.get("quotes"); draw(); },
      logos: () => { data.logos = model.get("logos"); draw(); },
    };
    for (const [key,fn] of Object.entries(listeners)) model.on("change:"+key, fn);
    draw();
    return () => {
      for (const [key,fn] of Object.entries(listeners)) model.off("change:"+key, fn);
      root.unmount();
    };
  },
};
