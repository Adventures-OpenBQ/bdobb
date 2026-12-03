// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

// The vendored FINOS shell.js cannot be edited: pin its hash and keep it free of private patterns.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const dir = new URL("../src-tauri/plugin-shell/", import.meta.url);
const shell = readFileSync(new URL("shell.js", dir));

test("shell.hash matches the sha256 of shell.js", () => {
  const want = `sha256-${createHash("sha256").update(shell).digest("base64")}`;
  assert.equal(readFileSync(new URL("shell.hash", dir), "utf8").trim(), want);
});

test("shell.js has no scrub-check private pattern", () => {
  const text = shell.toString("utf8");
  for (const re of [/\/Users\/[A-Za-z]/, /\/home\/[a-z]/, /AKIA/, /ghp_/, /BEGIN .*PRIVATE KEY/]) {
    assert.doesNotMatch(text, re);
  }
});
