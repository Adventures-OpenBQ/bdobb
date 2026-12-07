// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { beforeEach, describe, expect, test, vi } from "vitest";

// An in-memory tree of absolute "/"-paths; memfs (src/test/memfs.ts) has no recursive remove and no symlinks.
const fs = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  const links = new Set<string>();
  const failWrites = new Set<string>();
  const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
  const addDir = (p: string) => {
    for (let d = p; d; d = parent(d)) dirs.add(d);
  };
  const put = (path: string, content: string | Uint8Array) => {
    files.set(path, typeof content === "string" ? new TextEncoder().encode(content) : content.slice());
    addDir(parent(path));
  };
  const under = (p: string) => [...files.keys(), ...dirs].filter((k) => k.startsWith(`${p}/`));
  const reset = () => {
    files.clear();
    dirs.clear();
    links.clear();
    failWrites.clear();
  };
  return { files, dirs, links, failWrites, put, addDir, under, reset };
});
vi.mock("@tauri-apps/plugin-fs", () => ({
  exists: async (p: string) => fs.files.has(p) || fs.dirs.has(p),
  stat: async (p: string) => ({ size: fs.files.get(p)?.length ?? 0 }),
  readFile: async (p: string) => {
    const bytes = fs.files.get(p);
    if (!bytes) throw new Error(`ENOENT: ${p}`);
    return bytes.slice();
  },
  writeFile: async (p: string, data: Uint8Array) => {
    if (fs.failWrites.has(p)) throw new Error(`EIO: ${p}`);
    fs.put(p, data);
  },
  mkdir: async (p: string) => fs.addDir(p),
  readDir: async (p: string) => {
    if (!fs.dirs.has(p)) throw new Error(`ENOENT: ${p}`);
    const names = new Set(fs.under(p).map((k) => k.slice(p.length + 1).split("/")[0]));
    return [...names].map((name) => {
      const full = `${p}/${name}`;
      const isSymlink = fs.links.has(full);
      return { name, isSymlink, isFile: !isSymlink && fs.files.has(full), isDirectory: !isSymlink && fs.dirs.has(full) };
    });
  },
  remove: async (p: string, opts?: { recursive?: boolean }) => {
    if (fs.files.delete(p)) return;
    if (!fs.dirs.has(p)) throw new Error(`ENOENT: ${p}`);
    const inside = fs.under(p);
    if (inside.length > 0 && !opts?.recursive) throw new Error(`ENOTEMPTY: ${p}`);
    for (const k of inside) {
      fs.files.delete(k);
      fs.dirs.delete(k);
    }
    fs.dirs.delete(p);
  },
}));
vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: async () => "/app",
  join: async (...parts: string[]) => parts.join("/"),
  basename: async (p: string) => p.split("/").pop(),
}));
vi.mock("../logger", () => ({ logError: vi.fn(async () => {}) }));

type Packages = typeof import("./packages");
// The bundle cache lives for the module's life; a fresh module per test keeps one test's load out of the next.
let BundleIntegrityError: Packages["BundleIntegrityError"];
let finosChecksum: Packages["finosChecksum"];
let installPackageFromFolder: Packages["installPackageFromFolder"];
let installPackageFromZipBytes: Packages["installPackageFromZipBytes"];
let installBundledPlugin: Packages["installBundledPlugin"];
let installPackageFromZip: Packages["installPackageFromZip"];
let listInstalledPlugins: Packages["listInstalledPlugins"];
let loadAsset: Packages["loadAsset"];
let loadBundle: Packages["loadBundle"];
let refreshInstalledPlugins: Packages["refreshInstalledPlugins"];
let removePlugin: Packages["removePlugin"];
let usePluginRegistryStore: typeof import("./registry")["usePluginRegistryStore"];

