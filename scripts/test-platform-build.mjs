// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "vite";

for (const [platform, mode, host] of [
  ["ios", "production", true],
  ["android", "production", false],
  ["macos", "production", true],
  [undefined, "browser", false],
]) {
  test(`compiled plugin platform for ${platform ?? mode}`, async (t) => {
    const previous = process.env.TAURI_ENV_PLATFORM;
    t.after(() => {
      if (previous === undefined) delete process.env.TAURI_ENV_PLATFORM;
      else process.env.TAURI_ENV_PLATFORM = previous;
    });
    if (platform === undefined) delete process.env.TAURI_ENV_PLATFORM;
    else process.env.TAURI_ENV_PLATFORM = platform;

    const entry = "virtual:platform-check";
    const result = await build({
      mode,
      logLevel: "error",
      plugins: [{
        name: "platform-check",
        resolveId(id) { if (id === entry) return "\0" + id; },
        load(id) {
          if (id === "\0" + entry) return `
            export { isPluginHostPlatform } from "/src/lib/plugins/platform.ts";
            export const target = import.meta.env.TAURI_ENV_PLATFORM;`;
        },
      }],
      build: { write: false, rollupOptions: { input: entry }, lib: { entry, formats: ["iife"], name: "probe" } },
    });
    const chunk = result[0].output.find((item) => item.type === "chunk" && item.isEntry);
    const probe = runInNewContext(chunk.code + "\nprobe", { isTauri: true });
    assert.equal(probe.target, platform);
    assert.equal(probe.isPluginHostPlatform(), host);
  });
}
