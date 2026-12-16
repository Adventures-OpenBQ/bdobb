// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// The built charting-plugins packages (Vega, Maps, KLineChart) through this host's real installer, manifest reader,
// checksum and registry. Runs when CHARTING_PLUGINS_DIR names a charting-plugins checkout whose packages are built:
//   CHARTING_PLUGINS_DIR=/path/to/charting-plugins pnpm vitest run src/lib/plugins/chartingPlugins.conformance.test.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test, vi } from "vitest";

const ROOT = process.env.CHARTING_PLUGINS_DIR;

// In memory: the packages are copied in under /src, installed under /app/plugins.
const fs = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  const addDir = (p: string) => {
    for (let d = p; d; d = d.slice(0, d.lastIndexOf("/"))) dirs.add(d);
  };
  const put = (p: string, bytes: Uint8Array) => {
    files.set(p, bytes.slice());
    addDir(p.slice(0, p.lastIndexOf("/")));
  };
  const under = (p: string) => [...files.keys(), ...dirs].filter((k) => k.startsWith(`${p}/`));
  return { files, dirs, addDir, put, under };
});
vi.mock("@tauri-apps/plugin-fs", () => ({
  exists: async (p: string) => fs.files.has(p) || fs.dirs.has(p),
  stat: async (p: string) => ({ size: fs.files.get(p)?.length ?? 0 }),
  readFile: async (p: string) => {
    const bytes = fs.files.get(p);
    if (!bytes) throw new Error(`ENOENT: ${p}`);
    return bytes.slice();
  },
  writeFile: async (p: string, data: Uint8Array) => fs.put(p, data),
  mkdir: async (p: string) => fs.addDir(p),
  readDir: async (p: string) => {
    if (!fs.dirs.has(p)) throw new Error(`ENOENT: ${p}`);
    const names = new Set(fs.under(p).map((k) => k.slice(p.length + 1).split("/")[0]));
    return [...names].map((name) => ({ name, isSymlink: false, isFile: fs.files.has(`${p}/${name}`), isDirectory: fs.dirs.has(`${p}/${name}`) }));
  },
  remove: async (p: string) => {
    for (const k of fs.under(p)) {
      fs.files.delete(k);
      fs.dirs.delete(k);
    }
    fs.files.delete(p);
    fs.dirs.delete(p);
  },
}));
vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: async () => "/app",
  join: async (...parts: string[]) => parts.join("/"),
  basename: async (p: string) => p.split("/").pop(),
}));
vi.mock("../logger", () => ({ logError: vi.fn(async () => {}) }));

import { validateDefinition } from "./definition";
import type { InstalledPlugin } from "./manifest";
import { installPackageFromFolder, loadBundle } from "./packages";
import { resolvePluginType, usePluginRegistryStore } from "./registry";

/** dist/<id>/<version>/ of one charting-plugins package. */
function packageDir(name: string): string {
  const dist = join(ROOT!, name, "dist");
  const [id] = readdirSync(dist);
  const [version] = readdirSync(join(dist, id));
  return join(dist, id, version);
}

function copyIn(from: string, to: string) {
  for (const name of readdirSync(from)) {
    const path = join(from, name);
    if (statSync(path).isDirectory()) copyIn(path, `${to}/${name}`);
    else fs.put(`${to}/${name}`, new Uint8Array(readFileSync(path)));
  }
}

describe.skipIf(!ROOT)("charting-plugins packages in this host", () => {
  const installed: Record<string, InstalledPlugin> = {};
  beforeAll(async () => {
    for (const name of ["vega", "maps", "kline-charts"]) {
      copyIn(packageDir(name), `/src/${name}`);
      const plugin = await installPackageFromFolder(`/src/${name}`);
      installed[plugin.id] = plugin;
    }
    usePluginRegistryStore.getState().setInstalled(Object.values(installed));
  });

  test("each installs with its FINOS checksum verified, and loads", async () => {
    expect(Object.keys(installed).sort()).toEqual(["bdobb-kline-charts", "bdobb-maps", "bdobb-vega"]);
    for (const plugin of Object.values(installed)) {
      expect(plugin.checksum).toMatch(/^sha256-/);
      const bundle = await loadBundle(plugin);
      expect(bundle.entry.byteLength).toBeGreaterThan(0);
    }
  });

  test("Vega claims the delegated chart-vegalite type", () => {
    expect(resolvePluginType("chart-vegalite")?.plugin.id).toBe("bdobb-vega");
  });

  test("Maps declares its backend permission and a map definition this host validates", () => {
    const resolved = resolvePluginType("map");
    expect(resolved?.plugin.id).toBe("bdobb-maps");
    // Current published Maps uses the core request path; older builds may
    // declare the supported named route. Both still need explicit permission.
    if (resolved?.widget.routes !== undefined) expect(resolved.widget.routes).toEqual(["map-resource"]);
    expect(resolved?.widget.permissions).toContain("core:backend:call");
    const schema = resolved!.widget.handles.find((h) => h.type === "map")?.definition;
    expect(validateDefinition({ lat: "latitude", lon: "longitude", sources: [{ id: "regions", name: "Regions", kind: "geojson", endpoint: "/maps/regions.geojson" }] }, schema)).toEqual([]);
    expect(validateDefinition({ lat: 5 }, schema)).not.toEqual([]);
    expect(resolvePluginType("imf-portwatch-map")?.plugin.id).toBe("bdobb-maps");
  });

  test("KLineChart claims the delegated live_chart type and its own kline-live-chart", () => {
    expect(resolvePluginType("live_chart")?.plugin.id).toBe("bdobb-kline-charts");
    expect(resolvePluginType("kline-live-chart")?.plugin.id).toBe("bdobb-kline-charts");
  });

  test("KLineChart's second widget claims the delegated day_chart type, with the writes it binds", () => {
    const resolved = resolvePluginType("day_chart");
    expect(resolved?.plugin.id).toBe("bdobb-kline-charts");
    expect(resolved?.widget.id).toBe("day_chart_kline");
    expect(resolved?.widget.permissions).toEqual(expect.arrayContaining(["core:params:write", "core:state:write"]));
    const binds = Object.fromEntries(Object.entries(resolved!.widget.model!.traits!).map(([name, t]) => [name, t.bind]));
    expect(binds).toMatchObject({ meta: "meta", data: "data", symbol: "param:symbol", selected: "param:selected_symbol", view: "state" });
  });
});
