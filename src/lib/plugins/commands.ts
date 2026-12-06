// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// The host commands a plugin module may invoke. Ported in part from upstream frontend/src/plugins/authority.ts
// and PluginWidget.tsx (Apache-2.0): supported commands are carried out, every other name answers `unavailable`.
import { confirm } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { fetchWidgetPath } from "../dataClient";
import type { BackendConfig } from "../types";
import { logError } from "../logger";
import { saveBinaryFile } from "../saveTextFile";
import { LINK_PROTOCOLS, MAX_CLIPBOARD_BYTES, MAX_NOTIFY_LENGTH, NOTIFY_LEVELS } from "./limits";
import type { InstalledPlugin } from "./manifest";
import { BundleIntegrityError, isSafePath, loadAsset } from "./packages";
import { CommandError, MAX_EXPORT_BYTES } from "./protocol";
import type { MapResource } from "./mapResources";

export type NotifyLevel = (typeof NOTIFY_LEVELS)[number];

export type CommandContext = {
  plugin: InstalledPlugin;
  backend?: BackendConfig;
  /** The widget's manifest permissions. */
  permissions: readonly string[];
  /** The widget's declared backend routes (manifest widget.server.routes). */
  routes?: readonly string[];
  notifyLimiter: RateLimiter;
  notify(level: NotifyLevel, text: string, label: string): void;
  /** Host-only, scoped to the current card and input generation. */
  mapResource?(request: Record<string, unknown>, requestId?: string): Promise<MapResource>;
  cancelMapResource?(requestId: string): boolean;
};

type Result = { value: unknown; buffers?: ArrayBuffer[] };

// The permission each implemented command needs (upstream COMMAND_PERMISSIONS, cut to what this host carries out).
const IMPLEMENTED: Record<string, string> = {
  "core:backend:call": "core:backend:call",
  "core:asset:read": "core:default",
  "core:ui:notify": "core:ui:notify",
  "core:ui:open-link": "core:ui:open-link",
  "core:clipboard:write": "core:clipboard:write",
  "core:download:save": "core:download:save",
  "core:map:resource": "core:map:resource",
  "core:map:cancel": "core:map:resource",
};
// Permissions of upstream commands this host does not carry out; left out of `capabilities` so a module degrades.
const UNIMPLEMENTED = ["core:dashboard:add-widget", "core:proxy:call", "core:data:query", "core:presets", "core:backend:stream"];

// The backend routes this host answers itself, in place of a plugin backend. map-resource: the Maps add-in's
// route. FINOS's backend can only narrow by rule, since it never sees the widget; here the source is resolved
// by id from the card's own declarations, so `endpoint` and `kind` are accepted for compatibility and ignored.
const MAP_ROUTE_ARGS = new Set(["id", "endpoint", "kind", "z", "x", "y"]);

/** The `capabilities` trait: the widget's permissions plus core:default, without commands this host cannot run. */
export function capabilitiesTrait(permissions: readonly string[], boundParams: readonly string[] = []): string[] {
  const granted = [...new Set(["core:default", ...permissions])].filter((p) => !UNIMPLEMENTED.includes(p) && !p.startsWith("stream:"));
  return [...new Set([...granted, ...boundParams.map((param) => `bound:${param}`)])].sort();
}

/** Token bucket (upstream RateLimiter); `now` is injectable for tests. */
export class RateLimiter {
  private tokens: number;
  private last: number;
  constructor(
    private readonly rate: number,
    private readonly burst: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.tokens = burst;
    this.last = now();
  }
  take(): boolean {
    const now = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Upstream safeFilename: path separators, reserved and control characters become "_", no leading dots, 120 chars. */
export function cleanFilename(name: unknown): string {
  const base = typeof name === "string" ? name : "download";
  const cleaned = [...base]
    .map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? "_" : c))
    .join("")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "download";
}

const fail = (code: ConstructorParameters<typeof CommandError>[0], message: string): never => {
  throw new CommandError(code, message);
};

