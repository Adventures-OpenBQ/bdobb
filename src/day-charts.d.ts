// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
declare module "virtual:bdobb-day-charts" {
  export function load(): Promise<{entry: string; css: string}>;
}

declare module "virtual:bdobb-live-charts" {
  export function load(): Promise<{entry: string; css: string}>;
}
