// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import { readManifest } from "./manifest";
import { plotlyManifest } from "./plotlyManifest.fixture";

const m = plotlyManifest as Record<string, unknown> & { contributes: { widgets: Record<string, unknown>[] } };
const withHandle = (type: string) => ({ ...m, contributes: { ...m.contributes, widgets: [{ ...m.contributes.widgets[0], handles: [{ type }] }] } });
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
  test("reads publisher and checksum, and rejects malformed ones", () => {
    const checksum = `sha256-${"A".repeat(43)}`;
    const r = readManifest({ ...m, publisher: { name: "Acme" }, checksum }, "0.1.0");
    expect(r).toMatchObject({ ok: true, plugin: { publisher: { name: "Acme" }, checksum } });
    expect(readManifest(m, "0.1.0")).toMatchObject({ ok: true, plugin: { id: "plotly-charts" } });
    for (const bad of [{ checksum: "sha256-short" }, { checksum: `sha256-${"A".repeat(42)}=` }, { publisher: {} }, { publisher: { name: "" } }, { publisher: { name: "A", url: "http://x.com" } }])
      expect(readManifest({ ...m, ...bad }, "0.1.0").ok).toBe(false);
  });
  test("rejects an unknown top-level key", () => { expect(readManifest({ ...m, surprise: 1 }, "0.1.0").ok).toBe(false); });
  test("rejects a manifest carrying signatures", () => { expect(readManifest({ ...m, signatures: [] }, "0.1.0").ok).toBe(false); });
  test("treats non-object input as errors, never throws", () => {
    for (const bad of [null, [], "x", 3, { ...m, contributes: 5 }, { ...m, host: [] }, { ...m, contributes: { widgets: [null] } }])
      expect(readManifest(bad, "0.1.0").ok).toBe(false);
  });
  test("does not read contributes.artifacts: the key is ignored and the plugin has no artifacts", () => {
    const withKey = { ...m, contributes: { ...m.contributes, artifacts: [{ type: "arts_chart_snapshot", widget: m.contributes.widgets[0].id }] } };
    for (const input of [plotlyManifest, withKey]) {
      const r = readManifest(input, "0.1.0");
      expect(r.ok).toBe(true);
      if (r.ok) expect("artifacts" in r.plugin).toBe(false);
    }
  });
});
