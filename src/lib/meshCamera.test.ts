// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { prepareMeshView, type MeshCameraMemory } from "./meshCamera";

const home = { eye: { x: 1.7, y: 1.7, z: 0.69 } };
const rotated = { eye: { x: 2.2, y: -0.2, z: 1.14 } };
const figure = {data: [{type:"mesh3d"}],layout:{scene:{camera:home}}};

describe("native mesh camera", () => {
  it("commits a touch pose to the resize layout and restores it on remount for only the same card and query", () => {
    const memory: MeshCameraMemory = { current: null };
    const initial = prepareMeshView(figure, "AAPL", memory)!;
    const canvas = document.createElement("canvas");
    const gd = Object.assign(document.createElement("div"), {layout: initial.figure.layout}, {
      _fullLayout: {scene: {_scene: {glplot:{canvas}, getCamera:()=>rotated,
        saveLayout: vi.fn((layout: typeof figure.layout) => {layout.scene.camera=rotated;})}}},
      on:vi.fn(), removeListener:vi.fn(),
    });
    gd.append(canvas);
    const stop=initial.follow(gd);
    canvas.dispatchEvent(new Event("touchend",{bubbles:true}));
    expect(gd.layout.scene).toMatchObject({camera:rotated});
    expect(figure.layout.scene.camera).toEqual(home);
    stop();
    const next=(query:string,slot:MeshCameraMemory) => prepareMeshView(figure,query,slot)!.figure.layout.scene;
    expect(next("AAPL",memory)).toMatchObject({camera:rotated});
    expect(next("AAPL",{ current: null })).toMatchObject({camera:home});
    expect(next("MSFT",memory)).toMatchObject({camera:home});
    expect(next("AAPL",memory)).toMatchObject({camera:home});
  });

  it("preserves the final GL pose when Plotly's responsive listener autosizes after touch inertia", () => {
    const memory: MeshCameraMemory = { current: null };
    const view = prepareMeshView(figure, "AAPL", memory)!;
    const canvas = document.createElement("canvas");
    const settled = { eye: { x: 2.18, y: -0.18, z: 1.12 } };
    let live = rotated;
    const scene = {
      glplot: { canvas },
      getCamera: () => live,
      saveLayout(layout: typeof figure.layout) { layout.scene.camera = live; },
    };
    const graph = Object.assign(document.createElement("div"), {
      layout: view.figure.layout as typeof figure.layout,
      _fullLayout: { scene: { _scene: scene } },
    });
    graph.append(canvas);
    // Plotly installs its responsive listener while drawing, before follow().
    const autosize = () => { live = graph.layout.scene.camera; };
    window.addEventListener("resize", autosize);
    const stop = view.follow(graph);
    try {
      canvas.dispatchEvent(new Event("touchend", { bubbles: true }));
      expect(graph.layout.scene.camera).toEqual(rotated);
      live = settled;
      window.dispatchEvent(new Event("resize"));
      expect(live).toEqual(settled);
      expect(prepareMeshView(figure, "AAPL", memory)!.figure.layout.scene).toMatchObject({ camera: settled });
    } finally {
      stop();
      window.removeEventListener("resize", autosize);
    }
  });

  it("snapshots the settled mouse scene before resize without retaining an untouched scene", () => {
    const input = {
      data: [{ type: "mesh3d" }, { type: "mesh3d", scene: "scene2" }],
      layout: { scene: { camera: home }, scene2: { camera: home } },
    };
    const memory: MeshCameraMemory = { current: null };
    const view = prepareMeshView(input, "BTC", memory)!;
    const layout = view.figure.layout as typeof input.layout;
    const events = new EventEmitter();
    const settled = { eye: { x: 2.18, y: -0.18, z: 1.12 } };
    const untouched = vi.fn();
    const graph = Object.assign(document.createElement("div"), {
      layout,
      _fullLayout: {
        scene: { _scene: { getCamera: () => home, saveLayout: untouched } },
        scene2: { _scene: { getCamera: () => settled, saveLayout: () => { layout.scene2.camera = settled; } } },
      },
      on: events.on.bind(events), removeListener: events.removeListener.bind(events),
    });
    const stop = view.follow(graph);
    try {
      events.emit("plotly_relayout", { autosize: true, "scene.aspectmode": "cube" });
      layout.scene2.camera = rotated;
      events.emit("plotly_relayout", { "scene2.camera": rotated });
      window.dispatchEvent(new Event("resize"));
      expect(layout.scene2.camera).toEqual(settled);
      expect(untouched).not.toHaveBeenCalled();
      expect(input.layout.scene2.camera).toEqual(home);
    } finally {
      stop();
    }
    expect(prepareMeshView(input, "ETH", memory)!.figure.layout.scene2).toMatchObject({ camera: home });
  });

  it("records committed mouse cameras per scene and respects provider revisions", () => {
    const memory: MeshCameraMemory = { current: null };
    const make=(revision:number) => ({data:[{type:"mesh3d",scene:"scene2"}],layout:{scene2:{camera:home,uirevision:revision}}});
    const view=prepareMeshView(make(1),"AAPL",memory)!;
    const events = new EventEmitter();
    const gd=Object.assign(document.createElement("div"),{on:events.on.bind(events),removeListener:events.removeListener.bind(events)});
    const stop=view.follow(gd);
    events.emit("plotly_relayout",{"scene2.camera":rotated});
    stop();
    events.emit("plotly_relayout",{"scene2.camera":home});
    expect(prepareMeshView(make(1),"AAPL",memory)!.figure.layout.scene2).toMatchObject({camera:rotated});
    expect(prepareMeshView(make(2),"AAPL",memory)!.figure.layout.scene2).toMatchObject({camera:home});
  });
});
