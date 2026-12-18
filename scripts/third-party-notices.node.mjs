// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('./third-party-notices.mjs',import.meta.url),'utf8');
const producer=source.match(/^function npmPackages\(\) \{[\s\S]*?^\}/m)?.[0];
assert.ok(producer,'Actual notice package producer must be exercised');
const platform=source.match(/^const PLATFORM_BINARY = .*;$/m)?.[0]??'';
function inventory(binary){
  const packages=[
    {name:'@napi-rs/canvas',versions:['0.1.100'],license:'MIT',paths:['/fixture/canvas']},
    {name:binary,versions:['0.1.100'],license:'MIT',paths:['/fixture/optional-binary']},
    {name:'react',versions:['19.2.4'],license:'MIT',paths:['/fixture/react']},
  ];
  const value=vm.runInNewContext(platform+'\n'+producer+'\nnpmPackages()',{
    ROOT:'/fixture',
    execFileSync(command,args,options){
      assert.equal(command,'pnpm');
      assert.deepEqual(Array.from(args),['licenses','list','--prod','--json']);
      assert.equal(options.cwd,'/fixture');
      return JSON.stringify({MIT:packages});
    },
    licenseTexts:()=>['MIT fixture'],
  });
  return JSON.parse(JSON.stringify(value));
}
test('notice inventory is identical across optional macOS, Linux and Windows canvas binaries',()=>{
  const mac=inventory('@napi-rs/canvas-darwin-arm64');
  const linux=inventory('@napi-rs/canvas-linux-x64-gnu');
  const windows=inventory('@napi-rs/canvas-win32-x64-msvc');
  assert.deepEqual(mac,linux);
  assert.deepEqual(mac,windows);
  assert.deepEqual(mac.map(p=>p.name),['@napi-rs/canvas','react']);
  assert.deepEqual(mac.map(p=>p.version),['0.1.100','19.2.4']);
});
