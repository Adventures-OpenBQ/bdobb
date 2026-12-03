// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// A plugin card's own exports in the card's Export menu, called on the live frame (upstream PluginWidget onExport).
import { create } from "zustand";
import { exportFilename } from "../export";
import { logError } from "../logger";
import { saveBinaryFile, saveTextFile } from "../saveTextFile";
import type { PluginHostHandle } from "./host";
import { EXPORT_TIMEOUTS_MS, MAX_EXPORT_OPTIONS } from "./limits";
import { MAX_EXPORT_BYTES } from "./protocol";

export type PluginExportOption = { id: string; label: string; extension: string; mime: string };

/** Each card's running plugin host, with the members its module exported: set when it loads, removed on dispose. */
export const usePluginHandles = create<{ live: Record<string, { handle: PluginHostHandle; exports: string[] }> }>(() => ({ live: {} }));

// Upstream's ExportOptionSchema, checked by hand.
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const EXTENSION = /^[A-Za-z0-9]{1,10}$/;
const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

function isOption(v: unknown): v is PluginExportOption {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" && ID.test(o.id) &&
    typeof o.label === "string" && o.label.length >= 1 && o.label.length <= 60 &&
    typeof o.extension === "string" && EXTENSION.test(o.extension) &&
    typeof o.mime === "string" && o.mime.length <= 192 && MIME.test(o.mime)
  );
}

/** The options the module offers right now; empty without the permission, the two members, or a valid answer. Never throws. */
export async function pluginExportEntries(handle: PluginHostHandle, permissions: string[], exports: string[]): Promise<PluginExportOption[]> {
  if (!permissions.includes("core:export:provide") || !exports.includes("exportOptions") || !exports.includes("exportData")) return [];
  try {
    const result = await handle.callExport("exportOptions", [], EXPORT_TIMEOUTS_MS.exportOptions);
    if (!result.ok) throw new Error(result.error?.message ?? "the call failed");
    if (!Array.isArray(result.value)) return [];
    const seen = new Set<string>();
    return result.value
      .filter((o): o is PluginExportOption => isOption(o) && !seen.has(o.id) && !!seen.add(o.id))
      .slice(0, MAX_EXPORT_OPTIONS)
      .map(({ id, label, extension, mime }) => ({ id, label, extension, mime }));
  } catch (err) {
    void logError(`plugin exportOptions failed: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/**
 * Runs one export and saves it. Resolves false when the user cancels or it fails; a failure, an
 * empty answer and an oversized file reach the card through `notify`, never as a throw.
 */
export async function runPluginExport(
  handle: PluginHostHandle,
  option: PluginExportOption,
  name: string,
  params: Record<string, string>,
  notify: (message: string) => void,
): Promise<boolean> {
  try {
    const result = await handle.callExport("exportData", [option.id, { title: name }], EXPORT_TIMEOUTS_MS.exportData);
    if (!result.ok) throw new Error(result.error?.message ?? "the export failed");
    const value = result.value;
    if (value === null || value === undefined) {
      notify("Nothing to export right now");
      return false;
    }
    let content: string | Uint8Array;
    if (typeof value === "string") content = value;
    else if (value instanceof ArrayBuffer) content = new Uint8Array(value);
    else if (ArrayBuffer.isView(value)) content = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    else if (value instanceof Blob) content = new Uint8Array(await value.arrayBuffer());
    else throw new Error("exportData returns a string, an ArrayBuffer, a typed array or a Blob");
    const bytes = typeof content === "string" ? new TextEncoder().encode(content).length : content.byteLength;
    if (bytes > MAX_EXPORT_BYTES) {
      notify("Export refused: the file is too large (at most 25 MiB)");
      return false;
    }
    const fileName = exportFilename(name, params, option.extension);
    return typeof content === "string"
      ? await saveTextFile(fileName, option.label, content, option.extension)
      : await saveBinaryFile(fileName, option.label, content, option.extension);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    notify(`Export failed: ${message}`);
    void logError(`plugin export ${option.id} failed: ${message}`);
    return false;
  }
}
