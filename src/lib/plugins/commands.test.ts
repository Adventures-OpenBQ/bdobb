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

vi.mock("../dataClient", () => ({ postWidgetQuery: vi.fn(), fetchWidgetPath: vi.fn() }));
import { postWidgetQuery, fetchWidgetPath } from "../dataClient";
import type { BackendConfig, WidgetDef } from "../types";
import { capabilitiesTrait, cleanFilename, dispatchCommand, RateLimiter, type CommandContext } from "./commands";
import { BundleIntegrityError } from "./packages";
import { MAX_QUERY_BODY_BYTES, SERVER_CALL_RATE } from "./limits";
import { MAX_EXPORT_BYTES } from "./protocol";
import type { InstalledPlugin } from "./manifest";

const plugin = { id: "plotly", version: "1.0.0", name: "Plotly" } as unknown as InstalledPlugin;
const ALL = ["core:ui:notify", "core:ui:open-link", "core:clipboard:write", "core:download:save"];
let clock = 0;
let notify: ReturnType<typeof vi.fn<CommandContext["notify"]>>;
let ctx: CommandContext;
const make = (permissions: string[]): CommandContext => ({
  plugin,
  permissions,
  notifyLimiter: new RateLimiter(0.5, 5, () => clock),
  queryLimiter: new RateLimiter(SERVER_CALL_RATE.perSecond, SERVER_CALL_RATE.burst, () => clock),
  notify,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  clock = 0;
  notify = vi.fn<CommandContext["notify"]>();
  ctx = make(ALL);
  for (const f of [confirm, openUrl, saveBinaryFile, loadAsset, logError]) f.mockReset();
  confirm.mockResolvedValue(true);
  openUrl.mockResolvedValue(undefined);
  saveBinaryFile.mockResolvedValue(true);
});

test("map resources need their own permission and return only metadata plus a buffer", async () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const mapResource = vi.fn().mockResolvedValue({ contentType: "image/png", attribution: "Synthetic", bytes });
  Object.assign(ctx, { mapResource });
  await expect(dispatchCommand(ctx, "core:map:resource", { id: "r" })).rejects.toMatchObject({ code: "not_granted" });
  expect(mapResource).not.toHaveBeenCalled();
  ctx.permissions = [...ctx.permissions, "core:map:resource"];
  await expect(dispatchCommand(ctx, "core:map:resource", { id: "r" })).resolves.toEqual({ value: { contentType: "image/png", attribution: "Synthetic", size: 3 }, buffers: [bytes] });
  expect(mapResource).toHaveBeenCalledExactlyOnceWith({ id: "r" });
});

describe("core:backend:call", () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const call = (route: unknown, args: unknown) => dispatchCommand(ctx, "core:backend:call", { route, args });
  beforeEach(() => {
    Object.assign(ctx, { permissions: ["core:backend:call"], routes: ["map-resource"], mapResource: vi.fn().mockResolvedValue({ contentType: "application/json", attribution: "A", bytes }) });
  });

  test("answers map-resource by id from the card's declarations, ignoring endpoint and kind", async () => {
    await expect(call("map-resource", { id: "tiles", endpoint: "/elsewhere", kind: "geojson", z: 1, x: 0, y: 1 }))
      .resolves.toEqual({ value: { contentType: "application/json", attribution: "A", size: 3 }, buffers: [bytes] });
    expect(ctx.mapResource).toHaveBeenCalledExactlyOnceWith({ id: "tiles", z: 1, x: 0, y: 1 });
  });
  test("needs the permission and a declared route", async () => {
    ctx.permissions = [];
    await expect(call("map-resource", { id: "r" })).rejects.toMatchObject({ code: "not_granted" });
    ctx.permissions = ["core:backend:call"];
    ctx.routes = [];
    await expect(call("map-resource", { id: "r" })).rejects.toMatchObject({ code: "out_of_scope" });
    expect(ctx.mapResource).not.toHaveBeenCalled();
  });
  test("refuses bad arguments and routes this host does not answer", async () => {
    await expect(call("map-resource", [])).rejects.toMatchObject({ code: "invalid_args" });
    await expect(call("map-resource", { id: "r", url: "https://x" })).rejects.toMatchObject({ code: "invalid_args" });
    ctx.routes = ["map-resource", "other"];
    await expect(call("other", {})).rejects.toMatchObject({ code: "unavailable" });
    delete ctx.mapResource;
    await expect(call("map-resource", { id: "r" })).rejects.toMatchObject({ code: "unavailable" });
  });
});

test("a granted map permission without a card resource client stays unavailable", async () => {
  ctx.permissions = ["core:map:resource"];
  await expect(dispatchCommand(ctx, "core:map:resource", { id: "r" })).rejects.toMatchObject({ code: "unavailable" });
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
      "core:data:query",
      "core:default",
      "core:download:save",
      "core:ui:notify",
      "core:ui:open-link",
    ]);
  });
});

