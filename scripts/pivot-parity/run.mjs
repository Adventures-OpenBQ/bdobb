// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';

assert.ok(process.env.CARGO_TARGET_DIR, 'Set CARGO_TARGET_DIR to the isolated build directory');
// Exercise the projection provider explicitly. The packaged macOS selector
// also enables row ownership, which this isolated host does not implement.
process.env.VITE_TABLE_ENGINE = 'typescript';
process.env.VITE_NATIVE_ROWS = '0';
// An IPC request can silently fall back. Observe actual consumption inside the
// existing native fast path. Never alter an operand, branch or returned value.
const marker = 'entries.push([measure.id, aggregate]);';
const server = await createServer({
  server: { host: '127.0.0.1', port: 46483, strictPort: true, open: false, hmr: false },
  plugins: [{
    name: 'pivot-parity-consumption', enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/src/lib/pivotTable.ts')) return;
      assert.equal(source.split(marker).length, 2);
      return source.replace(marker, marker + `
        self.postMessage({kind: 'qaConsumed', operation: measure.aggregation, aggregate});`);
    },
  }],
});
try {
  await server.listen();
  const child = spawn(resolve(process.env.CARGO_TARGET_DIR, 'debug/examples/pivot_parity'),
    [], { timeout: 90000, stdio: ['ignore', 'pipe', 'inherit'] });
  let log = '';
  child.stdout.on('data', chunk => { log += chunk; process.stdout.write(chunk); });
  const [code] = await once(child, 'close');
  assert.equal(code, 0);
  assert.match(log, /^QA true /m);
  const count = command => log.split('IPC polars_' + command + '\n').length - 1;
  const report = JSON.parse(log.split('QA true ')[1].split('\n')[0]);
  const native = report.results.filter(row => row.route === 'native').length;
  // Three fresh linked inputs in addition to the direct worker comparisons.
  assert.equal(count('aggregate'), native + 3);
  assert.ok(count('register') > 0);
  console.log('Parity cases', report.results.length, 'linked revisions', report.linkedCounts.length);
  assert.equal(count('register'), count('release'));
} finally {
  await server.close();
}
