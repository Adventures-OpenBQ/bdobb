// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, describe, expect, test, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn());
const openUrl = vi.hoisted(() => vi.fn());
const saveBinaryFile = vi.hoisted(() => vi.fn());
const loadAsset = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ confirm }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("../saveTextFile", () => ({ saveBinaryFile }));
vi.mock("../logger", () => ({ logError }));
vi.mock("./packages", async (actual) => ({ ...(await actual<object>()), loadAsset }));

vi.mock("../dataClient", () => ({ fetchWidgetPath: vi.fn(), fetchSnapshotPng: vi.fn() }));
import { fetchSnapshotPng, fetchWidgetPath } from "../dataClient";
import type { BackendConfig } from "../types";
import { capabilitiesTrait, cleanFilename, dispatchCommand, RateLimiter, type CommandContext, type StreamRelay } from "./commands";
import { BundleIntegrityError } from "./packages";
import { COMMAND_TIMEOUT_MS } from "./limits";
import { MAX_EXPORT_BYTES } from "./protocol";
import type { InstalledPlugin } from "./manifest";

const plugin = { id: "plotly", version: "1.0.0", name: "Plotly" } as unknown as InstalledPlugin;
const ALL = ["core:ui:notify", "core:ui:open-link", "core:clipboard:write", "core:download:save"];
let clock = 0;
let notify: ReturnType<typeof vi.fn>;
let ctx: CommandContext;
const make = (permissions: string[]): CommandContext => ({
  plugin,
  permissions,
  notifyLimiter: new RateLimiter(0.5, 5, () => clock),
  notify,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  clock = 0;
  notify = vi.fn();
  ctx = make(ALL);
  for (const f of [confirm, openUrl, saveBinaryFile, loadAsset, logError]) f.mockReset();
  confirm.mockResolvedValue(true);
  openUrl.mockResolvedValue(undefined);
  saveBinaryFile.mockResolvedValue(true);
});

