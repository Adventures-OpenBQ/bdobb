// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
it('routes the existing examples, excludes separate chart fixtures, and preserves the live sidecar output', () => {
 const root = mkdtempSync(join(tmpdir(), 'apps-sync-'));
 try {
  mkdirSync(join(root,'examples/episode3/assets'),{recursive:true});
  writeFileSync(join(root,'examples/episode3/assets/bdobb-logo.svg'),'<svg/>');
  execFileSync(process.execPath,['scripts/apps-sync.mjs'],{env:{...process.env,OPENBQ_DOCKER_DIR:root},stdio:'pipe'});
  const combined = JSON.parse(readFileSync(join(root,'examples/bdobb/apps.json'),'utf8'));
  const live = JSON.parse(readFileSync('docs/examples/v10.0.0-live-grid.apps.json','utf8'));
  expect(JSON.parse(readFileSync(join(root,'live-grid/apps.json'),'utf8'))).toEqual(live);
  expect(combined.map(app=>app.name)).toEqual(expect.arrayContaining(live.map(app=>app.name)));
  const fixtures = JSON.parse(readFileSync('docs/examples/v9-chart-expansion.apps.json','utf8'));
  expect(combined.map(app=>app.name)).not.toEqual(expect.arrayContaining(fixtures.map(app=>app.name)));
 } finally {rmSync(root,{recursive:true,force:true});}
});

const script = fileURLToPath(new URL('./apps-sync.mjs', import.meta.url));
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'bdobb-sync-args-')); roots.push(home);
  const defaultOutput = join(home, 'Developer', 'openbq-docker'), selectedOutput = join(home, 'selected');
  for (const root of [defaultOutput, selectedOutput]) for (const name of ['examples/bdobb/apps.json', 'live-grid/apps.json']) {
    mkdirSync(join(root, name, '..'), { recursive: true }); writeFileSync(join(root, name), 'sentinel\n');
  }
  for (const root of [defaultOutput, selectedOutput]) {
    mkdirSync(join(root, 'examples/episode3/assets'), { recursive: true });
    writeFileSync(join(root, 'examples/episode3/assets/bdobb-logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  }
  const env = { ...process.env, HOME: home, USERPROFILE: home, EPISODE: '10' }; delete env.OPENBQ_DOCKER_DIR;
  const selectedHome = execFileSync(process.execPath, ['-e', 'process.stdout.write(require("node:os").homedir())'], { env, encoding: 'utf8' });
  expect(selectedHome === home, 'Refuse the sync unless the child selects the temporary home').toBe(true);
  return { env, defaultOutput, selectedOutput };
}
it('rejects positional destinations before touching either checkout', () => {
  const f = fixture();
  const result = spawnSync(process.execPath, [script, f.selectedOutput], { env: f.env, encoding: 'utf8' });
  expect(result.status).not.toBe(0); expect(result.stderr).toContain('OPENBQ_DOCKER_DIR');
  for (const root of [f.defaultOutput, f.selectedOutput]) for (const name of ['examples/bdobb/apps.json', 'live-grid/apps.json'])
    expect(readFileSync(join(root, name), 'utf8')).toBe('sentinel\n');
});
it.each([false, true])('writes only the configured destination, explicit=%s', explicit => {
  const f = fixture(), selected = explicit ? f.selectedOutput : f.defaultOutput, untouched = explicit ? f.defaultOutput : f.selectedOutput;
  execFileSync(process.execPath, [script], { env: { ...f.env, ...(explicit ? { OPENBQ_DOCKER_DIR: selected } : {}) } });
  for (const name of ['examples/bdobb/apps.json', 'live-grid/apps.json']) {
    expect(JSON.parse(readFileSync(join(selected, name), 'utf8')).length).toBeGreaterThan(0);
    expect(readFileSync(join(untouched, name), 'utf8')).toBe('sentinel\n');
  }
});
