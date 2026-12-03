// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { fetch as appFetch } from "@tauri-apps/plugin-http";
import { applyAuthQuery, authHeaders } from "../dataClient";
import { isRecord } from "../isRecord";
import { withRequestSlot } from "../requestQueue";
import type { BackendConfig } from "../types";
import { CommandError } from "./protocol";

// Reference fixtures: largest declared resource 40,682 B, largest inline file
// response 33,222 B. Leave room for real tiles, within the host's 25 MiB buffer cap.
export const MAX_MAP_RESOURCE_BYTES = 8 * 1024 * 1024;
export const MAP_RESOURCE_TIMEOUT_MS = 8000;
const MAX_SOURCES = 32;
const MAX_CONCURRENT = 8;
const MAX_ZOOM = 22;
const KINDS = ["raster-tiles", "raster-dem", "geojson", "image"];
const SENSITIVE = /^(?:\.(?:env|git)(?:\..*)?|(?:keys?|api[-_]?keys?|credentials?|auth|oauth|authorization|login|logout|settings|config|configuration|state|admin|key-maint|secrets?|tokens?|sessions?|backends|widgets|apps|openapi)(?:\.(?:json|ya?ml|toml|env))?)$/i;
const SECRET_QUERY = /^(?:key|apikey|xapikey|accesskey|subscriptionkey|apitoken|accesstoken|token|clientsecret|secret|password|authorization|credentials?)$/i;
function refuse(message = "Map resource is outside this card's declarations"): never {
  throw new CommandError("out_of_scope", message);
}
const canceled = () => new CommandError("unavailable", "Map resource request was canceled");
const hasControl = (text: string) => [...text].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);

export type MapResource = { contentType: string; attribution: string; bytes: ArrayBuffer };
type Fetch = (url: string, init: RequestInit & { maxRedirections?: number; connectTimeout?: number }) => Promise<Response>;
export type MapResourceContext = { widgetData: unknown; backend: BackendConfig; fetchImpl?: Fetch };

function checkedPath(path: string) {
  let decoded = path;
  for (let i = 0; i < 8; i++) {
    if (decoded.includes("\\") || hasControl(decoded) || /%2f|%5c/i.test(decoded)) refuse();
    if (decoded.split("/").some(p => p === "." || p === ".." || SENSITIVE.test(p))) refuse();
    let next: string;
    try { next = decodeURIComponent(decoded); } catch { return refuse(); }
    if (next === decoded) return;
    decoded = next;
  }
  refuse();
}

