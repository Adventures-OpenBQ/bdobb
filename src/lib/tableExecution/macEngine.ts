// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { isTauri } from '@tauri-apps/api/core';

// Device-local only. Never serialize this preference into a dashboard or synced settings.
const key = 'bdobb.mac.tableEngine';
export type MacEngine = 'typescript' | 'polars';

export function hasMacEngineChoice() {
  return import.meta.env.VITE_TABLE_ENGINE === 'polars' &&
    import.meta.env.VITE_NATIVE_ROWS === '1' &&
    (import.meta.env.TAURI_ENV_PLATFORM === 'darwin' || import.meta.env.TAURI_ENV_PLATFORM === 'macos') && isTauri();
}

export function readMacEngine(): MacEngine {
  try {
    if (!hasMacEngineChoice()) return 'typescript';
    const saved = localStorage.getItem(key);
    if (saved === null || saved === 'polars') return 'polars';
  } catch {
    // Storage can be unavailable at launch. Keep dashboards usable.
  }
  return 'typescript';
}

export function saveMacEngine(engine: MacEngine) {
  if (!hasMacEngineChoice()) throw Error('Table engine selection is unavailable.');
  localStorage.setItem(key, engine);
}
