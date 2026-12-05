// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// No allow-same-origin: the frame's origin stays opaque and it has no storage.
export const FRAME_SANDBOX = "allow-scripts";

// Tauri serves custom schemes as http://<scheme>.localhost/ on Windows, <scheme>://localhost/ elsewhere.
export function pluginFrameSrc(): string {
  if (window.__bdobbPluginFrame) return window.__bdobbPluginFrame;
  return navigator.userAgent.includes("Windows") ? "http://bdobb-plugin.localhost/" : "bdobb-plugin://localhost/";
}
