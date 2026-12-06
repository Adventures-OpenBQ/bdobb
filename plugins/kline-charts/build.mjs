// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
// Builds the installable add-in into dist/: Settings → Plugins installs that folder.
import { build } from "esbuild";
import { readFile, writeFile, mkdir, copyFile, rm, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

const root = dirname(fileURLToPath(import.meta.url)), out = join(root, "dist"), require = createRequire(import.meta.url);
const lib = dirname(require.resolve("klinecharts/package.json"));
const pkg = JSON.parse(await readFile(join(lib, "package.json"), "utf8"));
if (pkg.version !== "10.1.1") throw Error(`Unreviewed KLineChart version ${pkg.version}`);

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: [join(root, "src/render.ts")], outfile: join(out, "entry.js"),
  bundle: true, minify: true, format: "esm", target: "safari16.4", legalComments: "eof", logLevel: "warning",
});
await copyFile(join(root, "src/style.css"), join(out, "entry.css"));
await copyFile(join(root, "plugin.json"), join(out, "plugin.json"));

// KLineChart's own LICENSE and NOTICE, and the licence of the Lightweight Charts
// code it contains (its NOTICE names TradingView for that reason). Apache-2.0
// §4(d) requires the NOTICE text to travel with the distribution.
const notices = [
  "KLineChart Live Chart add-in third-party notices",
  `\n--- klinecharts@${pkg.version} (${pkg.license}) ---`,
  await readFile(join(lib, "LICENSE"), "utf8"),
  "\n--- klinecharts NOTICE ---",
  await readFile(join(lib, "NOTICE"), "utf8"),
];
for (const name of (await readdir(join(lib, "licenses"))).sort()) {
  notices.push(`\n--- klinecharts licenses/${name} ---`, await readFile(join(lib, "licenses", name), "utf8"));
}
await writeFile(join(out, "THIRD_PARTY_NOTICES.txt"), notices.join("\n\n") + "\n");

const own = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const files = {};
for (const file of ["entry.js", "entry.css", "plugin.json", "THIRD_PARTY_NOTICES.txt"]) {
  const bytes = await readFile(join(out, file));
  files[file] = { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
await writeFile(join(out, "integrity.json"), JSON.stringify({ version: own.version, files }, null, 2) + "\n");
console.log(`Built KLineChart add-in: ${Object.keys(files).length} pinned local files`);
