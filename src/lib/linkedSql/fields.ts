// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { DatasetColumn } from '../widgetData/types';

const system = ['_row_id', '_filtered', '_selected'];

// Arrow validation marks the schema field explicitly. Never extract names from
// engine messages, which may include SQL, private values or filesystem paths.
export class UnsupportedField extends Error {
  constructor(readonly field: string) {
    super(`Unsupported SQL value or type for field "${field}". Cast to a supported scalar type.`);
  }
}

export function safeIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z_][a-zA-Z0-9_ ]{0,127}$/.test(value);
}

export class SqlFieldError extends Error {
  constructor(readonly alias: string, readonly field: string) {
    super('SQL_FIELD');
  }
  repair() {
    return `Unsupported value or type in ${this.alias}.${this.field}. Cast to a supported scalar type.`;
  }
}

export function invalid(id: string): never {
  throw new UnsupportedField(id);
}

export function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\ud800-\udfff]/u.test(value);
}

export function namesFor(columns: DatasetColumn[], base: boolean) {
  const reserved = new Set<string>();
  for (const { id } of columns) {
    if (!validText(id) || !id || id.includes('\0')) invalid(id);
    if (reserved.has(id.toLowerCase())) throw new Error(`Duplicate SQL field "${id}"`);
    reserved.add(id.toLowerCase());
  }
  const names = new Map<string,string>();
  for (const { id } of columns) {
    let name = id;
    if (base && system.includes(id.toLowerCase())) {
      while (reserved.has(name.toLowerCase())) name = 'data_' + name;
      reserved.add(name.toLowerCase());
    }
    names.set(id, name);
  }
  return names;
}
