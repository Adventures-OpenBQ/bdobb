// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const tauri = vi.hoisted(() => ({ on: false }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri.on }));

import { canInstallPlugins, canRunPlugins, isPluginHostPlatform } from "./platform";
import { pluginFrameSrc } from "./frame";

beforeEach(() => { tauri.on = false; });
afterEach(() => { vi.unstubAllEnvs(); delete window.__bdobbPlugins; delete window.__bdobbPluginFrame; });

describe("canRunPlugins", () => {
  test("is false off Tauri without the web signal", () => expect(canRunPlugins()).toBe(false));
  test("is true off Tauri when the web server set __bdobbPlugins", () => {
    window.__bdobbPlugins = true;
    expect(canRunPlugins()).toBe(true);
  });
  test("is true on Tauri, except Android", () => {
    tauri.on = true;
    expect(canRunPlugins()).toBe(true);
    vi.stubEnv("TAURI_ENV_PLATFORM", "android");
    expect(canRunPlugins()).toBe(false);
  });
});

describe("canInstallPlugins", () => {
  test("stays Tauri-only: the web signal does not show the install UI", () => {
    window.__bdobbPlugins = true;
    expect(canInstallPlugins()).toBe(false);
    tauri.on = true;
    expect(canInstallPlugins()).toBe(true);
    vi.stubEnv("TAURI_ENV_PLATFORM", "android");
    expect(canInstallPlugins()).toBe(false);
  });
});

describe("pluginFrameSrc", () => {
  test("is the shell the web server announced in the browser", () => {
    window.__bdobbPluginFrame = "https://x.test/plugin-shell";
    expect(pluginFrameSrc()).toBe("https://x.test/plugin-shell");
  });
  test("is the Tauri scheme otherwise", () => expect(pluginFrameSrc()).toMatch(/^bdobb-plugin:\/\/localhost\/$|^http:\/\/bdobb-plugin\.localhost\/$/));
});

describe("packaged extension platforms", () => {
  test.each(["ios", "macos", "windows", "linux"])("allows the packaged %s scheme", platform => {
    tauri.on = true;
    vi.stubEnv("TAURI_ENV_PLATFORM", platform);
    expect(isPluginHostPlatform()).toBe(true);
  });
  test("does not enable an unimplemented Android scheme", () => {
    tauri.on = true;
    vi.stubEnv("TAURI_ENV_PLATFORM", "android");
    expect(isPluginHostPlatform()).toBe(false);
  });
  test("does not enable native packages in a browser", () => {
    vi.stubEnv("TAURI_ENV_PLATFORM", "ios"); tauri.on = false;
    expect(isPluginHostPlatform()).toBe(false);
  });
});
