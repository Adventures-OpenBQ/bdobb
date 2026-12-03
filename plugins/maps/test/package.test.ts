// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve,join } from "node:path";
import { readManifest } from "../../../src/lib/plugins/manifest";
test("built package is accepted by the real host manifest validator and stays offline", async () => {
  const dir=resolve("plugins/maps/dist");
  const manifest=JSON.parse(await readFile(join(dir,'plugin.json'),'utf8'));
  expect(readManifest(manifest).ok).toBe(true);expect(manifest.csp).toBeUndefined();
  const entry=await readFile(join(dir,'entry.js'),'utf8');
  const worker=await readFile(join(dir,'assets/worker.cjs'),'utf8');
  expect(entry.length).toBeGreaterThan(100000);expect(worker.length).toBeGreaterThan(100000);
  expect(worker).not.toMatch(/\bimport\s+["'{*]/);
  expect(await readFile(join(dir,'entry.css'),'utf8')).toContain('.maplibregl-map');
  const notices=await readFile(join(dir,'THIRD_PARTY_NOTICES.txt'),'utf8');
  for(const name of ['MapLibre','@tmcw/togeojson','fflate','shpjs','proj4'])expect(notices).toContain(name);
});
