// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { createNativeWorker, releaseNativeWorker } from './nativePolarsWorker';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function setup() {
  let send!: (event: unknown) => Promise<void>;
  vi.stubGlobal('Worker', class {
    addEventListener(_: string, listener: typeof send) { send = listener; }
  });
  const worker = createNativeWorker();
  const port = { postMessage: vi.fn(), close: vi.fn() };
  const apply = () => send({ data: { kind: 'nativeAggregate', bytes: new Uint8Array(8), operation: 'sum' }, ports: [port] });
  return { worker, port, apply };
}

it('releases a registration completing after worker termination without executing it', async () => {
  const { worker, port, apply } = setup();
  const pending = deferred<string>();
  vi.mocked(invoke).mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
  const run = apply();
  releaseNativeWorker(worker);
  pending.resolve('retired');
  await run;
  expect(vi.mocked(invoke).mock.calls.map(([name]) => name)).toEqual(['polars_register', 'polars_release']);
  expect(invoke).toHaveBeenLastCalledWith('polars_release', { handle: 'retired' });
  expect(port.postMessage).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledOnce();
});

it('drops a late calculation and releases the registration once on pagehide and disposal', async () => {
  const { worker, port, apply } = setup();
  const pending = deferred<ArrayBuffer>();
  vi.mocked(invoke).mockResolvedValueOnce('active').mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
  const run = apply();
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('polars_aggregate', { handle: 'active', operation: 'sum' }));
  window.dispatchEvent(new Event('pagehide'));
  releaseNativeWorker(worker);
  pending.resolve(new ArrayBuffer(16));
  await run;
  expect(invoke).toHaveBeenCalledTimes(3);
  expect(invoke).toHaveBeenLastCalledWith('polars_release', { handle: 'active' });
  expect(port.postMessage).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledOnce();
});
