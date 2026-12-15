// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import type { Revision, LocalWorkerExecutor } from '../tableExecution/types';
import type { DatasetColumn, WidgetDataset } from '../widgetData/types';
import { runLocal, type SqlExecutor, type SqlPreview } from './executor';
import { type SqlDefinition } from './model';
import { checkSql } from './policy';
import type { SqlSnapshot } from './snapshot';
import { readSnapshot, snapshotBudget } from './transfer';
import { type Authority, onRevoke, requireAccess } from './trust';

const inputRepairs = {
  unavailable: 'unavailable. Restore the source and retry.',
  access: 'field access unavailable. Review access to hidden fields.',
  snapshot: 'snapshot unavailable. Restore a complete table.',
  schema: 'schema changed. Refresh the table.',
};
export class SqlInputError extends Error {
  constructor(readonly alias:string, readonly code:keyof typeof inputRepairs) {
    super(alias + ' ' + inputRepairs[code]);
  }
  repair() { return this.alias + ' ' + inputRepairs[this.code]; }
}

export type SqlCandidate = { dataset: WidgetDataset; isCurrent: () => boolean; dispose: () => void };
type Pin = {
  executor: LocalWorkerExecutor;
  revision: Revision;
  columns: DatasetColumn[];
  isCurrent: () => boolean;
};
let generation = 0;
function schema(columns: DatasetColumn[]) {
  return JSON.stringify(columns.map(c => [c.id, c.dtype, c.sqlInteger]));
}

export async function runPinned(definition: SqlDefinition, preview: SqlPreview, signal: AbortSignal,
  authority: () => Authority, current: () => boolean, pin: (id: string, alias: string) => Pin,
  executor?: SqlExecutor): Promise<SqlCandidate & { signal: AbortSignal }> {
  const { presentedAliases } = checkSql(definition);
  const access = authority();
  const token = requireAccess(access);
  const bindings = definition.sources.map(source => {
    if (!('sourceWidgetId' in source)) throw Error('Repair missing source');
    return { alias: source.alias, ...pin(source.sourceWidgetId, source.alias) };
  });
  const controller = new AbortController();
  const stop = onRevoke(access.dashboardId, (_, tokens) => { if (tokens.has(token)) controller.abort(); });
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const dispose = () => {
    stop();
    signal.removeEventListener('abort', abort);
    controller.abort();
  };
  function isCurrent() {
    try {
      return !controller.signal.aborted && !signal.aborted && current() &&
        bindings.every(b => b.isCurrent()) && requireAccess(authority()) === token;
    } catch { return false; }
  }
  function check() {
    if (!isCurrent()) throw new DOMException('Linked SQL inputs changed. Retry.', 'AbortError');
  }
  async function acquire() {
    check();
    const charge = snapshotBudget();
    const inputs = new Map<string, SqlSnapshot>();
    for (const b of bindings) {
      // Inspection may infer display dtypes or append calculated fields. Compare
      // the transfer to the registered input schema, then check its ACL coverage.
      const raw = await b.executor.inputSchema?.(controller.signal)
        .catch(() => { check(); throw new SqlInputError(b.alias,'schema'); });
      check();
      const columns = raw?.columns ?? b.columns;
      const authorized = new Set(b.columns.map(c => c.id));
      if (columns.some(c => !authorized.has(c.id))) throw new SqlInputError(b.alias,'access');
      const snapshot = await readSnapshot(b.executor, b.revision, presentedAliases.includes(b.alias), controller.signal, charge)
        .catch(error => {
          check();
          if (error instanceof Error && error.message === 'SQL_INPUT_BYTES') throw error;
          throw new SqlInputError(b.alias,'snapshot');
        });
      check();
      if (schema(snapshot.input.columns) !== schema(columns)) throw new SqlInputError(b.alias,'schema');
      inputs.set(b.alias, snapshot);
    }
    return { definition, inputs, preview, generation: ++generation };
  }
  try {
    check();
    const dataset = executor ? await executor.run(await acquire(), controller.signal)
      : await runLocal(acquire, controller.signal);
    check();
    if (!preview && (dataset.completeness.kind !== 'complete' || dataset.freshness.stale ||
      dataset.freshness.availability !== 'available')) throw Error('Incomplete SQL result');
    dataset.provenance = { ...dataset.provenance, sourceWidgetId: access.cardId };
    return { dataset, isCurrent, dispose, signal: controller.signal };
  } catch (error) { dispose(); throw error; }
}

export async function prepareSql(dashboardId: string, cardId: string, d: SqlDefinition, preview: SqlPreview, signal: AbortSignal): Promise<SqlCandidate> {
  const { tableExecutionStore } = await import('../../stores/tableExecutionStore');
  return tableExecutionStore.prepareSql(dashboardId, cardId, d, preview, signal);
}
