// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { isRecord } from "./isRecord";
import { read, tableColumns, type Row, type TableColumn } from "./tableColumns";
import type { TableSpec } from "./types";

type Patches = Map<unknown, Row>;
export type LiveView = { rows: Row[]; columns: TableColumn[] };

function merge(patches: Patches, id: unknown, patch: Row) {
  const prior = patches.get(id);
  patches.set(id, prior ? { ...prior, ...patch } : patch);
}

/** One writer per subscription. React only receives immutable published views. */
export class LiveGrid {
  private index = new Map<unknown, number>();
  private pending: Patches = new Map();
  private duringFetch?: Patches;
  private view: LiveView = { rows: [], columns: [] };

  constructor(private id: string, private spec?: TableSpec) {}

  startSnapshot() {
    this.duringFetch = new Map();
  }

  finishSnapshot(rows?: Row[]) {
    const updates = this.duringFetch;
    this.duringFetch = undefined;
    if (!rows) return;
    this.index.clear();
    rows.forEach((row, position) => {
      const key = read(row, this.id);
      if (!this.index.has(key)) this.index.set(key, position);
    });
    this.view = { rows, columns: [] };
    // Reapply only the fields streamed after this request began. This also
    // covers ticks already displayed while the HTTP response was in flight.
    this.pending = updates ?? new Map();
    return this.flush(true);
  }

  enqueue(message: unknown) {
    const batch = Array.isArray(message) ? message : [message];
    if (!batch.every(isRecord)) return false;
    for (const row of batch) {
      const id = read(row, this.id);
      if (id === undefined) continue;
      merge(this.pending, id, row);
      if (this.duringFetch) merge(this.duringFetch, id, row);
    }
    return this.pending.size > 0;
  }

  flush(schemaChanged = false): LiveView | undefined {
    const current = this.view;
    let rows = current.rows;
    for (const [key, patch] of this.pending) {
      const pos = this.index.get(key);
      const old = pos === undefined ? undefined : rows[pos];
      const fields = Object.keys(patch);
      if (old && fields.every((field) => Object.is(read(old, field), patch[field]))) continue;
      if (rows === current.rows) rows = rows.slice();
      if (pos === undefined || !old) {
        this.index.set(key, rows.length);
        rows.push(patch);
        schemaChanged = true;
      } else {
        rows[pos] = { ...old, ...patch };
        if (fields.some((field) => !Object.hasOwn(old, field))) schemaChanged = true;
      }
    }
    this.pending.clear();
    if (!schemaChanged && rows === current.rows) return;
    this.view = { rows, columns: schemaChanged ? tableColumns(rows, this.spec) : current.columns };
    return this.view;
  }
}
