// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { webcrypto } from "node:crypto";
import { readManifest } from "../../../src/lib/plugins/manifest";

const state = vi.hoisted(() => ({ dir: "" }));
vi.mock("@tauri-apps/api/path", async () => {
  const path = await import("node:path");
  return { appDataDir: async () => state.dir, join: async (...parts: string[]) => path.join(...parts), basename: async (p: string) => path.basename(p) };
});
vi.mock("@tauri-apps/plugin-fs", async () => {
  const fs = await import("node:fs/promises");
  return {
    exists: async (p: string) => fs.access(p).then(() => true, () => false), mkdir: fs.mkdir, writeFile: fs.writeFile,
    readFile: async (p: string) => new Uint8Array(await fs.readFile(p)), remove: async (p: string) => fs.rm(p, { recursive: true, force: true }),
    readDir: async (p: string) => (await fs.readdir(p, { withFileTypes: true })).map((d) => ({ name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory(), isSymlink: d.isSymbolicLink() })),
  };
});
vi.mock("../../../src/lib/logger", () => ({ logError: vi.fn() }));

const dist = resolve("plugins/kline-charts/dist");

test("built package passes the real host manifest validator, asks for nothing and carries KLineChart's notices", async () => {
  const manifest = JSON.parse(await readFile(join(dist, "plugin.json"), "utf8"));
  const read = readManifest(manifest);
  expect(read.ok).toBe(true);
  expect(manifest.csp).toBeUndefined();
  if (!read.ok) return;
  expect(read.plugin.widgets[0].handles).toEqual([{ type: "kline-live-chart" }]);
  expect(read.plugin.widgets[0].permissions).toEqual([]);
  expect((await readFile(join(dist, "entry.js"), "utf8")).length).toBeGreaterThan(100000);
  const notices = await readFile(join(dist, "THIRD_PARTY_NOTICES.txt"), "utf8");
  for (const text of ["klinecharts@10.1.1", "Apache License", "TradingView Lightweight Charts", "Copyright (c) 2019 lihu"]) expect(notices).toContain(text);
});

test("built package installs, verifies its entry and refuses a tampered one", async () => {
  state.dir = await mkdtemp(join(tmpdir(), "bdobb-kline-package-test-"));
  vi.stubGlobal("crypto", webcrypto);
  try {
    const { installPackageFromFolder, loadBundle, removePlugin, BundleIntegrityError } = await import("../../../src/lib/plugins/packages");
    const installed = await installPackageFromFolder(dist);
    expect(installed.id).toBe("bdobb-kline-charts");
    // loadBundle keeps a verified bundle per version, so tamper before the first load.
    await writeFile(join(state.dir, `plugins/bdobb-kline-charts/${installed.version}/entry.js`), "altered entry");
    await expect(loadBundle(installed)).rejects.toBeInstanceOf(BundleIntegrityError);
    await removePlugin(installed.id, installed.version);
    const reinstalled = await installPackageFromFolder(dist);
    expect((await loadBundle(reinstalled)).entry.byteLength).toBeGreaterThan(100000);
  } finally {
    await rm(state.dir, { recursive: true, force: true });
    vi.unstubAllGlobals();
  }
});
