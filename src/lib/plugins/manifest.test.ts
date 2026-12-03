// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import { readManifest } from "./manifest";
import { plotlyManifest } from "./plotlyManifest.fixture";

const m = plotlyManifest as Record<string, unknown> & { contributes: { widgets: Record<string, unknown>[] } };
const withHandle = (type: string) => ({ ...m, contributes: { ...m.contributes, widgets: [{ ...m.contributes.widgets[0], handles: [{ type }] }] } });
const withArtifacts = (arr: unknown) => ({ ...m, contributes: { ...m.contributes, artifacts: arr } });
const mNoVersion = Object.fromEntries(Object.entries(m).filter(([k]) => k !== "version"));

describe("readManifest", () => {
  test("accepts the plotly-charts manifest", () => {
    const r = readManifest(plotlyManifest, "0.1.0");
    expect(r).toMatchObject({ ok: true, plugin: { id: "plotly-charts", version: "0.1.0", entry: { module: "entry.js", styles: ["entry.css"] } } });
    if (r.ok) {
      expect(r.plugin.widgets[0]).toMatchObject({ id: "chart", handles: [{ type: "plotly" }], grid: { w: 20, h: 12, minW: 8, minH: 6 }, params: [] });
      expect(r.plugin.csp).toEqual({});
    }
  });
  test("rejects manifestVersion 2", () => { expect(readManifest({ ...m, manifestVersion: 2 }, "0.1.0").ok).toBe(false); });
  test("rejects host.api 2", () => { expect(readManifest({ ...m, host: { api: 2, afm: "0.11" } }, "0.1.0").ok).toBe(false); });
  test("rejects host.afm 0.10", () => { expect(readManifest({ ...m, host: { api: 1, afm: "0.10" } }, "0.1.0").ok).toBe(false); });
  test("rejects a bad id", () => {
    const r = readManifest({ ...m, id: "Bad_Id" }, "0.1.0");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join("\n")).toContain("id");
  });
  test("rejects a missing version with no fallback", () => {
    expect(readManifest(mNoVersion).ok).toBe(false);
    expect(readManifest(mNoVersion, "1.2.3").ok).toBe(true);
    expect(readManifest({ ...m, version: "1.0" }).ok).toBe(false);
  });
  test("rejects a handle type that collides with a built-in (chart)", () => {
    expect(readManifest(withHandle("chart"), "0.1.0").ok).toBe(false);
    expect(readManifest(withHandle("Bad Type"), "0.1.0").ok).toBe(false);
  });
  test("rejects an unknown top-level key", () => { expect(readManifest({ ...m, surprise: 1 }, "0.1.0").ok).toBe(false); });
  test("rejects a manifest carrying signatures", () => { expect(readManifest({ ...m, signatures: [] }, "0.1.0").ok).toBe(false); });
  test("treats non-object input as errors, never throws", () => {
    for (const bad of [null, [], "x", 3, { ...m, contributes: 5 }, { ...m, host: [] }, { ...m, contributes: { widgets: [null] } }])
      expect(readManifest(bad, "0.1.0").ok).toBe(false);
  });
  test("accepts contributes.artifacts mapping a type to a declared widget", () => {
    const r = readManifest(withArtifacts([{ type: "arts_chart_snapshot", widget: m.contributes.widgets[0].id }]), "0.1.0");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plugin.artifacts).toEqual([{ type: "arts_chart_snapshot", widget: m.contributes.widgets[0].id }]);
  });
  test("accepts the Art's Charts 1.1.0 manifest shape (two widgets, the second a bare data-only snapshot)", () => {
    const artsCharts = {
      manifestVersion: 1,
      id: "arts-charts",
      version: "1.1.0",
      name: "Art's Charts",
      host: { api: 1, afm: "0.11" },
      entry: { module: "entry.js", styles: ["entry.css"] },
      contributes: {
        widgets: [
          {
            id: "arts_charts",
            name: "Art's Charts",
            category: "Art's Charts",
            description: "Price, volume, technical studies and chart drawings.",
            handles: [{ type: "arts-charts" }],
            permissions: ["core:backend:call", "core:download:save", "core:ui:open-link"],
            params: [{ paramName: "symbol", label: "Symbol", type: "text", value: "AAPL", groupType: "symbol" }],
            grid: { w: 40, h: 18 },
            model: {
              traits: {
                params: { bind: "params", access: "readwrite" },
                state: { bind: "state", access: "readwrite" },
                theme: { bind: "theme", access: "read" },
                capabilities: { bind: "capabilities", access: "read" },
                boundParams: { bind: "boundParams", access: "read" },
              },
            },
          },
          {
            id: "arts_chart_snapshot",
            name: "Art's Charts snapshot",
            description: "A chart snapshot Rita took in a chat.",
            permissions: ["core:backend:call"],
            model: { traits: { data: { bind: "data", access: "read" } } },
          },
        ],
        artifacts: [{ type: "arts_chart_snapshot", widget: "arts_chart_snapshot" }],
      },
    };
    const r = readManifest(artsCharts);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plugin.artifacts).toEqual([{ type: "arts_chart_snapshot", widget: "arts_chart_snapshot" }]);
  });
  test("a manifest with no artifacts key yields an empty artifacts list", () => {
    const r = readManifest(plotlyManifest, "0.1.0");
    if (r.ok) expect(r.plugin.artifacts).toEqual([]);
  });
  test("refuses a built-in artifact type, a duplicate type, and an unknown widget id", () => {
    const wid = m.contributes.widgets[0].id;
    expect(readManifest(withArtifacts([{ type: "chart", widget: wid }]), "0.1.0").ok).toBe(false);
    expect(readManifest(withArtifacts([{ type: "tool-error", widget: wid }]), "0.1.0").ok).toBe(false);
    expect(readManifest(withArtifacts([{ type: "a", widget: wid }, { type: "a", widget: wid }]), "0.1.0").ok).toBe(false);
    expect(readManifest(withArtifacts([{ type: "a", widget: "no-such-widget" }]), "0.1.0").ok).toBe(false);
  });
  test("refuses an artifact type that breaks the pattern", () => {
    const wid = m.contributes.widgets[0].id;
    expect(readManifest(withArtifacts([{ type: "Bad Type", widget: wid }]), "0.1.0").ok).toBe(false);
  });
});
