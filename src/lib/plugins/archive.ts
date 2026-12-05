// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { Unzip, UnzipInflate } from "fflate";

export const MAX_PACKAGE_BYTES = 32 * 1024 * 1024;

/** A package path relative to its installation directory on every supported platform. */
export const isSafePath = (path: string) =>
  path.length > 0 && !/[\\:\0]/.test(path) && path.split("/").every(s => s !== "" && s !== "." && s !== "..");

export function unpackPlugin(bytes: Uint8Array) {
  if (bytes.length > MAX_PACKAGE_BYTES) throw new Error("Plugin ZIP exceeds 32 MiB");
  const tree = new Map<string, Uint8Array<ArrayBuffer>>();
  const names = new Set<string>();
  let total = 0;
  let finished = 0;
  const zip = new Unzip(file => {
    const directory = file.name.endsWith("/");
    const path = directory ? file.name.slice(0, -1) : file.name;
    if (!isSafePath(path) || names.has(path)) throw new Error("Invalid or repeated path in plugin ZIP");
    names.add(path);
    if (names.size > 1024) throw new Error("Plugin ZIP contains too many entries");
    const parts: Uint8Array[] = [];
    let size = 0;
    file.ondata = (error, part, final) => {
      if (error) throw error;
      total += part.length;
      size += part.length;
      if (total > MAX_PACKAGE_BYTES || (directory && size)) throw new Error("Invalid expanded plugin ZIP size");
      parts.push(part);
      if (!final) return;
      finished++;
      if (!directory) {
        const data = new Uint8Array(size);
        let offset = 0;
        for (const chunk of parts) { data.set(chunk, offset); offset += chunk.length; }
        tree.set(path, data);
      }
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length; offset += 4096) {
    zip.push(bytes.subarray(offset, offset + 4096), offset + 4096 >= bytes.length);
  }
  if (finished !== names.size || !tree.has("plugin.json")) throw new Error("Plugin ZIP must contain plugin.json at its root");
  return tree;
}
