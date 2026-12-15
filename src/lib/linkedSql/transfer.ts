// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { ResponseEnvelope, Revision, SubsetBatch, TableExecutor } from '../tableExecution/types';
import { appendSubset, beginSubset, commitSubset } from '../tableExecution/subsetTransfer';
import type { WidgetDataset } from '../widgetData/types';
import type { Membership, SqlSnapshot } from './snapshot';

function same(a: Revision, b: Revision) {
  return a.widgetId === b.widgetId && a.input === b.input && a.model === b.model && a.output === b.output;
}

function check(data: WidgetDataset) {
  if (data.completeness.kind !== 'complete') throw new Error('Complete SQL input required');
  const columns = new Set(data.columns.map(c => c.id));
  if (columns.size !== data.columns.length || columns.has('')) throw new Error('Invalid SQL column identity');
  const ids = new Set<string>();
  for (const { id } of data.rows) {
    if (!id || typeof id !== 'string' || ids.has(id)) throw new Error('Invalid SQL row identity');
    ids.add(id);
  }
}

function validate(snapshot: SqlSnapshot, revision: Revision, presented: boolean) {
  if (!same(snapshot.revision, revision)) throw new Error('SQL revision mismatch');
  check(snapshot.input);
  const { filtered, selected } = snapshot.flags;
  const count = snapshot.input.rows.length;
  if (!(filtered instanceof Uint8Array && selected instanceof Uint8Array) ||
      filtered.length !== count || selected.length !== count ||
      filtered.some((value,i) => value > 1 || selected[i] > value)) throw new Error('Invalid SQL masks');
  if (presented !== !!snapshot.presented) throw new Error('Unexpected SQL presentation');
  if (snapshot.presented) {
    check(snapshot.presented);
    const proof = snapshot.presented.provenance.presentation;
    if (proof?.scope !== 'presented' || !same(proof.revision,revision) || proof.rowCount !== snapshot.presented.rows.length) throw new Error('Invalid presented revision or count');
  }
  return snapshot;
}

export async function readSnapshot(e: TableExecutor, r: Revision, presented: boolean, s: AbortSignal): Promise<SqlSnapshot> {
  s.throwIfAborted();
  if (!e.sqlSnapshot) throw new Error('Authorized SQL snapshots unavailable');
  const revision = { ...r };
  const result = await e.sqlSnapshot({ ...revision }, presented, s);
  s.throwIfAborted();
  return validate(result, revision, presented);
}

export function* snapshotBatches(input: WidgetDataset, flags: Membership, envelope: ResponseEnvelope, transferId: string): Generator<SubsetBatch> {
  const inputCount = input.rows.length;
  const size = 1024;
  for (let start = 0, sequence = 0; start < inputCount || !sequence; start += size, sequence++) {
    const rows = input.rows.slice(start,start + size);
    const masks = rows.map((_,i) => flags.filtered[start+i] + 2 * flags.selected[start+i]);
    yield { ...envelope, kind: 'subset', transferId, sequence, rows, masks, inputCount, final: start + size >= inputCount,
      ...(sequence ? {} : { columns: input.columns, provenance: input.provenance, freshness: input.freshness }) };
  }
}

export async function collectSnapshot(revision: Revision, source: AsyncIterable<SubsetBatch>, presentation: AsyncIterable<SubsetBatch> | undefined, signal: AbortSignal): Promise<SqlSnapshot> {
  const masks: number[] = [];
  async function collect(stream: AsyncIterable<SubsetBatch>, raw: boolean) {
    let pending: ReturnType<typeof beginSubset> | undefined;
    let count: number | undefined;
    for await (const batch of stream) {
      signal.throwIfAborted();
      if (batch.completeness.kind !== 'complete') throw new Error('Complete SQL input required');
      pending ??= beginSubset(batch.transferId, revision);
      appendSubset(pending, batch);
      if (!batch.sequence) {
        count = raw ? batch.inputCount : batch.provenance?.presentation?.rowCount;
      } else if (batch.columns || batch.provenance || batch.freshness) throw new Error('Repeated SQL metadata');
      if (raw !== !!batch.masks || (raw && batch.inputCount !== count)) throw new Error('Invalid SQL batch');
      if (count === undefined || pending.data!.rows.length > count || batch.final !== (pending.data!.rows.length === count)
          || (!batch.final && !batch.rows.length)) throw new Error('Invalid SQL batch count');
      if (batch.masks) for (const value of batch.masks) masks.push(value);
    }
    if (!pending) throw new Error('Missing SQL batch');
    return commitSubset(pending);
  }
  const input = await collect(source, true);
  const flags = { filtered: Uint8Array.from(masks, m => m & 1), selected: Uint8Array.from(masks, m => m >> 1) };
  const presented = presentation && await collect(presentation, false);
  signal.throwIfAborted();
  return validate({ revision, input, flags, ...(presented && { presented }) }, revision, !!presentation);
}
