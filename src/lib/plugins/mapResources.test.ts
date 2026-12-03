// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, test, vi } from "vitest";
import type { BackendConfig } from "../types";
import { fetchMapResource, MapResourceClient, MAX_MAP_RESOURCE_BYTES, MAP_RESOURCE_TIMEOUT_MS, resolveMapResource } from "./mapResources";

const backend = { id: "b", name: "Reference", baseUrl: "https://backend.example/ref", authLocation: "header", validateWidgets: true, headerName: "Authorization", headerValue: "qa-sentinel-not-real" } as BackendConfig;
const data = { map: { sources: [
  { id: "tiles", kind: "raster-tiles", endpoint: "maps/tiles/{z}/{x}/{y}.png", minzoom: 0, maxzoom: 8, attribution: "Synthetic" },
  { id: "regions", kind: "geojson", endpoint: "maps/regions.geojson", attribution: "Synthetic regions" },
] } };
const fake = () => vi.fn().mockResolvedValue(new Response('{"type":"FeatureCollection","features":[]}', { headers: { "Content-Type": "application/geo+json" } }));
afterEach(() => vi.useRealTimers());

describe("declared map resources", () => {
  test("resolves only an identified declaration under the complete backend prefix", () => {
    expect(resolveMapResource(data, backend.baseUrl, { id: "tiles", z: 2, x: 1, y: 3 }).url.href).toBe("https://backend.example/ref/maps/tiles/2/1/3.png");
    expect(resolveMapResource(data, backend.baseUrl, { id: "regions" }).attribution).toBe("Synthetic regions");
  });
  test("rejects unknown ids, supplied URLs, extra arguments and tile coordinates on non-tiles", () => {
    for (const request of [{ id: "missing" }, { id: "regions", url: "https://other.example/x" }, { id: "regions", x: 0 }, { id: "tiles", z: 2, x: 4, y: 0 }, { id: "tiles", z: 9, x: 0, y: 0 }, { id: "tiles", z: 1.5, x: 0, y: 0 }, { id: "tiles", z: -1, x: 0, y: 0 }])
      expect(() => resolveMapResource(data, backend.baseUrl, request)).toThrow();
  });
  test.each(["../state", "maps/../keys", "maps/%2e%2e/admin", "maps/%252e%252e/settings", "maps%2fkeys", "maps\\keys", "https://other.example/maps.png", "//other.example/a", "https://backend.example/state", "maps/a?api_key=hidden", "maps/a?access_token=hidden", "maps/a#fragment", "keys/status", "api/v1/credentials", "backends.json", ".env.local", "config.yaml", "api/v1/sessions", "maps/a\u0000.png"])("refuses unsafe declaration %s", endpoint => {
    expect(() => resolveMapResource({ map: { sources: [{ id: "r", kind: "image", endpoint }] } }, backend.baseUrl, { id: "r" })).toThrow();
  });
  test("refuses duplicate identities and excessive declarations", () => {
    expect(() => resolveMapResource({ map: { sources: [data.map.sources[1], data.map.sources[1]] } }, backend.baseUrl, { id: "regions" })).toThrow();
    expect(() => resolveMapResource({ map: { sources: Array.from({ length: 33 }, (_, i) => ({ ...data.map.sources[1], id: String(i) })) } }, backend.baseUrl, { id: "0" })).toThrow();
  });
  test("requires a string resource kind", () => {
    expect(() => resolveMapResource({ map: { sources: [{ id: "r", kind: ["geojson"], endpoint: "maps/r.geojson" }] } }, backend.baseUrl, { id: "r" })).toThrow();
  });
});

