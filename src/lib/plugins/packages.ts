// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Installed plugin packages under <appData>/plugins/<id>/<version>/: install from a folder, list, remove,
// and reads that are checked against the SHA-256 recorded at install (ported from upstream host/bundle.ts).
import { appDataDir, basename, join } from "@tauri-apps/api/path";
import { exists, mkdir, readDir, readFile, remove, stat, writeFile } from "@tauri-apps/plugin-fs";
import { isSafePath, MAX_PACKAGE_BYTES, unpackPlugin } from "./archive";
export { isSafePath } from "./archive";
import { logError } from "../logger";
import { readManifest, type InstalledPlugin } from "./manifest";
import { usePluginRegistryStore } from "./registry";

type Files = InstalledPlugin["files"];
export type VerifiedBundle = { entry: ArrayBuffer; styles: string[] };

const MANIFEST = "plugin.json";
// Written by the host beside the copied files: the per-file hashes and digest recorded at install.
// No leading dot: the app's file-system scope ($APPDATA/**) does not match dot-files, so the write is refused.
const RECORD = "bdobb-package.json";
const SHA_HEX = /^[0-9a-f]{64}$/;

export class BundleIntegrityError extends Error {
  constructor(
    readonly path: string,
    readonly expected: string,
    readonly actual: string,
  ) {
    super(`${path} does not match the installed version`);
    this.name = "BundleIntegrityError";
  }
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** `sha256-<base64>` over the sorted `path\0sha256\n` listing, so it is stable for the same files. */
async function digestOf(files: Files): Promise<string> {
  const listing = Object.keys(files).sort().map((p) => `${p}\0${files[p].sha256}\n`).join("");
  const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(listing)));
  return `sha256-${btoa(String.fromCharCode(...raw))}`;
}

/** FINOS's package checksum (discovery.py package_checksum): like `digestOf` but base64url without padding, and plugin.json left out. */
export async function finosChecksum(files: Files): Promise<string> {
  const listing = Object.keys(files).filter((p) => p !== MANIFEST).sort().map((p) => `${p}\0${files[p].sha256}\n`).join("");
  const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(listing)));
  return `sha256-${btoa(String.fromCharCode(...raw)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
}

async function assertChecksum(plugin: { checksum?: string }, files: Files) {
  if (plugin.checksum !== undefined && plugin.checksum !== (await finosChecksum(files))) throw new Error("the files do not match its checksum");
}

const isName = (s: string) => isSafePath(s) && !s.includes("/");

const pluginsDir = async () => join(await appDataDir(), "plugins");
const packageDir = async (plugin: { id: string; version: string }) => join(await pluginsDir(), plugin.id, plugin.version);
const fileIn = (dir: string, path: string) => join(dir, ...path.split("/"));
const parseJson = (bytes: Uint8Array, what: string): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${what} is not valid JSON`);
  }
};

// shortcut: the whole package is held in memory while installing; fine for widget bundles, stream if packages reach hundreds of MB.
async function readTree(dir: string, prefix = "", out = new Map<string, Uint8Array<ArrayBuffer>>()) {
  for (const entry of await readDir(dir)) {
    const rel = prefix + entry.name;
    if (entry.isSymlink) throw new Error(`${rel} is a symbolic link; a plugin package may not contain links`);
    if (!isSafePath(rel)) throw new Error(`${rel} is not a plain relative path`);
    if (entry.isDirectory) await readTree(await join(dir, entry.name), `${rel}/`, out);
    else if (entry.isFile) out.set(rel, await readFile(await join(dir, entry.name)));
    else throw new Error(`${rel} is not a file or a folder`);
  }
  return out;
}

export async function installPackageFromFolder(dir: string): Promise<InstalledPlugin> {
  return installTree(await readTree(dir), await basename(dir));
}

export async function installPackageFromZip(path: string): Promise<InstalledPlugin> {
  if ((await stat(path)).size > MAX_PACKAGE_BYTES) throw new Error("Plugin ZIP exceeds 32 MiB");
  return installPackageFromZipBytes(await readFile(path), await basename(path));
}