function linkOf(url: unknown): string {
  if (typeof url !== "string" || url.length > 2048) fail("invalid_args", "the link is a string of at most 2048 characters");
  let parsed: URL;
  try {
    parsed = new URL(url as string);
  } catch {
    return fail("invalid_args", "not a valid link");
  }
  if (!(LINK_PROTOCOLS as readonly string[]).includes(parsed.protocol)) fail("out_of_scope", "only https: and mailto: links open");
  return parsed.toString();
}

// Chart reads always use the configured card backend and its host-owned credentials.
const chartReads: Record<string, readonly string[]> = {
  series: ["symbol", "interval", "start", "end", "provider", "session"],
  ta_registry: [],
  ta_snapshot: ["symbol", "interval", "source", "macro", "indicators", "anchor", "start", "end", "provider", "basis", "session", "warmup"],
  symbol_meta: ["symbol"],
};

const savedChart = /^charts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function chartRead(ctx: CommandContext, args: Record<string, unknown>): Promise<Result> {
  const { path, params = {} } = args;
  if (typeof path !== "string") return fail("invalid_args", "Expected a chart data path");
  const permitted = Object.hasOwn(chartReads, path) ? chartReads[path] : savedChart.test(path) ? [] : undefined;
  if (!permitted)
    return fail("out_of_scope", "Only chart data endpoints are available");
  if (!ctx.backend) return fail("unavailable", "The chart has no connected backend");
  if (!params || typeof params !== "object" || Array.isArray(params))
    return fail("invalid_args", "Expected chart query parameters");
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(params)) {
    if (!permitted.includes(name) || typeof value !== "string")
      return fail("invalid_args", "Unexpected chart query parameter");
    query[name] = value;
  }
  return { value: await fetchWidgetPath(ctx.backend, path, query) };
}

