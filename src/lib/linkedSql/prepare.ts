// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { SqlJob } from './executor';
import type { DatasetProvenance } from '../widgetData/types';
import { safeIdentifier, SqlFieldError, UnsupportedField } from './fields';
import { encodeBatches } from './arrow';
import { checkSql } from './policy';

type Source = { widgetId:string; base:Uint8Array[]; presented?:Uint8Array[] };
type Ancestor = NonNullable<DatasetProvenance['lineage']>[number];
export type Prepared = Omit<SqlJob,'inputs'> & {inputs:Map<string,Source>; lineage:Ancestor[]};

// Project only the SQL payload. Never clone arbitrary row, column or provenance
// metadata into the worker. Deduplicate before crossing sibling diamonds again.
export async function prepare({definition,inputs,generation,preview}: SqlJob, check:()=>void) {
  const {presentedAliases} = checkSql(definition);
  const sources = new Map<string,Source>();
  const lineage = new Map<string,Ancestor>();
  const transfers: Transferable[] = [];
  let remaining = 32 * 1024 * 1024;
  let nextYield = performance.now()+8;
  function charge(amount:number) {
    remaining -= amount;
    if (remaining < 0) throw new Error('SQL_INPUT_BYTES');
  }
  function add({widgetId,resultRevision,outputRevision}:Ancestor) {
    const id = JSON.stringify([widgetId,resultRevision,outputRevision]);
    lineage.set(id,{widgetId,resultRevision,outputRevision});
  }
  function checkpoint() {
    check();
    if (performance.now() >= nextYield) {
      return new Promise<void>(resolve=>setTimeout(resolve,0)).then(()=>{
        check();
        nextYield = performance.now()+8;
      });
    }
  }
  if (inputs.size !== definition.sources.length) throw new Error('SQL_INPUT');
  for (const binding of definition.sources) {
    const {alias} = binding;
    const s = inputs.get(alias);
    if (!s || !('sourceWidgetId' in binding) || binding.sourceWidgetId !== s.revision.widgetId ||
        !!s.presented !== presentedAliases.includes(alias)) throw new Error('SQL_INPUT');
    for (const data of [s.input,s.presented]) {
      if (data && (data.completeness.kind !== 'complete' || data.freshness.stale ||
          data.freshness.availability !== 'available')) throw new Error('SQL_INPUT');
    }
    if (s.presented) {
      const proof = s.presented.provenance.presentation;
      if (proof?.scope !== 'presented' || proof.rowCount !== s.presented.rows.length ||
          proof.revision.widgetId !== s.revision.widgetId || proof.revision.input !== s.revision.input ||
          proof.revision.output !== s.revision.output || proof.revision.model !== s.revision.model)
        throw new Error('SQL_INPUT');
    }
    const {filtered,selected} = s.flags;
    if (!(filtered instanceof Uint8Array && selected instanceof Uint8Array) ||
        filtered.length !== s.input.rows.length || filtered.length !== selected.length)
      throw new Error('SQL_INPUT');
    for (const a of s.input.provenance.lineage ?? []) add(a);
    for (const a of s.presented?.provenance.lineage ?? []) add(a);
    const {widgetId,input,output} = s.revision;
    add({widgetId,resultRevision:input,outputRevision:output});
    const budget = {
      guard(n:number) { if (n>remaining) throw new Error('SQL_INPUT_BYTES'); },
      accept(ipc:Uint8Array) { charge(ipc.byteLength); transfers.push(ipc.buffer); },
      checkpoint,
    };
    try {
      const base = await encodeBatches(s.input,budget,s.flags);
      const presented = s.presented && await encodeBatches(s.presented,budget);
      sources.set(alias,{widgetId,base,presented});
    } catch (error) {
      if (error instanceof UnsupportedField && safeIdentifier(alias) && safeIdentifier(error.field))
        throw new SqlFieldError(alias,error.field);
      throw error;
    }
  }
  const payload:Prepared = {definition,inputs:sources,generation,preview,lineage:Array.from(lineage.values())};
  return {payload,transfers};
}
