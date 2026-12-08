// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";

/** The install UI (folder/ZIP pickers, removal): packaged desktop and iOS apps, which register the sandboxed plugin frame scheme. */
export function canInstallPlugins(): boolean {
  const platform = import.meta.env.TAURI_ENV_PLATFORM;
  return isTauri() && platform !== "android";
}

/** Whether cards may render plugin widgets: those apps, or the web build when its server announced a plugin shell. */
export function canRunPlugins(): boolean {
  return canInstallPlugins() || window.__bdobbPlugins === true;
}

/** The packaged apps, under the name main's callers use. */
export function isPluginHostPlatform(): boolean { return canInstallPlugins(); }
