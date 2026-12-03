// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test, vi } from "vitest";

const files = vi.hoisted(() => ({ saveTextFile: vi.fn(), saveBinaryFile: vi.fn() }));
vi.mock("../saveTextFile", () => files);
vi.mock("../logger", () => ({ logError: vi.fn(async () => {}) }));

import { pluginExportEntries, runPluginExport, type PluginExportOption } from "./exports";
import type { ExportResult, PluginHostHandle } from "./host";
import { EXPORT_TIMEOUTS_MS, MAX_EXPORT_OPTIONS } from "./limits";
import { MAX_EXPORT_BYTES } from "./protocol";

const EXPORTS = ["exportOptions", "exportData"];
const PERMS = ["core:export:provide"];
const CSV: PluginExportOption = { id: "rows", label: "Rows (CSV)", extension: "csv", mime: "text/csv" };

function stub(answer: (member: string, args: unknown[]) => ExportResult | Promise<ExportResult>) {
  const callExport = vi.fn(async (member: string, args: unknown[]) => answer(member, args));
  return { handle: { callExport } as unknown as PluginHostHandle, callExport };
}

beforeEach(() => {
  files.saveTextFile.mockReset().mockResolvedValue(true);
  files.saveBinaryFile.mockReset().mockResolvedValue(true);
});

describe("pluginExportEntries", () => {
  test("returns the module's options", async () => {
    const { handle, callExport } = stub(() => ({ ok: true, value: [CSV] }));
    expect(await pluginExportEntries(handle, PERMS, EXPORTS)).toEqual([CSV]);
    expect(callExport).toHaveBeenCalledWith("exportOptions", [], EXPORT_TIMEOUTS_MS.exportOptions);
  });

  test("no entries when the widget lacks core:export:provide", async () => {
    const { handle, callExport } = stub(() => ({ ok: true, value: [CSV] }));
    expect(await pluginExportEntries(handle, ["core:ui:notify"], EXPORTS)).toEqual([]);
    expect(callExport).not.toHaveBeenCalled();
  });

  test("no entries when the module lacks exportData", async () => {
    const { handle, callExport } = stub(() => ({ ok: true, value: [CSV] }));
    expect(await pluginExportEntries(handle, PERMS, ["exportOptions"])).toEqual([]);
    expect(callExport).not.toHaveBeenCalled();
  });

  test("malformed options are ignored, the rest kept", async () => {
    const value = [
      null,
      "csv",
      { ...CSV, id: "../evil" },
      { ...CSV, id: "a", label: "" },
      { ...CSV, id: "b", extension: "c.s/v" },
      { ...CSV, id: "c", mime: "text" },
      { ...CSV, id: "d", label: 5 },
      { ...CSV, id: "e", label: "x".repeat(61) },
      CSV,
      { ...CSV, label: "duplicate id" },
    ];
    const { handle } = stub(() => ({ ok: true, value }));
    expect(await pluginExportEntries(handle, PERMS, EXPORTS)).toEqual([CSV]);
  });

  test("a non-array answer gives no entries", async () => {
    const { handle } = stub(() => ({ ok: true, value: { id: "rows" } }));
    expect(await pluginExportEntries(handle, PERMS, EXPORTS)).toEqual([]);
  });

  test("capped at MAX_EXPORT_OPTIONS", async () => {
    const value = Array.from({ length: MAX_EXPORT_OPTIONS + 4 }, (_, i) => ({ ...CSV, id: `o${i}` }));
    const { handle } = stub(() => ({ ok: true, value }));
    expect(await pluginExportEntries(handle, PERMS, EXPORTS)).toHaveLength(MAX_EXPORT_OPTIONS);
  });

  test("a failed or throwing call gives no entries and does not throw", async () => {
    const failed = stub(() => ({ ok: false, error: { name: "timeout", message: "late" } }));
    expect(await pluginExportEntries(failed.handle, PERMS, EXPORTS)).toEqual([]);
    const thrown = stub(() => Promise.reject(new Error("boom")));
    expect(await pluginExportEntries(thrown.handle, PERMS, EXPORTS)).toEqual([]);
  });
});

describe("runPluginExport", () => {
  test("saves the bytes exportData returns", async () => {
    const { handle, callExport } = stub(() => ({ ok: true, value: "a,b\n1,2" }));
    const notify = vi.fn();
    expect(await runPluginExport(handle, CSV, "Fig", { symbol: "AAPL" }, notify)).toBe(true);
    expect(callExport).toHaveBeenCalledWith("exportData", ["rows", { title: "Fig" }], EXPORT_TIMEOUTS_MS.exportData);
    expect(files.saveTextFile).toHaveBeenCalledWith(expect.stringMatching(/^Fig symbol=AAPL .*\.csv$/), "Rows (CSV)", "a,b\n1,2", "csv");
    expect(notify).not.toHaveBeenCalled();
  });

  test("an ArrayBuffer is saved through saveBinaryFile", async () => {
    const xlsx = { id: "x", label: "Excel", extension: "xlsx", mime: "application/vnd.ms-excel" };
    const { handle } = stub(() => ({ ok: true, value: new Uint8Array([1, 2, 3]).buffer }));
    expect(await runPluginExport(handle, xlsx, "Fig", {}, vi.fn())).toBe(true);
    expect(files.saveBinaryFile).toHaveBeenCalledWith(expect.stringMatching(/\.xlsx$/), "Excel", new Uint8Array([1, 2, 3]), "xlsx");
    expect(files.saveTextFile).not.toHaveBeenCalled();
  });

  test("a user cancel resolves false without a notice", async () => {
    files.saveTextFile.mockResolvedValue(false);
    const { handle } = stub(() => ({ ok: true, value: "a" }));
    const notify = vi.fn();
    expect(await runPluginExport(handle, CSV, "Fig", {}, notify)).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  test("oversize bytes are refused with a notice and nothing is saved", async () => {
    const { handle } = stub(() => ({ ok: true, value: new ArrayBuffer(MAX_EXPORT_BYTES + 1) }));
    const notify = vi.fn();
    expect(await runPluginExport(handle, CSV, "Fig", {}, notify)).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/too large/i));
    expect(files.saveBinaryFile).not.toHaveBeenCalled();
    expect(files.saveTextFile).not.toHaveBeenCalled();
  });

  test("a callExport error resolves false with a notice and does not throw", async () => {
    const failed = stub(() => ({ ok: false, error: { name: "timeout", message: "exportData did not answer in time" } }));
    const notify = vi.fn();
    expect(await runPluginExport(failed.handle, CSV, "Fig", {}, notify)).toBe(false);
    expect(notify).toHaveBeenCalledWith("Export failed: exportData did not answer in time");
    const thrown = stub(() => Promise.reject(new Error("boom")));
    expect(await runPluginExport(thrown.handle, CSV, "Fig", {}, notify)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith("Export failed: boom");
  });

  test("null from exportData is nothing to export", async () => {
    const { handle } = stub(() => ({ ok: true, value: null }));
    const notify = vi.fn();
    expect(await runPluginExport(handle, CSV, "Fig", {}, notify)).toBe(false);
    expect(notify).toHaveBeenCalledWith("Nothing to export right now");
  });
});