describe("core:data:query", () => {
  const backend = { id: "charts" } as BackendConfig;
  const widget = { endpoint: "/series", method: "POST", params: [{ paramName: "symbol" }, { paramName: "interval" }] } as unknown as WidgetDef;
  const params = { symbol: "AAPL", interval: "1d" };
  const query = (over: Partial<CommandContext> = {}): CommandContext => ({ ...ctx, permissions: ["core:data:query"], backend, widget, params, ...over });
  const body = { op: "series", args: { symbol: "MSFT" } };
  beforeEach(() => {
    vi.mocked(postWidgetQuery).mockReset().mockResolvedValue({ bars: [] });
  });
  test("core:data:query merges body into the POST endpoint request", async () => {
    await expect(dispatchCommand(query(), "core:data:query", { body })).resolves.toEqual({ value: { bars: [] } });
    expect(postWidgetQuery).toHaveBeenCalledWith(backend, widget, params, body);
  });
  test("core:data:query refuses a body over 256 KiB with too_large", async () => {
    const big = { op: "series", args: { pad: "x".repeat(MAX_QUERY_BODY_BYTES) } };
    await expect(dispatchCommand(query(), "core:data:query", { body: big })).rejects.toMatchObject({ code: "too_large" });
    expect(postWidgetQuery).not.toHaveBeenCalled();
  });
  test("core:data:query refuses a body key that names a widget param with out_of_scope", async () => {
    await expect(dispatchCommand(query(), "core:data:query", { body: { ...body, symbol: "TSLA" } })).rejects.toMatchObject({ code: "out_of_scope" });
    expect(postWidgetQuery).not.toHaveBeenCalled();
  });
  test("core:data:query refuses when the endpoint method is not POST", async () => {
    const get = { ...widget, method: undefined };
    await expect(dispatchCommand(query({ widget: get }), "core:data:query", { body })).rejects.toMatchObject({ code: "unavailable" });
    expect(postWidgetQuery).not.toHaveBeenCalled();
  });
  test("the 11th call in one burst is rate_limited, and one more is allowed half a second later", async () => {
    const ctxLimited = query();
    for (let i = 0; i < 10; i++) await dispatchCommand(ctxLimited, "core:data:query", { body });
    await expect(dispatchCommand(ctxLimited, "core:data:query", { body })).rejects.toMatchObject({ code: "rate_limited" });
    clock += 500;
    await expect(dispatchCommand(ctxLimited, "core:data:query", { body })).resolves.toEqual({ value: { bars: [] } });
    await expect(dispatchCommand(ctxLimited, "core:data:query", { body })).rejects.toMatchObject({ code: "rate_limited" });
    expect(postWidgetQuery).toHaveBeenCalledTimes(11);
  });
  test("a refused call spends no allowance", async () => {
    const ctxLimited = query();
    for (let i = 0; i < 12; i++) await dispatchCommand(ctxLimited, "core:data:query", { body: [] }).catch(() => {});
    await expect(dispatchCommand(ctxLimited, "core:data:query", { body })).resolves.toEqual({ value: { bars: [] } });
  });
  test("needs the permission, an object body, a backend and a JSON answer", async () => {
    await expect(dispatchCommand(ctx, "core:data:query", { body })).rejects.toMatchObject({ code: "not_granted" });
    for (const bad of [undefined, null, [], "x"])
      await expect(dispatchCommand(query(), "core:data:query", { body: bad })).rejects.toMatchObject({ code: "invalid_args" });
    await expect(dispatchCommand(query({ backend: undefined }), "core:data:query", { body })).rejects.toMatchObject({ code: "unavailable" });
    await expect(dispatchCommand(query({ widget: undefined }), "core:data:query", { body })).rejects.toMatchObject({ code: "unavailable" });
    vi.mocked(postWidgetQuery).mockResolvedValue("<html>");
    await expect(dispatchCommand(query(), "core:data:query", { body })).rejects.toMatchObject({ code: "unavailable" });
    vi.mocked(postWidgetQuery).mockRejectedValue(new Error("HTTP 400"));
    await expect(dispatchCommand(query(), "core:data:query", { body })).rejects.toMatchObject({ code: "unavailable" });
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

describe("capabilities", () => {
  test("a widget requesting a stream still gets its polling capability on this host", async () => {
    ctx.permissions = ["core:backend:call", "core:backend:stream", "stream:chart-stream", "stream:study-series"];
    expect(capabilitiesTrait(ctx.permissions)).toEqual(["core:backend:call", "core:default"]);
    for (const verb of ["open", "send", "close"])
      await expect(dispatchCommand(ctx, `core:backend:stream:${verb}`, {})).rejects.toMatchObject({ code: "unavailable" });
  });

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

test("capabilitiesTrait carries one bound:<param> per group-linked param, sorted in, and none otherwise", () => {
  expect(capabilitiesTrait(["core:data:query"], ["symbol", "interval"])).toEqual(["bound:interval", "bound:symbol", "core:data:query", "core:default"]);
  expect(capabilitiesTrait(["core:data:query"]).some((c) => c.startsWith("bound:"))).toBe(false);
});

test("capabilitiesTrait is the sorted permissions plus core:default", () => {
  expect(capabilitiesTrait(["core:data:stream", "core:data:query"])).toEqual(["core:data:query", "core:data:stream", "core:default"]);
});

test("tile cancellation is permission-gated and scoped to this card client",async()=>{
 const cancelMapResource=vi.fn().mockReturnValue(true);Object.assign(ctx,{cancelMapResource});
 await expect(dispatchCommand(ctx,'core:map:cancel',{requestId:'tile-1'})).rejects.toMatchObject({code:'not_granted'});
 ctx.permissions=['core:map:resource'];
 await expect(dispatchCommand(ctx,'core:map:cancel',{requestId:'tile-1'})).resolves.toEqual({value:{canceled:true}});
 expect(cancelMapResource).toHaveBeenCalledWith('tile-1');
 await expect(dispatchCommand(ctx,'core:map:cancel',{requestId:'tile-1',url:'foreign'})).rejects.toMatchObject({code:'invalid_args'});
});
test("request IDs are host bookkeeping, not part of a map declaration lookup",async()=>{
 const mapResource=vi.fn().mockResolvedValue({contentType:'image/png',attribution:'',bytes:new ArrayBuffer(1)});Object.assign(ctx,{mapResource});ctx.permissions=['core:map:resource'];
 await dispatchCommand(ctx,'core:map:resource',{id:'r',requestId:'tile-1'});
 expect(mapResource).toHaveBeenCalledWith({id:'r'},'tile-1');
});