/** Resolve an id and bounded tile coordinates, never a caller-provided URL. */
export function resolveMapResource(widgetData: unknown, baseUrl: string, request: unknown) {
  if (!isRecord(request) || Object.keys(request).some(k => !["id", "z", "x", "y"].includes(k)) || typeof request.id !== "string" || !request.id || request.id.length > 128)
    throw new CommandError("invalid_args", "Map resource requests name an id and optional tile coordinates");
  const sources = isRecord(widgetData) && isRecord(widgetData.map) ? widgetData.map.sources : undefined;
  if (!Array.isArray(sources) || sources.length > MAX_SOURCES) refuse();
  const ids = new Set<string>();
  for (const source of sources) {
    if (!isRecord(source) || typeof source.id !== "string" || !source.id || ids.has(source.id)) refuse();
    ids.add(source.id);
  }
  const source = sources.find(s => s.id === request.id) as Record<string, unknown> | undefined;
  if (!source || typeof source.kind !== "string" || !KINDS.includes(source.kind) || typeof source.endpoint !== "string" || !source.endpoint || source.endpoint.length > 2048) refuse();
  let endpoint = source.endpoint as string;
  if (endpoint.startsWith("//") || endpoint.includes("#") || endpoint.includes("\\") || hasControl(endpoint)) refuse();
  checkedPath(endpoint.split(/[?#]/)[0]);
  const tiled = source.kind === "raster-tiles" || source.kind === "raster-dem";
  if (tiled) {
    const { z, x, y } = request;
    const min = source.minzoom ?? 0, max = source.maxzoom ?? MAX_ZOOM;
    if (typeof min !== "number" || typeof max !== "number" || !Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max > MAX_ZOOM || min > max ||
      typeof z !== "number" || !Number.isInteger(z) || z < min || z > max ||
      typeof x !== "number" || !Number.isInteger(x) || x < 0 || x >= 2 ** z ||
      typeof y !== "number" || !Number.isInteger(y) || y < 0 || y >= 2 ** z) refuse("Invalid map tile coordinates");
    for (const [key, value] of Object.entries({ z, x, y })) {
      if (!endpoint.includes(`{${key}}`)) refuse();
      endpoint = endpoint.replaceAll(`{${key}}`, String(value));
    }
  } else if (["z", "x", "y"].some(k => k in request)) refuse();
  if (/[{}]/.test(endpoint)) refuse();
  let base: URL, url: URL;
  try {
    base = new URL(baseUrl.replace(/\/+$/, "") + "/");
    url = /^[a-z][a-z\d+.-]*:/i.test(endpoint) ? new URL(endpoint) : new URL(endpoint.replace(/^\/+/, ""), base);
  } catch { return refuse(); }
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password || base.search || base.hash || url.username || url.password || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) refuse();
  checkedPath(url.pathname);
  for (const key of url.searchParams.keys()) {
    let decoded = key;
    for (let i = 0; i < 8 && decoded.includes("%"); i++) { try { decoded = decodeURIComponent(decoded); } catch { return refuse(); } }
    if (SECRET_QUERY.test(decoded.replace(/[-_]/g, ""))) refuse();
  }
  const attribution = source.attribution ?? "";
  if (typeof attribution !== "string" || attribution.length > 2048 || hasControl(attribution)) refuse();
  return { url, kind: source.kind as string, attribution };
}

function contains(bytes: Uint8Array, text: string) {
  const needle = new TextEncoder().encode(text);
  if (!needle.length || needle.length > bytes.length) return false;
  // Linear matching also bounds work on repetitive response/credential prefixes.
  const prefix = new Uint32Array(needle.length);
  for (let i = 1, matched = 0; i < needle.length; i++) {
    while (matched && needle[i] !== needle[matched]) matched = prefix[matched - 1];
    if (needle[i] === needle[matched]) matched++;
    prefix[i] = matched;
  }
  for (let i = 0, matched = 0; i < bytes.length; i++) {
    while (matched && bytes[i] !== needle[matched]) matched = prefix[matched - 1];
    if (bytes[i] === needle[matched]) matched++;
    if (matched === needle.length) return true;
  }
  return false;
}

/** Credentials are applied here in the host, after scope validation. */
export async function fetchMapResource(context: MapResourceContext, request: unknown, signal?: AbortSignal): Promise<MapResource> {
  // Capture the auth used by THIS request, including its response tripwire.
  const backend = { ...context.backend };
  const resource = resolveMapResource(context.widgetData, backend.baseUrl, request);
  if (signal?.aborted) throw canceled();
  const controller = new AbortController();
  let timedOut = false;
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  let rejectStop!: (error: CommandError) => void;
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const onAbort = () => rejectStop(timedOut ? new CommandError("timeout", "Map resource request timed out") : canceled());
  controller.signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, MAP_RESOURCE_TIMEOUT_MS);
  const work = () => withRequestSlot(resource.url.href, controller.signal, async (): Promise<MapResource> => {
    const url = applyAuthQuery(new URL(resource.url), backend);
    const response = await (context.fetchImpl ?? appFetch)(url.href, {
      method: "GET", headers: authHeaders(backend), signal: controller.signal,
      redirect: "error", maxRedirections: 0, connectTimeout: MAP_RESOURCE_TIMEOUT_MS,
    });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      if (controller.signal.aborted) throw canceled();
      if (response.redirected || (response.url && response.url !== url.href)) refuse("Map resource redirects are not allowed");
      if (!response.ok) throw new CommandError("unavailable", `Map resource request failed (HTTP ${response.status})`);
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      const allowed = resource.kind === "geojson" ? ["application/json", "application/geo+json"] : resource.kind === "raster-dem" ? ["image/png"] : ["image/png", "image/jpeg", "image/webp"];
      if (!allowed.includes(contentType)) throw new CommandError("unavailable", "Unsupported map resource content type");
      const declared = response.headers.get("content-length");
      if (declared !== null && Number(declared) > MAX_MAP_RESOURCE_BYTES) throw new CommandError("too_large", "Map resource exceeds 8 MiB");
      reader = response.body?.getReader();
      if (!reader) throw new CommandError("unavailable", "Map resource is empty");
      const chunks: Uint8Array[] = []; let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) throw canceled();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_MAP_RESOURCE_BYTES) throw new CommandError("too_large", "Map resource exceeds 8 MiB");
        chunks.push(value);
      }
      if (!length) throw new CommandError("unavailable", "Map resource is empty");
      const bytes = new Uint8Array(length); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const credential = backend.headerValue;
      if (credential && (contains(bytes, credential) || contains(bytes, encodeURIComponent(credential))))
        throw new CommandError("unavailable", "Map resource response was refused");
      if (resource.kind === "geojson") {
        let doc: unknown;
        try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
        catch { throw new CommandError("unavailable", "Invalid GeoJSON map resource"); }
        const shape = isRecord(doc) && (
          (doc.type === "FeatureCollection" && Array.isArray(doc.features)) ||
          (doc.type === "Feature" && (doc.geometry === null || isRecord(doc.geometry))) ||
          (doc.type === "GeometryCollection" && Array.isArray(doc.geometries)) ||
          (typeof doc.type === "string" && ["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"].includes(doc.type) && Array.isArray(doc.coordinates))
        );
        if (!shape) throw new CommandError("unavailable", "Invalid GeoJSON map resource");
      }
      if (controller.signal.aborted) throw canceled();
      return { contentType, attribution: resource.attribution, bytes: bytes.buffer };
    } finally {
      if (reader) void reader.cancel().catch(() => {});
      else void response.body?.cancel().catch(() => {});
    }
  });
  try { return await Promise.race([work(), stopped]); }
  catch (error) { if (error instanceof CommandError) throw error; throw new CommandError("unavailable", "Map resource request failed"); }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); controller.signal.removeEventListener("abort", onAbort); }
}

/** One instance per card/input generation; disposal prevents late responses. */
export class MapResourceClient {
  private active = 0;
  private readonly controller = new AbortController();
  private readonly requests = new Map<string, AbortController>();
  constructor(private readonly context: MapResourceContext) {}
  cancel(requestId: string) { const job=this.requests.get(requestId);job?.abort();return !!job; }
  async fetch(request: unknown, requestId?: string): Promise<MapResource> {
    if (this.controller.signal.aborted) throw canceled();
    if (this.active >= MAX_CONCURRENT) throw new CommandError("rate_limited", "Too many map resource requests");
    if(requestId!==undefined && (!/^[A-Za-z0-9_-]{1,64}$/.test(requestId) || this.requests.has(requestId)))throw new CommandError("invalid_args","Invalid or duplicate map request id");
    const job=new AbortController(),stop=()=>job.abort();
    this.controller.signal.addEventListener("abort",stop,{once:true});
    if(requestId)this.requests.set(requestId,job);
    this.active++;
    try { return await fetchMapResource(this.context, request, job.signal); }
    finally { this.active--;this.controller.signal.removeEventListener("abort",stop);if(requestId)this.requests.delete(requestId); }
  }
  dispose() { this.controller.abort(); }
}
