// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from "@tauri-apps/api/core";

/** Packaged desktop and iOS apps register the sandboxed plugin frame scheme. */
export function isPluginHostPlatform(): boolean {
  const platform = import.meta.env.TAURI_ENV_PLATFORM;
  return isTauri() && platform !== "android";
}
