// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Bundles the agent relay into one file with no dependencies: server/agent-relay/dist/relay.mjs.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
await build({
  entryPoints: [fileURLToPath(new URL('../server/agent-relay/index.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../server/agent-relay/dist/relay.mjs', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
});
