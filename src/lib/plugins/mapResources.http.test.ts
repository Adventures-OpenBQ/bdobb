// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type RequestListener } from "node:http";
import { expect, test } from "vitest";
import { fetchMapResource } from "./mapResources";
import type { BackendConfig } from "../types";

async function listening(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, "localhost", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No fixture listener");
  return { url: `http://localhost:${address.port}`, close: async () => {
    const closed = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections(); await closed;
  } };
}

test("real HTTP resource reads stay authenticated and never follow a redirect to another listener", async () => {
  let forwarded = 0, authenticated = 0;
  const target = await listening((_request, response) => { forwarded++; response.end("should not run"); });
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9WQAAAAASUVORK5CYII=", "base64");
  const source = await listening((request, response) => {
    if (request.headers.authorization === "qa-resource-sentinel") authenticated++;
    if (request.url?.endsWith("redirect.geojson")) { response.writeHead(302, { Location: target.url + "/forbidden" }); response.end(); return; }
    if (request.url?.endsWith(".png")) { response.writeHead(200, { "Content-Type": "image/png" }); response.end(bytes); return; }
    response.writeHead(200, { "Content-Type": "application/geo+json" }); response.end('{"type":"FeatureCollection","features":[]}');
  });
  try {
    const backend = { id: "b", name: "Synthetic", baseUrl: source.url + "/ref", authLocation: "header", validateWidgets: true, headerName: "Authorization", headerValue: "qa-resource-sentinel" } as BackendConfig;
    for (const kind of ["geojson", "image", "raster-tiles", "raster-dem"]) {
      const tiled = kind.startsWith("raster-");
      const endpoint = kind === "geojson" ? "/maps/data.geojson" : tiled ? "maps/{z}/{x}/{y}.png" : "maps/image.png";
      const widgetData = { map: { sources: [{ id: "r", kind, endpoint }] } };
      const result = await fetchMapResource({ backend, widgetData, fetchImpl: globalThis.fetch }, { id: "r", ...(tiled ? { z: 0, x: 0, y: 0 } : {}) });
      expect(result.bytes.byteLength).toBeGreaterThan(0);
      expect(result).not.toHaveProperty("headers");
    }
    const widgetData = { map: { sources: [{ id: "r", kind: "geojson", endpoint: "maps/redirect.geojson" }] } };
    await expect(fetchMapResource({ backend, widgetData, fetchImpl: globalThis.fetch }, { id: "r" })).rejects.toThrow();
    expect(authenticated).toBe(5); expect(forwarded).toBe(0);
  } finally { await source.close(); await target.close(); }
});
