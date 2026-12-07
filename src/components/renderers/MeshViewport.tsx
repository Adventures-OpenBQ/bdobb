// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import type { PlotlyFigure } from "../../lib/chartShapes";
import { isRecord } from "../../lib/isRecord";

export function MeshViewport({ figure, children }: { figure: PlotlyFigure; children: ReactNode }) {
  const scenes = new Set(figure.data.filter(isRecord).filter(trace => trace.type === "mesh3d")
    .map(trace => typeof trace.scene === "string" ? trace.scene : "scene"));
  const [sceneId] = scenes;
  const scene = scenes.size === 1 ? figure.layout[sceneId] : undefined;
  const axis = isRecord(scene) ? scene.zaxis : undefined;
  const title = isRecord(axis) && axis.visible !== false ? axis.title : undefined;
  const text = isRecord(title) ? title.text : title;

  return <div className="chart-mesh-viewport">
    {children}
    {typeof text === "string" && text.trim() &&
      <span className="chart-mesh-axis-title">Vertical axis: {text}</span>}
  </div>;
}
