// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// @vitest-environment node
//
// LINKED-SQL-DEPENDENCIES.json is the source-offer inventory of the npm
// distributions linked SQL added to the lockfile. It is written by hand, so
// check it against pnpm-lock.yaml: every listed integrity must match the lock,
// the recorded lock hash must be current, every package in the production
// closure of the CodeMirror dependencies must be listed, and SOURCE_README.md's
// counts must agree. Reads only the working tree (CI checks out one commit).
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const lockText = read("pnpm-lock.yaml");
const inventory = JSON.parse(read("LINKED-SQL-DEPENDENCIES.json"));
const manifest = JSON.parse(read("package.json"));
const readme = read("SOURCE_README.md");

// The CodeMirror editor packages. Their production closure must be listed,
// except entries the lockfile already had at baseCommit (shared with
// ProseMirror). DuckDB-Wasm's closure shares more with baseCommit; its 19
// entries were reviewed by hand.
const ROOTS = Object.keys(manifest.dependencies).filter((n) => n.startsWith("@codemirror/"));
const PRESENT_AT_BASE = new Set(["w3c-keyname@2.2.8"]);

const unquote = (key) => key.replace(/^'|'$/g, "");

// Top-level keys of a lockfile v9 section: two-space indent, then 'name@version':
function section(name) {
  const start = lockText.indexOf("\n" + name + ":\n");
  const rest = lockText.slice(start + name.length + 3);
  const end = rest.search(/\n[a-zA-Z]+:\n/);
  const body = end < 0 ? rest : rest.slice(0, end);
  const entries = new Map();
  let current;
  for (const line of body.split("\n")) {
    const top = /^ {2}([^ ].*):( \{\})?$/.exec(line);
    if (top) { current = unquote(top[1]); entries.set(current, []); }
    else if (current && line.startsWith("    ")) entries.get(current).push(line);
  }
  return entries;
}
const packages = section("packages");
const snapshots = section("snapshots");
const integrityOf = (key) => /integrity: ([^,}]+)/.exec(packages.get(key)?.join("\n") ?? "")?.[1];

function closure() {
  const importer = section("importers").get(".") ?? [];
  const seen = new Set();
  const queue = ROOTS.map((root) => {
    const at = importer.findIndex((l) => unquote(l.trim().slice(0, -1)) === root);
    const version = /version: (\S+)/.exec(importer.slice(at, at + 3).join("\n"))?.[1];
    return root + "@" + version;
  });
  while (queue.length) {
    const key = queue.pop().replace(/\(.*$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    let inDeps = false;
    for (const line of snapshots.get(key) ?? []) {
      if (/^ {4}(dependencies|optionalDependencies):$/.test(line)) { inDeps = true; continue; }
      if (/^ {4}\S/.test(line)) { inDeps = false; continue; }
      const dep = inDeps && /^ {6}('?[^:]+'?): (\S+)$/.exec(line);
      if (dep) queue.push(unquote(dep[1]) + "@" + dep[2]);
    }
  }
  return [...seen];
}

describe("LINKED-SQL-DEPENDENCIES.json", () => {
  it("records the current lockfile", () => {
    expect(inventory.lockSha256).toBe(createHash("sha256").update(lockText).digest("hex"));
  });

  it("matches each listed integrity in the lockfile", () => {
    for (const p of inventory.packages) {
      expect(integrityOf(p.name + "@" + p.version), p.name + "@" + p.version).toBe(p.integrity);
      expect(p.url).toBe(`https://registry.npmjs.org/${p.name}/-/${p.name.split("/").pop()}-${p.version}.tgz`);
    }
  });

  it("lists the production closure of the CodeMirror packages", () => {
    const listed = new Set(inventory.packages.map((p) => p.name + "@" + p.version));
    expect(ROOTS.length).toBeGreaterThan(0);
    const missing = closure().filter((key) => !listed.has(key) && !PRESENT_AT_BASE.has(key));
    expect(missing).toEqual([]);
  });

  it("does not list entries the lockfile had at baseCommit", () => {
    for (const key of PRESENT_AT_BASE) expect(inventory.packages.map((p) => p.name + "@" + p.version)).not.toContain(key);
  });

  it("agrees with the count in SOURCE_README.md and the inventory scope", () => {
    // This line's README states the count in words, once, beside the inventory's scope.
    const WORDS = { 33: "thirty-three" };
    const n = inventory.packages.length;
    expect(WORDS[n], `no word for ${n}`).toBeDefined();
    expect(readme.replace(/\s+/g, " ")).toContain(`LINKED-SQL-DEPENDENCIES.json binds the ${WORDS[n]} additional official npm distributions`);
    expect(readme).toContain("CodeMirror 6 SQL editor packages");
    expect(readme.replace(/\s+/g, " ")).toContain(`No complete shared archive for the ${WORDS[n]} additions is claimed.`);
    expect(inventory.scope).toMatch(new RegExp(`^Exact ${WORDS[n]} npm distribution additions`));
  });
});
