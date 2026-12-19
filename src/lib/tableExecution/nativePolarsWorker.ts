// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { invoke } from '@tauri-apps/api/core';

const releases = new WeakMap<Worker, () => void>();

export function releaseNativeWorker(worker: Worker) {
  releases.get(worker)?.();
  releases.delete(worker);
}

export function createNativeWorker() {
  const worker = new Worker(new URL('./table.worker.ts', import.meta.url), { type: 'module', name: 'bdobb-native-polars' });
  let handle: string | undefined;
  let generation = 0;
  let disposed = false;
  const release = (id: string) => invoke('polars_release', { handle: id }).catch(() => undefined);
  const clear = () => {
    generation++;
    if (handle) void release(handle);
    handle = undefined;
  };
  window.addEventListener('pagehide', clear);
  releases.set(worker, () => {
    disposed = true;
    window.removeEventListener('pagehide', clear);
    clear();
  });
  worker.addEventListener('message', async event => {
    if (disposed || event.data?.kind !== 'nativeAggregate') return;
    const port = event.ports[0];
    if (!port) return;
    const ticket = ++generation;
    try {
      const { bytes, operation } = event.data;
      if (bytes) {
        const previous = handle;
        handle = undefined;
        if (previous) await release(previous);
        if (ticket !== generation) return;
        const id = await invoke<string>('polars_register', bytes);
        if (ticket !== generation) {
          void release(id);
          return;
        }
        handle = id;
      }
      if (!handle) {
        port.postMessage(null);
        return;
      }
      const result = await invoke<ArrayBuffer>('polars_aggregate', { handle, operation });
      if (ticket === generation) port.postMessage(result, [result]);
    } catch {
      if (ticket === generation) {
        clear();
        port.postMessage(null);
      }
    } finally {
      port.close();
    }
  });
  return worker;
}
