// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { capabilitiesTrait } from "./plugins/commands";
import { FRAME_SANDBOX, pluginFrameSrc } from "./plugins/frame";
import { startPluginHost } from "./plugins/host";
import type { ResolvedPluginWidget } from "./plugins/manifest";
import { loadBundle } from "./plugins/packages";
import { CommandError } from "./plugins/protocol";
import { buildTraitState } from "./plugins/traits";

/** What the card hands the Day Chart add-in, before the add-in's own trait bindings. */
export type DayChartBase = {
  /** The `day_charts` answer: `{ schema_version: 1, tiles, logos }`. Compared by identity: pass a new object only when it changes. */
  data: unknown;
  params: Record<string, string>;
  /** `{ mode, tokens }` under FINOS Workspace token names. */
  theme: unknown;
  config: Record<string, unknown>;
  state: unknown;
};

/** A live-grid quote row, as FINOS Workspace passes `live_grid_ws` messages to a stream widget. */
export type LiveGridRow = { symbol: string; price: number; change: number | null; change_percent: number | null; updated_ts: string };

export type DayChartWrites = {
  /** A parameter write (`symbol`, `selected_symbol`); true when the card took it. */
  param(name: string, value: unknown): boolean;
  /** The add-in's card state (`{ visible }`); true when taken. */
  state(value: unknown): boolean;
};

export type DayChartHost = {
  /** New card values: only the traits that changed go to the add-in. */
  update(base: DayChartBase): void;
  /** Quote rows, sent as one `stream` event per animation frame. */
  quotes(rows: LiveGridRow[]): void;
  /** The quote socket's state, as a `stream-status` event. */
  status(state: string): void;
  scheme(mode: "light" | "dark"): void;
  dispose(): void;
};

/**
 * The Day Chart in the native app draws in a sandboxed frame with the
 * installed KLineChart add-in's `day_chart` widget (charting-plugins 0.3.0,
 * 2026-12-06), on FINOS Workspace traits and events only: the card's values
 * reach the add-in through the widget's own `model.traits` bindings, quotes
 * arrive as `stream` events of live-grid rows, and the add-in's writes come
 * back by binding (`param:*`, `state`). bdobb keeps its own fetching (the
 * nearby tiles, the quote socket, logos), so the add-in asks the host for
 * nothing.
 */
export async function mountDayChart(el: HTMLElement, addIn: ResolvedPluginWidget, initial: DayChartBase,
  writes: DayChartWrites, signal: AbortSignal, onRuntimeError: (message: string) => void): Promise<DayChartHost> {
  const bundle = await loadBundle(addIn.plugin);
  signal.throwIfAborted();
  const { plugin, widget } = addIn;
  const binds = widget.model?.traits ?? {};
  const meta = { pluginId: plugin.id, version: plugin.version, widgetId: widget.id, instanceId: widget.id };
  const capabilities = capabilitiesTrait(widget.permissions);
  const traitsOf = (base: DayChartBase) => {
    const built = buildTraitState(widget, { ...base, widgetData: {}, definition: {}, capabilities });
    for (const [name, { bind }] of Object.entries(binds)) if (bind === "meta") built.state[name] = meta;
    return built;
  };
  const first = traitsOf(initial);
  const sent: Record<string, unknown> = { ...first.state };
  const same = (name: string, a: unknown, b: unknown) =>
    binds[name]?.bind === "data" ? a === b : JSON.stringify(a) === JSON.stringify(b);

  const frame = document.createElement("iframe");
  frame.title = "Day Chart";
  frame.className = "widget-frame";
  frame.setAttribute("sandbox", FRAME_SANDBOX);
  frame.referrerPolicy = "no-referrer";
  el.append(frame);
  return new Promise((resolve, reject) => {
    let ready = false;
    let pending: LiveGridRow[] = [];
    let animation: number | undefined;
    const dispose = () => {
      if (animation !== undefined) cancelAnimationFrame(animation);
      animation = undefined;
      pending = [];
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      host.dispose();
      frame.remove();
    };
    const abort = () => { dispose(); reject(new DOMException("Chart closed", "AbortError")); };
    const deadline = setTimeout(() => { dispose(); reject(new Error("Day Chart package did not start")); }, 35000);
    signal.addEventListener("abort", abort, { once: true });
    const host = startPluginHost(frame.contentWindow!, {
      module: bundle.entry.slice(0), styles: bundle.styles,
      initialTraits: first.state, writable: first.writable, permissions: widget.permissions,
      async onInvoke() { throw new CommandError("not_granted", "the Day Chart gets its tiles and quotes from the card, not by command"); },
      onWrite(written) {
        const accepted: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(written)) {
          const bind = binds[name]?.bind ?? "";
          const taken = bind.startsWith("param:") ? writes.param(bind.slice(6), value) : bind === "state" ? writes.state(value) : false;
          if (taken) { accepted[name] = value; sent[name] = value; }
        }
        return accepted;
      },
      onLog() {}, onCsp() {},
      onError(_phase, message) { dispose(); if (ready) onRuntimeError(message); else reject(new Error(message)); },
      onLoaded() {
        ready = true;
        clearTimeout(deadline);
        resolve({
          update(base) {
            const { state } = traitsOf(base);
            const changes: Record<string, unknown> = {};
            for (const [name, value] of Object.entries(state)) if (!same(name, sent[name], value)) changes[name] = sent[name] = value;
            if (Object.keys(changes).length) host.pushTraits(changes);
          },
          quotes(rows) {
            if (!rows.length) return;
            pending.push(...rows);
            animation ??= requestAnimationFrame(() => {
              animation = undefined;
              host.sendEvent({ kind: "workspace-event", name: "stream", messages: pending });
              pending = [];
            });
          },
          status(state) { host.sendEvent({ kind: "workspace-event", name: "stream-status", state }); },
          scheme(mode) { host.setScheme(mode); },
          dispose,
        });
      },
    });
    host.setScheme((initial.theme as { mode?: "light" | "dark" } | null)?.mode === "light" ? "light" : "dark");
    frame.src = pluginFrameSrc();
  });
}
