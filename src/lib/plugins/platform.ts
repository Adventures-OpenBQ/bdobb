// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";

/** Plugins run only in the packaged desktop app: the bdobb-plugin: scheme exists nowhere else. */
export function isPluginHostPlatform(): boolean {
  const platform = import.meta.env.TAURI_ENV_PLATFORM;
  return isTauri() && platform !== "ios" && platform !== "android";
}