describe("brief", () => {
  test("core:ui:notify over 500 chars is invalid_args", async () => {
    await expect(dispatchCommand(ctx, "core:ui:notify", { level: "info", text: "x".repeat(501) })).rejects.toMatchObject({ code: "invalid_args" });
    expect(notify).not.toHaveBeenCalled();
  });
  test("core:ui:open-link refuses a non-https/mailto url", async () => {
    for (const url of ["http://example.com", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,x"])
      await expect(dispatchCommand(ctx, "core:ui:open-link", { url })).rejects.toMatchObject({ code: "out_of_scope" });
    await flush();
    expect(confirm).not.toHaveBeenCalled();
    expect(openUrl).not.toHaveBeenCalled();
  });
  test("core:asset:read of a non-assets path is invalid_args", async () => {
    for (const path of ["entry.js", "assets/../plugin.json", "assets//a", "assets/a\\b", "/assets/a", 7])
      await expect(dispatchCommand(ctx, "core:asset:read", { path })).rejects.toMatchObject({ code: "invalid_args" });
    expect(loadAsset).not.toHaveBeenCalled();
  });
  test("an unknown command rejects with unavailable", async () => {
    await expect(dispatchCommand(ctx, "core:proxy:call", {})).rejects.toMatchObject({ code: "unavailable" });
  });
  test("capabilities lists implemented commands", () => {
    const every = [...ALL, "core:proxy:call", "core:backend:call", "core:data:query", "core:presets", "core:dashboard:add-widget"];
    expect(capabilitiesTrait(every)).toEqual([
      "core:backend:call",
      "core:clipboard:write",
      "core:default",
      "core:download:save",
      "core:ui:notify",
      "core:ui:open-link",
    ]);
  });
});

describe("chart data reads", () => {
  test("uses the card backend and accepts only supported parameters and routes", async () => {
    const backend = { id: "charts" } as BackendConfig;
    const allowed = { ...ctx, permissions: ["core:backend:call"], backend };
    vi.mocked(fetchWidgetPath).mockResolvedValue({ bars: [] });
    const msg = { path: "series", params: { symbol: "MSFT" } };
    await expect(dispatchCommand(allowed, "core:backend:call", msg)).resolves.toEqual({ value: { bars: [] } });
    expect(fetchWidgetPath).toHaveBeenCalledWith(backend, "series", { symbol: "MSFT" });
    await expect(dispatchCommand(ctx, "core:backend:call", msg)).rejects.toMatchObject({ code: "not_granted" });
    await expect(dispatchCommand(allowed, "core:backend:call", { path: "/other" })).rejects.toMatchObject({ code: "out_of_scope" });
    await expect(dispatchCommand(allowed, "core:backend:call", { ...msg, params: { other: "1" } })).rejects.toMatchObject({ code: "invalid_args" });
    expect(fetchWidgetPath).toHaveBeenCalledTimes(1);
  });
});

describe("snapshot PNG read", () => {
  const CHART = "0b6f3c1e-5d2a-4c8e-9f01-a1b2c3d4e5f6";
  const SHOT = "7e9d2c40-1a3b-4f5c-8d6e-0123456789ab";
  const good = `charts/${CHART}/snapshots/${SHOT}.png`;
  const backend = { id: "charts" } as BackendConfig;
  const allowed = (): CommandContext => ({ ...ctx, permissions: ["core:backend:call"], backend });
  beforeEach(() => {
    vi.mocked(fetchSnapshotPng).mockReset();
    vi.mocked(fetchWidgetPath).mockReset();
  });
  test("admits the fixed snapshot path and returns the bytes as a buffer", async () => {
    vi.mocked(fetchSnapshotPng).mockResolvedValue({ status: 200, bytes: new Uint8Array([137, 80, 78, 71]) });
    const r = await dispatchCommand(allowed(), "core:backend:call", { path: good });
    expect(r.value).toEqual({ status: 200 });
    expect(new Uint8Array(r.buffers![0])).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect(fetchSnapshotPng).toHaveBeenCalledWith(backend, good, expect.any(AbortSignal));
    expect(fetchWidgetPath).not.toHaveBeenCalled();
  });
  test("bounds the read: the signal passed aborts once the command timeout elapses", async () => {
    vi.useFakeTimers();
    try {
      let signal!: AbortSignal;
      vi.mocked(fetchSnapshotPng).mockImplementation((_b, _p, s) => {
        signal = s!;
        return Promise.resolve({ status: 404 });
      });
      await dispatchCommand(allowed(), "core:backend:call", { path: good });
      expect(signal.aborted).toBe(false);
      vi.advanceTimersByTime(COMMAND_TIMEOUT_MS);
      expect(signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  test("needs the core:backend:call permission", async () => {
    await expect(dispatchCommand(ctx, "core:backend:call", { path: good })).rejects.toMatchObject({ code: "not_granted" });
    expect(fetchSnapshotPng).not.toHaveBeenCalled();
  });
  test("passes a 404 through as { status: 404 } with no buffer", async () => {
    vi.mocked(fetchSnapshotPng).mockResolvedValue({ status: 404 });
    await expect(dispatchCommand(allowed(), "core:backend:call", { path: good })).resolves.toEqual({ value: { status: 404 } });
  });
  test("refuses parameters on the snapshot path", async () => {
    await expect(dispatchCommand(allowed(), "core:backend:call", { path: good, params: { a: "1" } })).rejects.toMatchObject({ code: "invalid_args" });
    expect(fetchSnapshotPng).not.toHaveBeenCalled();
  });
  test("refuses a malformed snapshot path (query, uppercase, traversal)", async () => {
    for (const path of [`${good}?t=1`, good.toUpperCase(), `charts/../${SHOT}/snapshots/${SHOT}.png`, `${good}/x`, `/${good}`])
      await expect(dispatchCommand(allowed(), "core:backend:call", { path })).rejects.toMatchObject({ code: "out_of_scope" });
    expect(fetchSnapshotPng).not.toHaveBeenCalled();
  });
  test("a non-PNG, oversize, or other failure becomes unavailable; no backend is unavailable", async () => {
    vi.mocked(fetchSnapshotPng).mockRejectedValue(new Error("the snapshot is not a PNG"));
    await expect(dispatchCommand(allowed(), "core:backend:call", { path: good })).rejects.toMatchObject({ code: "unavailable" });
    vi.mocked(fetchSnapshotPng).mockClear();
    await expect(dispatchCommand({ ...allowed(), backend: undefined }, "core:backend:call", { path: good })).rejects.toMatchObject({ code: "unavailable" });
    expect(fetchSnapshotPng).not.toHaveBeenCalled();
  });
});

describe("capabilities", () => {
  test("keeps the widget's non-command permissions and always has core:default", () => {
    expect(capabilitiesTrait(["core:params:write", "core:ui:notify"])).toEqual(["core:default", "core:params:write", "core:ui:notify"]);
  });
});

describe("gating", () => {
  test("an implemented command the manifest does not grant is not_granted", async () => {
    ctx = make([]);
    for (const name of ["core:ui:notify", "core:ui:open-link", "core:clipboard:write", "core:download:save"])
      await expect(dispatchCommand(ctx, name, {})).rejects.toMatchObject({ code: "not_granted" });
  });
  test("an unimplemented command is unavailable even when the manifest grants it", async () => {
    ctx = make(["core:proxy:call"]);
    await expect(dispatchCommand(ctx, "core:proxy:call", {})).rejects.toMatchObject({ code: "unavailable" });
    await expect(dispatchCommand(ctx, "made:up", {})).rejects.toMatchObject({ code: "unavailable" });
  });
  test("core:asset:read needs no listed permission (core:default)", async () => {
    ctx = make([]);
    loadAsset.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    await expect(dispatchCommand(ctx, "core:asset:read", { path: "assets/a.png" })).resolves.toMatchObject({ value: { path: "assets/a.png", size: 3 } });
  });
  test("an unexpected failure becomes unavailable with a generic message, and is logged", async () => {
    notify.mockImplementation(() => {
      throw new Error("secret detail");
    });
    const err = await dispatchCommand(ctx, "core:ui:notify", { level: "info", text: "hi" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "unavailable", message: "core:ui:notify failed" });
    expect(logError).toHaveBeenCalledWith(expect.stringContaining("secret detail"));
  });
});

describe("core:asset:read", () => {
  test("answers {path,size} with the file as the one buffer", async () => {
    const bytes = new Uint8Array([9, 8]).buffer;
    loadAsset.mockResolvedValue(bytes);
    const result = await dispatchCommand(ctx, "core:asset:read", { path: "assets/img/a.png" });
    expect(loadAsset).toHaveBeenCalledWith(plugin, "assets/img/a.png");
    expect(result).toEqual({ value: { path: "assets/img/a.png", size: 2 }, buffers: [bytes] });
  });
  test("a file the version does not contain is out_of_scope", async () => {
    loadAsset.mockRejectedValue(new BundleIntegrityError("assets/x", "a file under assets/", "not in the package"));
    await expect(dispatchCommand(ctx, "core:asset:read", { path: "assets/x" })).rejects.toMatchObject({ code: "out_of_scope" });
  });
});

describe("core:ui:notify", () => {
  test("shows the text with its level, labelled with the plugin name", async () => {
    await expect(dispatchCommand(ctx, "core:ui:notify", { level: "warning", text: "careful" })).resolves.toEqual({ value: {} });
    expect(notify).toHaveBeenCalledWith("warning", "careful", "Plotly");
  });
  test("a level outside NOTIFY_LEVELS or a non-string text is invalid_args", async () => {
    await expect(dispatchCommand(ctx, "core:ui:notify", { level: "warn", text: "x" })).rejects.toMatchObject({ code: "invalid_args" });
    await expect(dispatchCommand(ctx, "core:ui:notify", { level: "info", text: 5 })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("a burst of 5 passes, the 6th is rate_limited, and the bucket refills at 0.5/s", async () => {
    const call = () => dispatchCommand(ctx, "core:ui:notify", { level: "info", text: "n" });
    for (let i = 0; i < 5; i++) await call();
    await expect(call()).rejects.toMatchObject({ code: "rate_limited" });
    clock = 1999;
    await expect(call()).rejects.toMatchObject({ code: "rate_limited" });
    clock = 2000;
    await expect(call()).resolves.toEqual({ value: {} });
    expect(notify).toHaveBeenCalledTimes(6);
  });
});

describe("core:ui:open-link", () => {
  test("opens an https link through the opener only after the user confirms", async () => {
    await expect(dispatchCommand(ctx, "core:ui:open-link", { url: "https://example.com/a b" })).resolves.toEqual({ value: {} });
    await flush();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("https://example.com/a%20b"), expect.objectContaining({ title: "Plotly wants to open a link" }));
    expect(openUrl).toHaveBeenCalledWith("https://example.com/a%20b");
  });
  test("opens a mailto link after confirmation", async () => {
    await dispatchCommand(ctx, "core:ui:open-link", { url: "mailto:a@b.example" });
    await flush();
    expect(openUrl).toHaveBeenCalledWith("mailto:a@b.example");
  });
  test("does not open when the user declines", async () => {
    confirm.mockResolvedValue(false);
    await dispatchCommand(ctx, "core:ui:open-link", { url: "https://example.com" });
    await flush();
    expect(openUrl).not.toHaveBeenCalled();
  });
  test("an unparsable or non-string url is invalid_args", async () => {
    for (const url of ["not a url", 42, "https://" + "a".repeat(2050)])
      await expect(dispatchCommand(ctx, "core:ui:open-link", { url })).rejects.toMatchObject({ code: "invalid_args" });
  });
});

describe("core:clipboard:write", () => {
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });
  test("writes the text", async () => {
    await expect(dispatchCommand(ctx, "core:clipboard:write", { text: "copied" })).resolves.toEqual({ value: {} });
    expect(writeText).toHaveBeenCalledWith("copied");
  });
  test("over MAX_CLIPBOARD_BYTES of UTF-8 is too_large", async () => {
    // 2-byte characters: under the limit in length, over it in bytes.
    await expect(dispatchCommand(ctx, "core:clipboard:write", { text: "é".repeat(600 * 1024) })).rejects.toMatchObject({ code: "too_large" });
    expect(writeText).not.toHaveBeenCalled();
  });
  test("a non-string text is invalid_args", async () => {
    await expect(dispatchCommand(ctx, "core:clipboard:write", { text: {} })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("a refused write is unavailable", async () => {
    writeText.mockRejectedValue(new Error("NotAllowedError"));
    await expect(dispatchCommand(ctx, "core:clipboard:write", { text: "x" })).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("core:download:save", () => {
  test("saves the first buffer through the save dialog under a cleaned name", async () => {
    const bytes = new Uint8Array([1, 2]).buffer;
    await expect(dispatchCommand(ctx, "core:download:save", { filename: "../re:port?.csv", mime: "text/csv" }, [bytes])).resolves.toEqual({ value: {} });
    await flush();
    expect(saveBinaryFile).toHaveBeenCalledWith("_re_port_.csv", "Plotly", new Uint8Array([1, 2]), "csv");
  });
  test("no buffer is invalid_args", async () => {
    await expect(dispatchCommand(ctx, "core:download:save", { filename: "a.csv" })).rejects.toMatchObject({ code: "invalid_args" });
  });
  test("over MAX_EXPORT_BYTES is too_large", async () => {
    await expect(
      dispatchCommand(ctx, "core:download:save", { filename: "a.bin" }, [new ArrayBuffer(MAX_EXPORT_BYTES + 1)]),
    ).rejects.toMatchObject({ code: "too_large" });
    expect(saveBinaryFile).not.toHaveBeenCalled();
  });
  test("a failed save is logged, not thrown into the card", async () => {
    saveBinaryFile.mockRejectedValue(new Error("disk full"));
    await dispatchCommand(ctx, "core:download:save", { filename: "a.csv" }, [new ArrayBuffer(1)]);
    await flush();
    expect(logError).toHaveBeenCalledWith(expect.stringContaining("disk full"));
  });
});

describe("cleanFilename", () => {
  test("replaces separators and control characters, drops leading dots, caps the length", () => {
    expect(cleanFilename("a/b\\c\u0001d.txt")).toBe("a_b_c_d.txt");
    expect(cleanFilename("..hidden")).toBe("hidden");
    expect(cleanFilename("x".repeat(300))).toHaveLength(120);
    expect(cleanFilename("")).toBe("download");
    expect(cleanFilename(undefined)).toBe("download");
  });
});

describe("core:backend:stream", () => {
  const ctxNoStreamPerm = make(ALL);
  const ctxGrantedNoRelay = make(["core:backend:stream"]);
  const fakeRelay = () => {
    const calls: string[] = [];
    const relay: StreamRelay = {
      open: async () => (calls.push("open"), { id: "s1" }),
      send: () => void calls.push("send"),
      close: () => void calls.push("close"),
      dispose: () => void calls.push("dispose"),
    };
    return { ...relay, calls };
  };
  test("stream open without the permission is not_granted", async () => {
    await expect(dispatchCommand(ctxNoStreamPerm, "core:backend:stream:open", { stream: "chart-stream" })).rejects.toMatchObject({ code: "not_granted" });
  });
  test("stream open with no relay is unavailable", async () => {
    for (const name of ["open", "send", "close"])
      await expect(dispatchCommand(ctxGrantedNoRelay, `core:backend:stream:${name}`, { stream: "chart-stream" })).rejects.toMatchObject({ code: "unavailable" });
  });
  test("stream commands route to ctx.streams", async () => {
    const relay = fakeRelay();
    const ctxGranted = { ...ctxGrantedNoRelay, streams: relay };
    expect(await dispatchCommand(ctxGranted, "core:backend:stream:open", { stream: "chart-stream" })).toEqual({ value: { id: "s1" } });
    expect(await dispatchCommand(ctxGranted, "core:backend:stream:send", { id: "s1", text: "{}" })).toEqual({ value: {} });
    expect(await dispatchCommand(ctxGranted, "core:backend:stream:close", { id: "s1" })).toEqual({ value: {} });
    expect(relay.calls).toEqual(["open", "send", "close"]);
  });
});

test("capabilitiesTrait advertises the streams only when the permission is granted", () => {
  expect(capabilitiesTrait(["core:backend:call"])).not.toContain("stream:chart-stream");
  const caps = capabilitiesTrait(["core:backend:call", "core:backend:stream"]);
  expect(caps).toEqual(expect.arrayContaining(["stream:chart-stream", "stream:study-series", "core:backend:stream"]));
  expect(caps).toEqual([...caps].sort());
});