async function run(ctx: CommandContext, name: string, args: Record<string, unknown>, buffers: ArrayBuffer[]): Promise<Result> {
  switch (name) {
    case "core:map:resource": {
      if (!ctx.mapResource) return fail("unavailable", "Map resources are not available for this card");
      const {requestId,...request}=args;
      if(requestId!==undefined && (typeof requestId!=="string" || !/^[A-Za-z0-9_-]{1,64}$/.test(requestId)))return fail("invalid_args","Invalid map request id");
      const resource = await (requestId===undefined ? ctx.mapResource(args) : ctx.mapResource(request,requestId as string));
      return { value: { contentType: resource.contentType, attribution: resource.attribution, size: resource.bytes.byteLength }, buffers: [resource.bytes] };
    }
    case "core:backend:call": {
      // Upstream's form names a declared route; without one it is this host's chart read ({ path, params }) below.
      if (!("route" in args)) return chartRead(ctx, args);
      const { route, args: routeArgs } = args;
      if (typeof route !== "string" || !ctx.routes?.includes(route)) return fail("out_of_scope", "the widget does not declare this route");
      if (typeof routeArgs !== "object" || routeArgs === null || Array.isArray(routeArgs)) return fail("invalid_args", "args must be an object");
      if (route !== "map-resource") return fail("unavailable", `this host does not answer the route ${route}`);
      const request: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(routeArgs)) {
        if (!MAP_ROUTE_ARGS.has(key)) return fail("invalid_args", `unknown argument ${key}`);
        if (key !== "endpoint" && key !== "kind") request[key] = value;
      }
      if (!ctx.mapResource) return fail("unavailable", "Map resources are not available for this card");
      const resource = await ctx.mapResource(request);
      return { value: { contentType: resource.contentType, attribution: resource.attribution, size: resource.bytes.byteLength }, buffers: [resource.bytes] };
    }
    case "core:map:cancel": {
      if(Object.keys(args).some(k=>k!=="requestId") || typeof args.requestId!=="string" || !/^[A-Za-z0-9_-]{1,64}$/.test(args.requestId))return fail("invalid_args","Invalid map request id");
      if(!ctx.cancelMapResource)return fail("unavailable","Map resources are not available for this card");
      return {value:{canceled:ctx.cancelMapResource(args.requestId)}};
    }
    case "core:asset:read": {
      const path = args.path;
      if (typeof path !== "string" || !path.startsWith("assets/") || !isSafePath(path))
        return fail("invalid_args", "path names a file under assets/");
      const bytes = await loadAsset(ctx.plugin, path).catch((err: unknown) => {
        throw err instanceof BundleIntegrityError
          ? new CommandError("out_of_scope", `${path} is not a file of this version under assets/`)
          : err;
      });
      return { value: { path, size: bytes.byteLength }, buffers: [bytes] };
    }
    case "core:ui:notify": {
      const { level, text } = args;
      if (!(NOTIFY_LEVELS as readonly unknown[]).includes(level)) fail("invalid_args", `level is one of ${NOTIFY_LEVELS.join(", ")}`);
      if (typeof text !== "string" || text.length > MAX_NOTIFY_LENGTH)
        fail("invalid_args", `text is a string of at most ${MAX_NOTIFY_LENGTH} characters`);
      if (!ctx.notifyLimiter.take()) fail("rate_limited", "too many notifications");
      ctx.notify(level as NotifyLevel, text as string, ctx.plugin.name);
      return { value: {} };
    }
    case "core:ui:open-link": {
      const url = linkOf(args.url);
      // Not awaited (as upstream): the user may take longer to answer than the command may wait.
      void confirm(`Open this link?\n\n${url}`, {
        title: `${ctx.plugin.name} wants to open a link`,
        kind: "info",
        okLabel: "Open",
        cancelLabel: "Cancel",
      })
        .then((ok) => (ok ? openUrl(url) : undefined))
        .catch((err: unknown) => logError(`plugin ${ctx.plugin.id} open-link failed: ${err}`));
      return { value: {} };
    }
    case "core:clipboard:write": {
      const { text } = args;
      if (typeof text !== "string") return fail("invalid_args", "text is a string");
      if (new TextEncoder().encode(text).byteLength > MAX_CLIPBOARD_BYTES) fail("too_large", "at most 1 MiB");
      await navigator.clipboard.writeText(text).catch(() => fail("unavailable", "the clipboard refused the write"));
      return { value: {} };
    }
    case "core:download:save": {
      const [bytes] = buffers;
      if (!(bytes instanceof ArrayBuffer)) return fail("invalid_args", "the file is the first buffer");
      if (bytes.byteLength > MAX_EXPORT_BYTES) fail("too_large", "at most 25 MiB");
      const filename = cleanFilename(args.filename);
      // shortcut: a name without an extension is offered as .bin; derive it from `mime` if users hit that.
      const extension = /\.([A-Za-z0-9]{1,16})$/.exec(filename)?.[1] ?? "bin";
      // Not awaited (as upstream): the save dialog waits on the user.
      void saveBinaryFile(filename, ctx.plugin.name, new Uint8Array(bytes), extension).catch((err: unknown) =>
        logError(`plugin ${ctx.plugin.id} download failed: ${err}`),
      );
      return { value: {} };
    }
  }
  return fail("unavailable", `${name} is not available`);
}

/**
 * Carries out one command from a plugin module. Order: a command this host does not implement is `unavailable`
 * (granted or not); one the manifest does not grant is `not_granted`; then the command checks its arguments.
 * Only CommandError leaves here, so a refused call never ends the card.
 */
export async function dispatchCommand(ctx: CommandContext, name: string, msg: unknown, buffers: ArrayBuffer[] = []): Promise<Result> {
  const needed = Object.hasOwn(IMPLEMENTED, name) ? IMPLEMENTED[name] : undefined;
  if (!needed) throw new CommandError("unavailable", `${name} is not available`);
  if (needed !== "core:default" && !ctx.permissions.includes(needed))
    throw new CommandError("not_granted", `${name} needs the permission ${needed}`);
  const args = (typeof msg === "object" && msg !== null ? msg : {}) as Record<string, unknown>;
  try {
    return await run(ctx, name, args, buffers);
  } catch (err) {
    if (err instanceof CommandError) throw err;
    void logError(`plugin ${ctx.plugin.id} command ${name} failed: ${err}`);
    throw new CommandError("unavailable", `${name} failed`);
  }
}