describe("host-only resource transport", () => {
  test("applies host authentication with redirects disabled and returns no URL or headers", async () => {
    const fetchImpl = fake();
    const result = await fetchMapResource({ backend, widgetData: data, fetchImpl }, { id: "regions" });
    expect(fetchImpl).toHaveBeenCalledWith("https://backend.example/ref/maps/regions.geojson", expect.objectContaining({ method: "GET", headers: { Authorization: backend.headerValue }, redirect: "error", maxRedirections: 0 }));
    expect(result).toMatchObject({ contentType: "application/geo+json", attribution: "Synthetic regions" });
    expect(result.bytes.byteLength).toBeGreaterThan(0);
    expect(result).not.toHaveProperty("url"); expect(result).not.toHaveProperty("headers");
  });
  test("places query authentication in the host request only", async () => {
    const fetchImpl = fake();
    const result = await fetchMapResource({ backend: { ...backend, authLocation: "query", headerName: "api_token" }, widgetData: data, fetchImpl }, { id: "regions" });
    expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get("api_token")).toBe(backend.headerValue);
    expect(JSON.stringify(result)).not.toContain(backend.headerValue!);
  });
  test("refuses redirects before exposing their body", async () => {
    const response = new Response("untrusted", { headers: { "Content-Type": "application/geo+json" } });
    Object.defineProperty(response, "url", { value: "https://other.example/leak" });
    await expect(fetchMapResource({ backend, widgetData: data, fetchImpl: vi.fn().mockResolvedValue(response) }, { id: "regions" })).rejects.toMatchObject({ code: "out_of_scope" });
  });
  test.each([403, 200])("closes an unconsumed refused response (%s)", async status => {
    const response = new Response("untrusted response", { status, headers: { "Content-Type": "text/html" } });
    const cancel = vi.spyOn(response.body!, "cancel");
    await expect(fetchMapResource({ backend, widgetData: data, fetchImpl: vi.fn().mockResolvedValue(response) }, { id: "regions" })).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });
  test("rejects declared and streamed oversized bodies", async () => {
    for (const response of [new Response("small", { headers: { "Content-Length": String(MAX_MAP_RESOURCE_BYTES + 1), "Content-Type": "application/geo+json" } }), new Response(new Uint8Array(MAX_MAP_RESOURCE_BYTES + 1), { headers: { "Content-Type": "application/geo+json" } })])
      await expect(fetchMapResource({ backend, widgetData: data, fetchImpl: vi.fn().mockResolvedValue(response) }, { id: "regions" })).rejects.toMatchObject({ code: "too_large" });
  });
  test("does not expose credential-bearing response bytes or transport error messages", async () => {
    for (const fetchImpl of [vi.fn().mockResolvedValue(new Response(backend.headerValue, { headers: { "Content-Type": "application/geo+json" } })), vi.fn().mockRejectedValue(new Error("private " + backend.headerValue))]) {
      const error = await fetchMapResource({ backend, widgetData: data, fetchImpl }, { id: "regions" }).catch(e => e);
      expect(error.code).toBe("unavailable"); expect(error.message).not.toContain(backend.headerValue!);
    }
  });
  test("a credential edit during transport cannot expose the request's original credential", async () => {
    const mutable = { ...backend };
    let finish!: () => void;
    const body = JSON.stringify({ type: "FeatureCollection", features: [], note: backend.headerValue });
    const fetchImpl = vi.fn().mockImplementation(() => new Promise<Response>(resolve => { finish = () => resolve(new Response(body, { headers: { "Content-Type": "application/geo+json" } })); }));
    const pending = fetchMapResource({ backend: mutable, widgetData: data, fetchImpl }, { id: "regions" });
    mutable.headerValue = "different-qa-sentinel";
    await Promise.resolve();
    finish();
    await expect(pending).rejects.toMatchObject({ code: "unavailable" });
  });
  test("a JSON error or configuration document is not a GeoJSON resource", async () => {
    const response = new Response('{"error":"internal configuration"}', { headers: { "Content-Type": "application/json" } });
    await expect(fetchMapResource({ backend, widgetData: data, fetchImpl: vi.fn().mockResolvedValue(response) }, { id: "regions" })).rejects.toMatchObject({ code: "unavailable" });
  });
  test("aborts before sending, and enforces a deadline even when transport ignores abort", async () => {
    const fetchImpl = fake(), controller = new AbortController(); controller.abort();
    await expect(fetchMapResource({ backend, widgetData: data, fetchImpl }, { id: "regions" }, controller.signal)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    vi.useFakeTimers();
    const pending = fetchMapResource({ backend, widgetData: data, fetchImpl: vi.fn().mockImplementation(() => new Promise(() => {})) }, { id: "regions" });
    const assertion = expect(pending).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(MAP_RESOURCE_TIMEOUT_MS + 1); await assertion;
  });
  test("bounds concurrent requests and discards responses after disposal", async () => {
    const fetchImpl = vi.fn().mockImplementation(() => new Promise(() => {}));
    const client = new MapResourceClient({ backend, widgetData: data, fetchImpl });
    const pending = Array.from({ length: 8 }, () => client.fetch({ id: "regions" }).catch(e => e));
    await expect(client.fetch({ id: "regions" })).rejects.toMatchObject({ code: "rate_limited" });
    client.dispose();
    for (const error of await Promise.all(pending)) expect(error.code).toBe("unavailable");
    await expect(client.fetch({ id: "regions" })).rejects.toThrow();
  });
  test("multiple map cards share the backend request budget", async () => {
    const fetchImpl = vi.fn().mockImplementation(() => new Promise(() => {}));
    const clients = [new MapResourceClient({ backend, widgetData: data, fetchImpl }), new MapResourceClient({ backend, widgetData: data, fetchImpl })];
    const pending = clients.flatMap(client => Array.from({ length: 4 }, () => client.fetch({ id: "regions" }).catch(e => e)));
    await Promise.resolve(); await Promise.resolve();
    try { expect(fetchImpl).toHaveBeenCalledTimes(4); }
    finally { clients.forEach(client => client.dispose()); await Promise.all(pending); }
  });
});

test("canceling obsolete tile jobs frees card and origin slots for a new view",async()=>{
 const signals:AbortSignal[]=[];
 const fetchImpl=vi.fn().mockImplementation((_url,init)=>{signals.push(init.signal);return new Promise(()=>{});});
 const client=new MapResourceClient({backend,widgetData:data,fetchImpl});
 const old=Array.from({length:8},(_,i)=>client.fetch({id:'regions'},'old-'+i).catch(e=>e));
 try {
  await Promise.resolve();
  for(let i=0;i<8;i++)expect(client.cancel('old-'+i)).toBe(true);
  await Promise.all(old);expect(signals.every(s=>s.aborted)).toBe(true);
  const fresh=client.fetch({id:'regions'},'new-view').catch(e=>e);
  await Promise.resolve();await Promise.resolve();
  expect(signals.at(-1)?.aborted).toBe(false);client.dispose();await fresh;
 } finally {client.dispose();await Promise.all(old);}
});
