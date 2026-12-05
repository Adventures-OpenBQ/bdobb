// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readFileSync } from "node:fs";

// The desktop's bdobb-plugin: scheme page (src-tauri/src/plugin_scheme.rs), served at /plugin-shell.
// The two strings below are that file's, character for character; web/charts.test.mjs reads it and fails on drift.
// scripts/build-web.mjs copies shell.js + shell.hash beside the bundled function (esbuild does not follow readFileSync).
const dir = [new URL("./plugin-shell/", import.meta.url), new URL("../src-tauri/plugin-shell/", import.meta.url)]
  .find(d => existsSync(new URL("shell.js", d)));
export const SHELL = readFileSync(new URL("shell.js", dir), "utf8");
export const HASH = readFileSync(new URL("shell.hash", dir), "utf8").trim();

export const frameCsp = hash =>
  `default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src '${hash}' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-src 'none'`;

export const shellPage = () =>
  `<!doctype html><html data-ws="{&quot;probes&quot;:[&quot;connect&quot;,&quot;img&quot;,&quot;inline&quot;,&quot;eval&quot;]}"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body><div id="root"></div><script>${SHELL}</script></body></html>`;
