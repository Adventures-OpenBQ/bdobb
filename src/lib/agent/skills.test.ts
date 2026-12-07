// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { Skill } from "../skillsFiles";
import { MAX_ALWAYS_SKILL_CHARS, alwaysSkills, forcedSkills, skillsCatalog } from "./skills";

const table: Skill = { slug: "openbb-html-table", description: "Tables.", content: "# T", enabled: true, updated: "2026-09-19T00:00:00.000Z", extra: {} };
const off: Skill = { ...table, slug: "off-skill", enabled: false };

describe("skillsCatalog", () => {
  it("lists enabled skills as slug, description and updatedAt", () => {
    expect(skillsCatalog([table, off])).toEqual([{ slug: "openbb-html-table", description: "Tables.", updatedAt: "2026-09-19T00:00:00.000Z" }]);
  });
});

describe("forcedSkills", () => {
  it("turns each /skill:<slug> in the text into a forced_slash payload, once", () => {
    expect(forcedSkills("/skill:openbb-html-table make a table /skill:openbb-html-table", [table, off])).toEqual([
      { slug: "openbb-html-table", description: "Tables.", contentMarkdown: "# T", source: "forced_slash" },
    ]);
  });

  it("ignores unknown and disabled slugs, and a slash inside a word", () => {
    expect(forcedSkills("/skill:nope /skill:off-skill x/skill:openbb-html-table", [table, off])).toEqual([]);
  });
});

describe("always-on skills", () => {
  const prefs: Skill = { ...table, slug: "my-preferences", description: "How I like answers.", content: "Answer in bullets.", always: true };

  it("sends an enabled always-on skill's body, in slug order, and leaves it off the menu", () => {
    const role: Skill = { ...prefs, slug: "a-role", content: "I am a credit analyst." };
    expect(alwaysSkills([prefs, table, role]).payloads).toEqual([
      { slug: "a-role", description: "How I like answers.", contentMarkdown: "I am a credit analyst.", source: "forced_slash" },
      { slug: "my-preferences", description: "How I like answers.", contentMarkdown: "Answer in bullets.", source: "forced_slash" },
    ]);
    expect(skillsCatalog([prefs, table, role]).map((s) => s.slug)).toEqual(["openbb-html-table"]);
  });

  it("ignores a disabled skill, always-on or not", () => {
    const disabled = { ...prefs, enabled: false };
    expect(alwaysSkills([disabled])).toEqual({ payloads: [], over: [] });
    expect(skillsCatalog([disabled])).toEqual([]);
  });

  it("leaves out a skill that would pass the size budget, and still takes a later one that fits", () => {
    const big: Skill = { ...prefs, slug: "b-big", content: "x".repeat(MAX_ALWAYS_SKILL_CHARS) };
    const small: Skill = { ...prefs, slug: "c-small", content: "ok" };
    const first: Skill = { ...prefs, slug: "a-first", content: "first" };
    const picked = alwaysSkills([small, big, first]);
    expect(picked.payloads.map((s) => s.slug)).toEqual(["a-first", "c-small"]);
    expect(picked.over.map((s) => s.slug)).toEqual(["b-big"]);
  });

  it("takes a skill that fills the budget exactly", () => {
    const exact: Skill = { ...prefs, content: "x".repeat(MAX_ALWAYS_SKILL_CHARS) };
    expect(alwaysSkills([exact]).over).toEqual([]);
  });
});
