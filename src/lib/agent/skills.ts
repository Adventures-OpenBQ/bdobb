// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import type { Skill } from "../skillsFiles";
import type { SkillCatalogEntry, SkillPayload } from "./types";

/**
 * The menu Rita scans before answering: enabled skills only, bodies withheld.
 * An always-on skill is left off the menu: its body already rides with the
 * message (alwaysSkills), so offering it would only invite a second fetch.
 */
export function skillsCatalog(skills: Skill[]): SkillCatalogEntry[] {
  return skills.filter((s) => s.enabled && s.always !== true).map((s) => ({ slug: s.slug, description: s.description, updatedAt: s.updated }));
}

/** Characters of always-on skill bodies sent with one message; a skill that would pass it stays on the menu instead. */
export const MAX_ALWAYS_SKILL_CHARS = 8_000;

/**
 * The enabled always-on skills whose bodies go with every message, in slug
 * order, within MAX_ALWAYS_SKILL_CHARS. `over` names the ones left out: they
 * are still enabled, so the caller offers them on the menu and says so.
 * The payload's `source` is "forced_slash" because agent-rita's request
 * schema knows only that and "model_selected"; to Rita an always-on skill is
 * one the user activated, which is what it is.
 */
export function alwaysSkills(skills: Skill[]): { payloads: SkillPayload[]; over: Skill[] } {
  const payloads: SkillPayload[] = [];
  const over: Skill[] = [];
  let used = 0;
  for (const s of skills.filter((x) => x.enabled && x.always === true).sort((a, b) => a.slug.localeCompare(b.slug))) {
    if (used + s.content.length > MAX_ALWAYS_SKILL_CHARS) {
      over.push(s);
      continue;
    }
    used += s.content.length;
    payloads.push({ slug: s.slug, description: s.description, contentMarkdown: s.content, source: "forced_slash" });
  }
  return { payloads, over };
}

/** A `/skill:<slug>` token at the start of the text or after whitespace, as the Workspace reads it. */
const SLASH_SKILL = /(?:^|\s)\/skill:([a-z0-9-]+)/g;

/**
 * The skills the typed text forces. The text itself is sent unchanged --
 * Rita's prompt says a typed slug is preferred -- so this only adds the
 * bodies. Disabled and unknown slugs are ignored.
 */
export function forcedSkills(text: string, skills: Skill[]): SkillPayload[] {
  const slugs = new Set<string>();
  for (const m of text.matchAll(SLASH_SKILL)) slugs.add(m[1]);
  return skills
    .filter((s) => s.enabled && slugs.has(s.slug))
    .map((s) => ({ slug: s.slug, description: s.description, contentMarkdown: s.content, source: "forced_slash" as const }));
}
