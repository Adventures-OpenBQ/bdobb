// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { MAX_PACKAGE_BYTES, unpackPlugin } from "./archive";

const bytes = (text: string) => Uint8Array.from(strToU8(text));

describe("optional extension ZIP", () => {
  it("preserves root and nested file bytes", () => {
    const content = { "plugin.json": bytes("{}"), "assets/chart.js": bytes("export default {}") };
    expect(Object.fromEntries(unpackPlugin(zipSync(content)))).toEqual(content);
  });
  it("requires a root manifest and plain relative paths", () => {
    expect(() => unpackPlugin(zipSync({ "nested/plugin.json": bytes("{}") }))).toThrow(/at its root/);
    expect(() => unpackPlugin(zipSync({ "../entry.js": bytes("") }))).toThrow(/path/);
  });
});

it("rejects a small compressed archive whose expanded content exceeds the package limit", () => {
  const compressed = zipSync({ "plugin.json": bytes("{}"), "bomb.bin": new Uint8Array(MAX_PACKAGE_BYTES + 1) });
  expect(compressed.length).toBeLessThan(MAX_PACKAGE_BYTES);
  expect(() => unpackPlugin(compressed)).toThrow(/expanded plugin ZIP size/);
});
