// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { PlotlyFigure } from "./chartShapes";

type SavedScene = { revision: string; camera?: object };
export type MeshCameraMemory = { current: Map<string, SavedScene> | null };

type LiveScene = {
  glplot?: { canvas?: HTMLCanvasElement };
  getCamera(): object;
  saveLayout(layout: Record<string, unknown>): void;
};

type MeshPlot = HTMLElement & {
  layout?: Record<string, unknown>;
  _fullLayout?: Record<string, { _scene?: LiveScene }>;
  on?(name: "plotly_relayout", listener: (changes: Record<string, unknown>) => void): void;
  removeListener?(name: "plotly_relayout", listener: (changes: Record<string, unknown>) => void): void;
};

/** Give each mesh scene a private input layout and retain only this card's current view. */
export function prepareMeshView(figure: PlotlyFigure, scope: string, memory: MeshCameraMemory) {
  let scenes: Map<string, SavedScene> | undefined;
  for (const trace of figure.data) {
    if (!trace || typeof trace !== "object" || !("type" in trace) || trace.type !== "mesh3d") continue;
    const id = "scene" in trace && typeof trace.scene === "string" ? trace.scene : "scene";
    if (!/^scene(?:[2-9]|[1-9]\d+)?$/.test(id) || scenes?.has(id)) continue;
    const scene = figure.layout[id] as { uirevision?: unknown } | undefined;
    const revision = JSON.stringify([scope, scene?.uirevision ?? figure.layout.uirevision ?? null]);
    const previous = memory.current?.get(id);
    const entry = previous?.revision === revision ? previous : { revision };
    (scenes ??= new Map()).set(id, entry);
  }
  memory.current = scenes ?? null;
  if (!scenes) return;
  const retained = scenes;
  const layout = { ...figure.layout };
  for (const [id, entry] of retained) {
    layout[id] = {
      ...structuredClone(figure.layout[id] as Record<string, unknown> | undefined),
      uirevision: entry.revision,
      ...(entry.camera && { camera: structuredClone(entry.camera) }),
    };
  }
  function follow(node: HTMLElement) {
    const graph = node as MeshPlot;
    function rememberRelayout(changes: Record<string, unknown>) {
      for (const [id, entry] of retained) {
        const camera = changes[id + ".camera"];
        if (camera && typeof camera === "object") entry.camera = structuredClone(camera);
      }
    }
    function finishTouch(event: Event) {
      for (const [id, entry] of retained) {
        const scene = graph._fullLayout?.[id]?._scene;
        if (!scene?.glplot?.canvas || scene.glplot.canvas !== event.target || !graph.layout) continue;
        // Plotly 3.7 saves this live GL camera on mouseup and wheel. Touch
        // rotation also moves it, but autosize reads the last *saved* layout.
        scene.saveLayout(graph.layout);
        entry.camera = scene.getCamera();
      }
    }
    graph.on?.("plotly_relayout", rememberRelayout);
    node.addEventListener("touchend", finishTouch, { passive: true });
    node.addEventListener("touchcancel", finishTouch, { passive: true });
    return () => {
      graph.removeListener?.("plotly_relayout", rememberRelayout);
      node.removeEventListener("touchend", finishTouch);
      node.removeEventListener("touchcancel", finishTouch);
    };
  }
  return { figure: { ...figure, layout }, follow };
}
