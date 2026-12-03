// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it, vi } from "vitest";
const native = vi.hoisted(() => ({ on: true }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => native.on }));
import { isPluginHostPlatform } from "./platform";
afterEach(() => { native.on = true; vi.unstubAllEnvs(); });
describe("packaged extension platforms", () => {
  it.each(["ios", "macos", "windows", "linux"])("allows the packaged %s scheme", platform => {
    vi.stubEnv("TAURI_ENV_PLATFORM", platform);
    expect(isPluginHostPlatform()).toBe(true);
  });
  it("does not enable an unimplemented Android scheme", () => {
    vi.stubEnv("TAURI_ENV_PLATFORM", "android");
    expect(isPluginHostPlatform()).toBe(false);
  });
  it("does not enable native packages in a browser", () => {
    vi.stubEnv("TAURI_ENV_PLATFORM", "ios"); native.on = false;
    expect(isPluginHostPlatform()).toBe(false);
  });
});