const MANIFEST = {
  manifestVersion: 1,
  id: "plotly",
  version: "1.0.0",
  name: "Plotly",
  host: { api: 1, afm: "0.11" },
  entry: { module: "entry.js", styles: ["entry.css"] },
  contributes: { widgets: [{ id: "chart", name: "Chart", handles: [{ type: "plotly" }], permissions: [] }] },
};
const DEST = "/app/plugins/plotly/1.0.0";
const hex = (s: string) => createHash("sha256").update(s).digest("hex");

function seedSource(dir = "/src", manifest: unknown = MANIFEST) {
  fs.put(`${dir}/plugin.json`, JSON.stringify(manifest));
  fs.put(`${dir}/entry.js`, "export default {}");
  fs.put(`${dir}/entry.css`, "a{color:red}");
  fs.put(`${dir}/assets/icon.svg`, "<svg/>");
}
// FINOS's rule (discovery.py package_checksum), written out independently of the host: every file but plugin.json.
const finos = (files: Record<string, string>) => {
  const listing = Object.keys(files).filter((p) => p !== "plugin.json").sort().map((p) => `${p}\0${hex(files[p])}\n`).join("");
  return `sha256-${createHash("sha256").update(listing).digest("base64url")}`;
};
const SEEDED = { "entry.js": "export default {}", "entry.css": "a{color:red}", "assets/icon.svg": "<svg/>" };
const destFiles = () => [...fs.files.keys()].filter((k) => k.startsWith("/app/")).sort();

beforeEach(async () => {
  fs.reset();
  vi.resetModules();
  ({ BundleIntegrityError, finosChecksum, installPackageFromFolder, installPackageFromZip, installPackageFromZipBytes, installBundledPlugin, listInstalledPlugins, loadAsset, loadBundle, refreshInstalledPlugins, removePlugin } =
    await import("./packages"));
  ({ usePluginRegistryStore } = await import("./registry"));
});

describe("installPackageFromFolder", () => {
  test("install copies the tree and records per-file sha256", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    expect(plugin).toMatchObject({ id: "plotly", version: "1.0.0", entry: { module: "entry.js", styles: ["entry.css"] } });
    expect(Object.keys(plugin.files).sort()).toEqual(["assets/icon.svg", "entry.css", "entry.js", "plugin.json"]);
    expect(plugin.files["entry.js"]).toEqual({ size: 17, sha256: hex("export default {}") });
    const listing = Object.keys(plugin.files).sort().map((p) => `${p}\0${plugin.files[p].sha256}\n`).join("");
    expect(plugin.digest).toBe(`sha256-${createHash("sha256").update(listing).digest("base64")}`);
    expect(destFiles()).toEqual([
      `${DEST}/assets/icon.svg`,
      `${DEST}/bdobb-package.json`,
      `${DEST}/entry.css`,
      `${DEST}/entry.js`,
      `${DEST}/plugin.json`,
    ]);
    expect(fs.files.get(`${DEST}/entry.js`)).toEqual(fs.files.get("/src/entry.js"));
    expect(await listInstalledPlugins()).toEqual([plugin]);
  });

  test("install refuses a manifest the reader rejects", async () => {
    seedSource("/src", { ...MANIFEST, manifestVersion: 2 });
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/manifestVersion must be 1/);
    expect(destFiles()).toEqual([]);
  });

  test("install refuses a package that contains a symbolic link", async () => {
    seedSource();
    fs.put("/src/assets/link", "");
    fs.links.add("/src/assets/link");
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/assets\/link is a symbolic link/);
    expect(destFiles()).toEqual([]);
  });

  test("install refuses an entry path that leaves the package", async () => {
    seedSource("/src", { ...MANIFEST, entry: { module: "../outside.js", styles: [] } });
    fs.put("/outside.js", "x");
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/\.\.\/outside\.js is not in the package/);
    expect(destFiles()).toEqual([]);
  });

  test("install refuses an entry style that is not in the folder", async () => {
    seedSource("/src", { ...MANIFEST, entry: { module: "entry.js", styles: ["missing.css"] } });
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/missing\.css is not in the package/);
  });

  test("install refuses a version that is already installed", async () => {
    seedSource();
    await installPackageFromFolder("/src");
    const before = fs.files.get(`${DEST}/entry.js`);
    fs.put("/src/entry.js", "changed");
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/plotly 1\.0\.0 is already installed/);
    expect(fs.files.get(`${DEST}/entry.js`)).toEqual(before);
  });

  test("a copy that fails midway leaves no partial package behind", async () => {
    seedSource();
    fs.failWrites.add(`${DEST}/entry.js`);
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/EIO/);
    expect(destFiles()).toEqual([]);
    expect(fs.dirs.has(DEST)).toBe(false);
    expect(await listInstalledPlugins()).toEqual([]);
  });
});

