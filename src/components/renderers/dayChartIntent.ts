// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
export function validDayOrder(value: unknown, current: string[]): value is string {
  if (typeof value !== "string" || value.length !== current.join(",").length) return false;
  return JSON.stringify(value.split(",").sort()) === JSON.stringify([...current].sort());
}