export async function installPackageFromZipBytes(bytes: Uint8Array, source: string): Promise<InstalledPlugin> {
  if (bytes.byteLength > MAX_PACKAGE_BYTES) throw new Error("Plugin ZIP exceeds 32 MiB");
  return installTree(unpackPlugin(bytes), source);
}

const bundled = new Map<string, Promise<void>>();

/**
 * Browser startup: fetch the server's plugin ZIP (session cookie only), install it, fill the registry. A failure
 * costs the plugin, never startup. Once per URL per page load: a replayed effect (StrictMode) shares the first run.
 */
export function installBundledPlugin(url: string, fetchFn: typeof fetch = fetch): Promise<void> {
  let run = bundled.get(url);
  if (!run) {
    run = (async () => {
      try {
        const res = await fetchFn(url);
        if (!res.ok) throw new Error(`${url} answered ${res.status}`);
        await installPackageFromZipBytes(new Uint8Array(await res.arrayBuffer()), "arts-charts.zip");
        await refreshInstalledPlugins();
      } catch (err) {
        void logError(`failed to install the bundled plugin: ${err}`);
      }
    })();
    bundled.set(url, run);
  }
  return run;
}

async function installTree(tree: Map<string, Uint8Array<ArrayBuffer>>, source: string): Promise<InstalledPlugin> {
  if (tree.has(RECORD)) throw new Error(`${RECORD} is reserved for the host`);
  const manifestBytes = tree.get(MANIFEST);
  if (!manifestBytes) throw new Error(`${MANIFEST} is missing`);
  const read = readManifest(parseJson(manifestBytes, MANIFEST), source);
  if (!read.ok) throw new Error(`${MANIFEST} is not valid: ${read.errors.join("; ")}`);
  const manifest = read.plugin;
  for (const path of [manifest.entry.module, ...manifest.entry.styles])
    if (!isSafePath(path) || !tree.has(path)) throw new Error(`entry file ${path} is not in the package`);

  const files: Files = {};
  for (const [path, bytes] of tree) files[path] = { size: bytes.byteLength, sha256: await sha256Hex(bytes) };
  const digest = await digestOf(files);
  await assertChecksum(manifest, files);

  // Built only from the id and version readManifest has matched against its patterns.
  const target = await packageDir(manifest);
  if (await exists(target)) throw new Error(`${manifest.id} ${manifest.version} is already installed`);
  try {
    for (const [path, bytes] of tree) {
      const parts = path.split("/");
      await mkdir(await join(target, ...parts.slice(0, -1)), { recursive: true });
      await writeFile(await join(target, ...parts), bytes);
    }
    // Written last: a folder without its record is never listed.
    await writeFile(await join(target, RECORD), new TextEncoder().encode(JSON.stringify({ files, digest })));
  } catch (err) {
    try {
      if (await exists(target)) await removePlugin(manifest.id, manifest.version);
    } catch (cleanup) {
      throw new Error(`installing failed (${err}) and the partial copy at ${target} could not be removed (${cleanup})`);
    }
    throw err;
  }
  return { ...manifest, files, digest };
}

function recordOf(json: unknown): { files: Files; digest: string } {
  const r = json as { files?: unknown; digest?: unknown } | null;
  const files = r?.files;
  if (typeof files !== "object" || files === null || Array.isArray(files) || typeof r?.digest !== "string")
    throw new Error(`${RECORD} is not a package record`);
  for (const [path, f] of Object.entries(files as Record<string, { size?: unknown; sha256?: unknown }>))
    if (!isSafePath(path) || !Number.isSafeInteger(f?.size) || typeof f?.sha256 !== "string" || !SHA_HEX.test(f.sha256))
      throw new Error(`${RECORD} lists a bad entry "${path}"`);
  return { files: files as Files, digest: r.digest };
}

async function verifiedFile(dir: string, files: Files, path: string): Promise<ArrayBuffer> {
  const expected = Object.hasOwn(files, path) ? files[path] : undefined;
  if (!expected || !isSafePath(path)) throw new BundleIntegrityError(path, "a listed file", "not listed");
  const bytes = await readFile(await fileIn(dir, path));
  const actual = await sha256Hex(bytes);
  if (bytes.byteLength !== expected.size || actual !== expected.sha256) throw new BundleIntegrityError(path, expected.sha256, actual);
  return bytes.slice().buffer;
}