describe("FINOS checksum", () => {
  // The value `python -m scripts.plugin_check --digest` printed (FINOS 688a52d) for these four synthetic files.
  test("finosChecksum equals the FINOS checker's value and leaves plugin.json out", async () => {
    const sha = (s: string) => ({ size: s.length, sha256: hex(s) });
    const files = { "plugin.json": sha("{}"), "entry.js": sha("export default {}"), "entry.css": sha("a{color:red}"), "sub/icon.svg": sha("<svg/>") };
    const expected = "sha256-laMpp21x9VLoZycSAU3KQF6VT77V8_fMk_65odPKHd8";
    expect(await finosChecksum(files)).toBe(expected);
    expect(await finosChecksum({ ...files, "plugin.json": sha("{changed}") })).toBe(expected);
  });

  test("a package whose files match its checksum installs, loads and lists", async () => {
    seedSource("/src", { ...MANIFEST, checksum: finos(SEEDED) });
    const plugin = await installPackageFromFolder("/src");
    expect(plugin.checksum).toBe(finos(SEEDED));
    await loadBundle(plugin);
    expect(await listInstalledPlugins()).toEqual([plugin]);
  });

  test("install refuses a package whose bytes differ from its checksum", async () => {
    seedSource("/src", { ...MANIFEST, checksum: finos({ ...SEEDED, "entry.js": "export default {evil:1}" }) });
    await expect(installPackageFromFolder("/src")).rejects.toThrow(/do not match its checksum/);
    expect(destFiles()).toEqual([]);
  });

  test("loadBundle refuses an installed package whose files no longer match its checksum", async () => {
    seedSource("/src", { ...MANIFEST, checksum: finos(SEEDED) });
    const plugin = await installPackageFromFolder("/src");
    await expect(loadBundle({ ...plugin, checksum: finos({ ...SEEDED, "entry.css": "b{}" }) })).rejects.toThrow(/do not match its checksum/);
  });

  test("a package with no checksum still loads", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    expect(plugin.checksum).toBeUndefined();
    await loadBundle(plugin);
  });
});

describe("loadBundle and loadAsset", () => {
  test("loadBundle returns the entry bytes and decoded styles", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    const bundle = await loadBundle(plugin);
    expect(new TextDecoder().decode(bundle.entry)).toBe("export default {}");
    expect(bundle.styles).toEqual(["a{color:red}"]);
  });

  test("loadBundle returns the same object for the same installed version", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    expect(await loadBundle(plugin)).toBe(await loadBundle({ ...plugin }));
  });

  test("loadBundle throws BundleIntegrityError when a file was tampered", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    const bytes = fs.files.get(`${DEST}/entry.js`)!;
    bytes[0] ^= 1;
    const err = await loadBundle(plugin).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BundleIntegrityError);
    expect(err).toMatchObject({ path: "entry.js", expected: hex("export default {}") });
  });

  test("loadBundle refuses a file whose size changed", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    fs.put(`${DEST}/entry.css`, "a{color:red}b{}");
    await expect(loadBundle(plugin)).rejects.toMatchObject({ name: "BundleIntegrityError", path: "entry.css" });
  });

  test("loadBundle refuses a tampered plugin.json", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    fs.put(`${DEST}/plugin.json`, JSON.stringify({ ...MANIFEST, name: "Evil" }));
    await expect(loadBundle(plugin)).rejects.toMatchObject({ name: "BundleIntegrityError", path: "plugin.json" });
  });

  test("loadAsset reads a verified file under assets/ and refuses anything else", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    expect(new TextDecoder().decode(await loadAsset(plugin, "assets/icon.svg"))).toBe("<svg/>");
    await expect(loadAsset(plugin, "entry.js")).rejects.toBeInstanceOf(BundleIntegrityError);
    await expect(loadAsset(plugin, "assets/../plugin.json")).rejects.toBeInstanceOf(BundleIntegrityError);
    await expect(loadAsset(plugin, "assets/none.svg")).rejects.toBeInstanceOf(BundleIntegrityError);
    fs.put(`${DEST}/assets/icon.svg`, "<svg>");
    await expect(loadAsset(plugin, "assets/icon.svg")).rejects.toMatchObject({ path: "assets/icon.svg" });
  });
});

