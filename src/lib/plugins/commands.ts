// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// The host commands a plugin module may invoke. Ported in part from upstream frontend/src/plugins/authority.ts
// and PluginWidget.tsx (Apache-2.0): the commands in IMPLEMENTED are carried out, every other name answers `unavailable`.
import { confirm } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { postWidgetQuery } from "../dataClient";
import type { BackendConfig, WidgetDef } from "../types";
import { logError } from "../logger";
import { saveBinaryFile } from "../saveTextFile";
import { LINK_PROTOCOLS, MAX_CLIPBOARD_BYTES, MAX_NOTIFY_LENGTH, MAX_QUERY_BODY_BYTES, NOTIFY_LEVELS, persistedBytes } from "./limits";
import type { InstalledPlugin } from "./manifest";
import { BundleIntegrityError, isSafePath, loadAsset } from "./packages";
import { CommandError, MAX_EXPORT_BYTES } from "./protocol";

export type NotifyLevel = (typeof NOTIFY_LEVELS)[number];

/** The host-owned live-stream relay behind core:backend:stream:*. It validates its own arguments and throws CommandError. */
export interface StreamRelay {
  open(args: { stream: unknown; params?: unknown }): Promise<{ id: string }>;
  send(args: { id: unknown; text: unknown }): void;
  close(args: { id: unknown }): void;
  dispose(): void;
}

export type CommandContext = {
  plugin: InstalledPlugin;
  backend?: BackendConfig;
  /** The card's widget (its widgets.json endpoint) and params: the request core:data:query posts to. */
  widget?: WidgetDef;
  params?: Record<string, string>;
  /** The widget's manifest permissions. */
  permissions: readonly string[];
  notifyLimiter: RateLimiter;
  /** core:data:query's allowance: upstream's server-call rate, per card. */
  queryLimiter: RateLimiter;
  notify(level: NotifyLevel, text: string, label: string): void;
  streams?: StreamRelay;
};

type Result = { value: unknown; buffers?: ArrayBuffer[] };

// The permission each implemented command needs (upstream COMMAND_PERMISSIONS, cut to what this host carries out).
const IMPLEMENTED: Record<string, string> = {
  "core:data:query": "core:data:query",
  "core:backend:stream:open": "core:backend:stream",
  "core:backend:stream:send": "core:backend:stream",
  "core:backend:stream:close": "core:backend:stream",
  "core:asset:read": "core:default",
  "core:ui:notify": "core:ui:notify",
  "core:ui:open-link": "core:ui:open-link",
  "core:clipboard:write": "core:clipboard:write",
  "core:download:save": "core:download:save",
};
// Permissions of upstream commands this host does not carry out; left out of `capabilities` so a module degrades.
// core:backend:call is upstream's call to a plugin's own bundled server, which this host has none of.
const UNIMPLEMENTED = ["core:dashboard:add-widget", "core:proxy:call", "core:backend:call", "core:presets"];

// Advertised only with core:backend:stream, so a module sees a stream exists only when it may open one.
const STREAM_CAPABILITIES = ["stream:chart-stream", "stream:study-series"];

/** The `capabilities` trait: the widget's permissions plus core:default, without commands this host cannot run. */
export function capabilitiesTrait(permissions: readonly string[]): string[] {
  const caps = [...new Set(["core:default", ...permissions])].filter((p) => !UNIMPLEMENTED.includes(p));
  if (permissions.includes("core:backend:stream")) caps.push(...STREAM_CAPABILITIES);
  return caps.sort();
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

/** The query parameters a chart may pass to ta_snapshot; the study-series stream accepts the same set. */
export const TA_SNAPSHOT_PARAMS: readonly string[] = ["symbol", "interval", "source", "macro", "indicators", "anchor", "start", "end", "provider", "basis", "session", "warmup"];

async function run(ctx: CommandContext, name: string, args: Record<string, unknown>, buffers: ArrayBuffer[]): Promise<Result> {
  switch (name) {
    case "core:backend:stream:open":
      if (!ctx.streams) return fail("unavailable", "Live streams are not available");
      return { value: await ctx.streams.open(args as { stream: unknown; params?: unknown }) };
    case "core:backend:stream:send":
      if (!ctx.streams) return fail("unavailable", "Live streams are not available");
      ctx.streams.send(args as { id: unknown; text: unknown });
      return { value: {} };
    case "core:backend:stream:close":
      if (!ctx.streams) return fail("unavailable", "Live streams are not available");
      ctx.streams.close(args as { id: unknown });
      return { value: {} };
    case "core:data:query": {
      // Upstream dataQueryRequest's checks, in its order; the card's params stay query values, so the body is msg.body.
      const { body } = args;
      if (typeof body !== "object" || body === null || Array.isArray(body)) return fail("invalid_args", "body is an object");
      if (persistedBytes(body) > MAX_QUERY_BODY_BYTES) fail("too_large", `body is limited to ${MAX_QUERY_BODY_BYTES / 1024} KiB`);
      const { backend, widget, params = {} } = ctx;
      if (!backend || !widget) return fail("unavailable", "the widget has no endpoint");
      if (widget.method !== "POST") fail("unavailable", "the widget's endpoint takes no body, because its method is not POST");
      const declared = Object.keys(body).find((key) => widget.params.some((p) => p.paramName === key));
      if (declared) fail("out_of_scope", `${declared} is a param of the widget, which the user sets`);
      if (!ctx.queryLimiter.take()) fail("rate_limited", "too many server calls");
      const value = await postWidgetQuery(backend, widget, params, body as Record<string, unknown>);
      // shortcut: a text answer is refused by its type, so a bare JSON string is too; check the content type if one is ever sent.
      if (typeof value === "string") fail("unavailable", "the endpoint's answer is not JSON");
      return { value };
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
