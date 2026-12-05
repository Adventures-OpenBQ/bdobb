// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { buildSync } from "esbuild";
import config from "../../vite.config";

vi.mock("esbuild", async (load) => ({ ...await load(), buildSync: vi.fn() }));

describe.each(["day-charts", "live-charts"])("%s bundle assets", (name) => {
  it.each(["C:\\output\\", "/output/"])("loads script and styles from %s", async (directory) => {
    buildSync.mockReturnValue({
      metafile: { inputs: {} },
      outputFiles: [
        { path: directory + "other-entry.js", text: "decoy" },
        { path: directory + "entry.css", text: "/* chart styles */" },
        { path: directory + "entry.js", text: "export const chart = true" },
      ],
    });
    const { plugins } = await config({ mode: "production", command: "build" });
    const chart = plugins.find((plugin) => plugin.name === "bdobb:" + name);
    chart.configResolved({ command: "build" });
    const assets = [];
    chart.load.call({
      addWatchFile() {},
      emitFile(asset) { assets.push(asset); return String(assets.length); },
    }, chart.resolveId("virtual:bdobb-" + name));
    expect(assets.map((asset) => asset.source)).toContain("export const chart = true");
    expect(assets.some((asset) => asset.source.startsWith("/* chart styles */"))).toBe(true);
  });
});