describe("list, remove and refresh", () => {
  test("remove deletes the version directory", async () => {
    seedSource();
    await installPackageFromFolder("/src");
    await removePlugin("plotly", "1.0.0");
    expect(destFiles()).toEqual([]);
    expect(fs.dirs.has(DEST)).toBe(false);
    expect(fs.dirs.has("/app/plugins/plotly")).toBe(false);
    expect(await listInstalledPlugins()).toEqual([]);
  });

  test("remove keeps the id folder while another version remains", async () => {
    seedSource();
    await installPackageFromFolder("/src");
    seedSource("/src2", { ...MANIFEST, version: "2.0.0" });
    await installPackageFromFolder("/src2");
    await removePlugin("plotly", "1.0.0");
    expect((await listInstalledPlugins()).map((p) => p.version)).toEqual(["2.0.0"]);
  });

  test("remove refuses a path-like id or version", async () => {
    await expect(removePlugin("..", "1.0.0")).rejects.toThrow();
    await expect(removePlugin("plotly", "../x")).rejects.toThrow();
  });

  test("a reinstall after remove loads the new bytes, not the cached bundle", async () => {
    seedSource();
    const first = await loadBundle(await installPackageFromFolder("/src"));
    await removePlugin("plotly", "1.0.0");
    fs.put("/src/entry.js", "export default {v:2}");
    const second = await loadBundle(await installPackageFromFolder("/src"));
    expect(second).not.toBe(first);
    expect(new TextDecoder().decode(second.entry)).toBe("export default {v:2}");
  });

  test("list skips a corrupt or tampered package and keeps the others", async () => {
    seedSource();
    const good = await installPackageFromFolder("/src");
    fs.put("/app/plugins/broken/1.0.0/plugin.json", "{not json");
    fs.put("/app/plugins/broken/1.0.0/bdobb-package.json", "{not json");
    seedSource("/src2", { ...MANIFEST, id: "other" });
    await installPackageFromFolder("/src2");
    fs.put("/app/plugins/other/1.0.0/plugin.json", JSON.stringify({ ...MANIFEST, id: "other", name: "Changed" }));
    expect(await listInstalledPlugins()).toEqual([good]);
  });

  test("list answers nothing when no plugin was ever installed", async () => {
    expect(await listInstalledPlugins()).toEqual([]);
  });

  test("refreshInstalledPlugins puts the installed plugins in the registry", async () => {
    seedSource();
    const plugin = await installPackageFromFolder("/src");
    await refreshInstalledPlugins();
    expect(usePluginRegistryStore.getState().plugins).toEqual([plugin]);
    expect(usePluginRegistryStore.getState().vizHandlers).toEqual({ plotly: { pluginId: "plotly", widgetId: "chart" } });
  });
});

