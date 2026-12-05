// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readConfig } from "./config.mjs";
import { tableRoute, validSsrmRoutes } from "./policy.mjs";

// The stack's SSRM route list, vendored by scripts/gateway-vendor.mjs next to policy.mjs.
const here = dirname(fileURLToPath(import.meta.url));
const routes = JSON.parse(readFileSync(join(here, "ssrm-routes.vendored.json"), "utf8"));

const env = {
  APP_ORIGIN: "https://app.example.com/", AUTH_SECRET: "x".repeat(32),
  AUTH_GITHUB_ID: "id", AUTH_GITHUB_SECRET: "secret", SESSION_EPOCH: "1",
  SSRM_ROUTES_JSON: JSON.stringify(routes),
};

test("the vendored SSRM route list is 40 valid routes the web config accepts", () => {
  assert.equal(routes.length, 40);
  assert.ok(validSsrmRoutes(routes));
  assert.deepEqual(readConfig(env).ssrmRoutes, routes);
});

test("the web preview admits exactly the vendored SSRM POSTs", () => {
  const config = { ssrmRoutes: routes };
  for (const path of routes) {
    assert.ok(tableRoute(new URL(path, "https://example.com"), "POST", config), path);
  }
  assert.equal(tableRoute(new URL("/api/api/v1/not/listed/ssrm", "https://example.com"), "POST", config), null);
});

test("an unset SSRM_ROUTES_JSON admits the vendored list; a set one still wins", () => {
  const unset = { ...env };
  delete unset.SSRM_ROUTES_JSON;
  assert.deepEqual(readConfig(unset).ssrmRoutes, routes);
  assert.deepEqual(readConfig({ ...env, SSRM_ROUTES_JSON: "[]" }).ssrmRoutes, []);
});

test("the paired stack's default SSRM contract admits current paths and refuses retired paths", () => {
  const unset = { ...env };
  delete unset.SSRM_ROUTES_JSON;
  const config = readConfig(unset);
  const expected = [
    ["/api/api/v1/commodity/petroleum_status_report/ssrm", true],
    ["/api/api/v1/economy/shipping/chokepoint_volume/ssrm", true],
    ["/api/api/v1/fixedincome/corporate/bond_prices/ssrm", true],
    ["/api/api/v1/eia/petroleum_status_report/ssrm", false],
    ["/api/api/v1/imf/chokepoint_volume/ssrm", false],
    ["/api/api/v1/finra/fixedincome/bond_prices/ssrm", false],
    ["/api/api/v1/tmx/fixedincome/prices/ssrm", false],
  ];
  const actual = expected.map(([path]) => [
    path,
    Boolean(tableRoute(new URL(path, "https://example.com"), "POST", config)),
  ]);
  assert.deepEqual(actual, expected);
  for (const provider of ["finra", "tmx"]) {
    const url = new URL("/api/api/v1/fixedincome/corporate/bond_prices/ssrm", "https://example.com");
    url.searchParams.set("provider", provider);
    assert.ok(tableRoute(url, "POST", config), provider);
  }
});