// The record and plugin.json are checked against each other; someone who rewrites both consistently is not caught.
async function readInstalled(dir: string, id: string, version: string): Promise<InstalledPlugin> {
  const { files, digest } = recordOf(parseJson(await readFile(await join(dir, RECORD)), RECORD));
  if ((await digestOf(files)) !== digest) throw new Error(`${RECORD} does not match its own digest`);
  const manifestBytes = new Uint8Array(await verifiedFile(dir, files, MANIFEST));
  const read = readManifest(parseJson(manifestBytes, MANIFEST), version);
  if (!read.ok) throw new Error(`${MANIFEST} is not valid: ${read.errors.join("; ")}`);
  if (read.plugin.id !== id || read.plugin.version !== version) throw new Error(`${MANIFEST} names a different id or version than its folder`);
  for (const path of [read.plugin.entry.module, ...read.plugin.entry.styles])
    if (!Object.hasOwn(files, path)) throw new Error(`entry file ${path} is not in the package`);
  return { ...read.plugin, files, digest };
}

/** Every installed package that reads back intact; a damaged one is logged and left out. */
export async function listInstalledPlugins(): Promise<InstalledPlugin[]> {
  const root = await pluginsDir();
  if (!(await exists(root))) return [];
  const out: InstalledPlugin[] = [];
  for (const idEntry of await readDir(root)) {
    if (!idEntry.isDirectory) continue;
    const idDir = await join(root, idEntry.name);
    const versions = await readDir(idDir).catch((err: unknown) => {
      void logError(`skipped plugin folder ${idEntry.name}: ${err}`);
      return [];
    });
    for (const v of versions) {
      if (!v.isDirectory) continue;
      try {
        out.push(await readInstalled(await join(idDir, v.name), idEntry.name, v.name));
      } catch (err) {
        void logError(`skipped plugin package ${idEntry.name}/${v.name}: ${err}`);
      }
    }
  }
  return out;
}

const bundles = new Map<string, Promise<VerifiedBundle>>();
const bundleKey = (id: string, version: string) => `${id}@${version}/`;

export async function removePlugin(id: string, version: string): Promise<void> {
  if (!isName(id) || !isName(version)) throw new Error(`"${id}" ${version} is not an installed plugin`);
  const idDir = await join(await pluginsDir(), id);
  await remove(await join(idDir, version), { recursive: true });
  for (const key of bundles.keys()) if (key.startsWith(bundleKey(id, version))) bundles.delete(key);
  if ((await readDir(idDir)).length === 0) await remove(idDir);
}

/**
 * The verified entry module and decoded styles. The same object comes back for the same installed version,
 * so a card's host is not restarted by a repeat load; callers copy `entry` before transferring it.
 */
export function loadBundle(plugin: InstalledPlugin): Promise<VerifiedBundle> {
  const key = `${bundleKey(plugin.id, plugin.version)}${plugin.digest}`;
  let pending = bundles.get(key);
  if (!pending) {
    pending = (async () => {
      await assertChecksum(plugin, plugin.files);
      const dir = await packageDir(plugin);
      const paths = [MANIFEST, plugin.entry.module, ...plugin.entry.styles];
      const [, entry, ...styles] = await Promise.all(paths.map((p) => verifiedFile(dir, plugin.files, p)));
      const decoder = new TextDecoder();
      return { entry, styles: styles.map((bytes) => decoder.decode(bytes)) };
    })();
    bundles.set(key, pending);
    pending.catch(() => bundles.delete(key));
  }
  return pending;
}

export async function loadAsset(plugin: InstalledPlugin, path: string): Promise<ArrayBuffer> {
  if (!path.startsWith("assets/") || !isSafePath(path) || !Object.hasOwn(plugin.files, path))
    throw new BundleIntegrityError(path, "a file under assets/", "not in the package");
  return verifiedFile(await packageDir(plugin), plugin.files, path);
}

export async function refreshInstalledPlugins(): Promise<void> {
  usePluginRegistryStore.getState().setInstalled(await listInstalledPlugins());
}