describe("browser install", () => {
  // Uint8Array.from: fflate's output must be a jsdom-realm Uint8Array, as archive.test.ts does.
  const bytesOf = (text: string) => Uint8Array.from(strToU8(text));
  const zipOf = (manifest: unknown, files: Record<string, string> = SEEDED) =>
    zipSync({ "plugin.json": bytesOf(JSON.stringify(manifest)), ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, bytesOf(v)])) });

  test("installPackageFromZipBytes installs a valid ZIP", async () => {
    const plugin = await installPackageFromZipBytes(zipOf({ ...MANIFEST, checksum: finos(SEEDED) }), "a.zip");
    expect(plugin).toMatchObject({ id: "plotly", version: "1.0.0" });
    expect(await listInstalledPlugins()).toEqual([plugin]);
  });

  test("installPackageFromZipBytes rejects a ZIP whose files do not match its checksum", async () => {
    const bad = zipOf({ ...MANIFEST, checksum: finos({ ...SEEDED, "entry.js": "export default {evil:1}" }) });
    await expect(installPackageFromZipBytes(bad, "a.zip")).rejects.toThrow(/do not match its checksum/);
    expect(destFiles()).toEqual([]);
  });

  const reply = (body: unknown, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, arrayBuffer: async () => (body as Uint8Array).slice().buffer }));

  test("installBundledPlugin fetches, installs and refreshes the registry", async () => {
    const fetchFn = reply(zipOf({ ...MANIFEST, checksum: finos(SEEDED) }));
    await installBundledPlugin("/arts/plugin/arts-charts.zip", fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledWith("/arts/plugin/arts-charts.zip");
    expect(usePluginRegistryStore.getState().plugins.map((p) => p.id)).toEqual(["plotly"]);
  });

  test("installBundledPlugin called twice for one URL fetches and installs once", async () => {
    const fetchFn = reply(zipOf({ ...MANIFEST, checksum: finos(SEEDED) }));
    await Promise.all([installBundledPlugin("/z", fetchFn as unknown as typeof fetch), installBundledPlugin("/z", fetchFn as unknown as typeof fetch)]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(usePluginRegistryStore.getState().plugins.map((p) => p.id)).toEqual(["plotly"]);
  });

  test("a checksum-mismatched ZIP is rejected, startup still completes, no plugin appears", async () => {
    const fetchFn = reply(zipOf({ ...MANIFEST, checksum: finos({ ...SEEDED, "entry.js": "x" }) }));
    await expect(installBundledPlugin("/z", fetchFn as unknown as typeof fetch)).resolves.toBeUndefined();
    expect(usePluginRegistryStore.getState().plugins).toEqual([]);
    expect(destFiles()).toEqual([]);
  });

  test("a failed or rejected fetch does not throw", async () => {
    await expect(installBundledPlugin("/z", reply(new Uint8Array(), false) as unknown as typeof fetch)).resolves.toBeUndefined();
    await expect(installBundledPlugin("/y", vi.fn(async () => { throw new Error("net"); }) as unknown as typeof fetch)).resolves.toBeUndefined();
    expect(usePluginRegistryStore.getState().plugins).toEqual([]);
  });
});

describe("installPackageFromZip", () => {
  test("a Files archive installs and loads the exact verified entry and styles", async () => {
    seedSource();
    const archive = Object.fromEntries([...fs.files].filter(([p]) => p.startsWith("/src/")).map(([p, bytes]) => [p.slice(5), bytes]));
    fs.put("/picked/maps.zip", zipSync(archive));
    const plugin = await installPackageFromZip("/picked/maps.zip");
    expect(plugin.id).toBe("plotly");
    expect(await listInstalledPlugins()).toEqual([plugin]);
    const bundle = await loadBundle(plugin);
    expect(new TextDecoder().decode(bundle.entry)).toBe("export default {}");
    expect(bundle.styles).toEqual(["a{color:red}"]);
    expect(fs.files.has(`${DEST}/bdobb-package.json`)).toBe(true);
  });
  test("a ZIP with no root manifest cannot leave installed files", async () => {
    fs.put("/picked/bad.zip", zipSync({ "entry.js": new TextEncoder().encode("export default {}") }));
    await expect(installPackageFromZip("/picked/bad.zip")).rejects.toThrow(/plugin.json at its root/);
    expect(destFiles()).toEqual([]);
  });
});
