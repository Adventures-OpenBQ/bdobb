// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { isTauri } from '@tauri-apps/api/core';
import type { WidgetDataset } from '../widgetData/types';
import { safeIdentifier, SqlFieldError } from './fields';
import type { SqlDefinition } from './model';
import type { SqlSnapshot } from './snapshot';

// Native hosts require independent qualification. Worker bootstrap proves the
// actual database locks and network isolation before receiving any inputs.
export function sqlAvailable() {
  if (typeof Worker !== 'function' || typeof WebAssembly === 'undefined'
      || !('Exception' in WebAssembly) || !globalThis.crypto?.subtle) return false;
  if (!isTauri()) return /^https?:$/.test(location.protocol);
  // iPadOS can request a desktop user agent. Require the native build target.
  return import.meta.env.TAURI_ENV_PLATFORM === 'darwin' && globalThis.isSecureContext === true
    && location.protocol === 'tauri:' && location.host === 'localhost';
}

// false runs the full query, true previews rows, 'check' only binds its schema.
export type SqlPreview = boolean | 'check';

export type SqlJob = {
  definition: SqlDefinition;
  inputs: Map<string, SqlSnapshot>; // exact binding alias
  generation: number;
  preview: SqlPreview;
};

export interface SqlExecutor {
  run(job: SqlJob, signal: AbortSignal): Promise<WidgetDataset>;
}

// Serialize across executor instances. An aborted job must release its snapshots
// immediately, even when another dashboard is still waiting on its watchdog.
const queue = new Set<() => void>();
let running = false;
function pump() {
  if (!running) queue.values().next().value?.();
}

export function runLocal(acquire: () => Promise<SqlJob>, signal: AbortSignal): Promise<WidgetDataset> {
  if (!sqlAvailable()) return Promise.reject(Error('SQL_ISOLATION'));
  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    let timer: number | undefined;
    let settled = false;

    function finish(code?: string | Error, result?: WidgetDataset) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      window.removeEventListener('pagehide', abort);
      if (!queue.delete(start)) {
        worker?.terminate();
        running = false;
      }
      if (result) resolve(result);
      else reject(code instanceof Error ? code : new Error(code));
      queueMicrotask(pump);
    }

    function abort() { finish('SQL_CANCELLED'); }
    async function start() {
      queue.delete(start);
      running = true;
      const deadline = performance.now() + 10000;
      timer = window.setTimeout(() => finish('SQL_TIMEOUT'), 10000);
      // Start the watchdog before pulling the first source batch. Reject
      // invalid inputs without starting DuckDB or losing source diagnostics.
      let job: SqlJob;
      try { job = await acquire(); }
      catch (error) { return finish(error instanceof Error ? error : 'SQL_INPUT'); }
      if (settled) return;
      if (performance.now() > deadline) return finish('SQL_TIMEOUT');
      try {
        // The private browser build serves its own immutable assets behind
        // session auth. No query or rows leave this page before worker lockdown.
        worker = import.meta.env.PROD && import.meta.env.MODE === 'browser'
          ? new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module', credentials: 'same-origin' })
          : new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module', credentials: 'omit' });
      } catch {
        return finish('SQL_ISOLATION');
      }
      worker.onerror = worker.onmessageerror = () => finish('SQL_ISOLATION');
      worker.onmessage = async ({data}) => {
        if (settled) return;
        if (performance.now() > deadline) return finish('SQL_TIMEOUT');
        if (data.ready) {
          const check = () => {
            if (settled || performance.now() > deadline) throw new Error('SQL_TIMEOUT');
          };
          try {
            const {prepare} = await import('./prepare');
            check();
            const {payload,transfers} = await prepare(job,check);
            check();
            worker!.postMessage(payload,transfers);
          } catch (error) {
            if (settled) return;
            if (performance.now() > deadline) return finish('SQL_TIMEOUT');
            if (error instanceof SqlFieldError) return finish(error);
            const code = error instanceof Error ? error.message : '';
            finish(['SQL_INPUT_BYTES','SQL_INPUT'].includes(code) ? code : 'SQL_QUERY');
          }
        } else if (data.error === 'SQL_FIELD' && safeIdentifier(data.field)) {
          finish(new SqlFieldError('result', data.field));
        } else {
          const codes = ['SQL_BIND','SQL_DUPLICATE','SQL_INPUT','SQL_INPUT_BYTES','SQL_OUTPUT_BYTES','SQL_OUTPUT_ROWS','SQL_MEMORY','SQL_ISOLATION'];
          finish(codes.includes(data.error) ? data.error : 'SQL_QUERY', data.result);
        }
      };
    }

    queue.add(start);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once:true});
    window.addEventListener('pagehide', abort, {once:true});
    pump();
  });
}

export function createLocalExecutor(): SqlExecutor {
  return { run: (job, signal) => runLocal(async () => job, signal) };
}
