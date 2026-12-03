// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
declare module "shpjs" {
  export function parseShp(bytes:Uint8Array,projection?:string):unknown[];
  export function parseDbf(bytes:Uint8Array,encoding?:string):Record<string,unknown>[];
}
