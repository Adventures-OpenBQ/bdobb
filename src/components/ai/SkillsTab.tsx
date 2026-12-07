// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { PreferencePill } from "../services/PreferencePill";
import { MAX_ALWAYS_SKILL_CHARS, alwaysSkills } from "../../lib/agent/skills";
import type { DraftSkill } from "./skillsDraft";

type Props = {
  entries: DraftSkill[];
  onCreate: () => void;
  onEdit: (entry: DraftSkill) => void;
  onRemove: (entry: DraftSkill) => void;
  onSetEnabled: (entry: DraftSkill, enabled: boolean) => void;
  onSetAlways: (entry: DraftSkill, always: boolean) => void;
};

/**
 * A pure list over the `entries` draft AILibrary holds -- no store reads or
 * writes here. Every add/edit/remove/toggle flows back up through these
 * props instead of touching the skills store directly, which is what makes
 * it safe for `done()` to reconcile the whole draft against the store in one
 * pass afterward (see commitSkills' doc comment in AILibrary.tsx).
 * SkillEditorDialog is the create/edit surface; this component only lists,
 * invokes it, and removes.
 */
export function SkillsTab({ entries, onCreate, onEdit, onRemove, onSetEnabled, onSetAlways }: Props) {
  const sorted = [...entries].sort((a, b) => a.slug.localeCompare(b.slug));
  // The same pick the chat makes (alwaysSkills): past the budget a skill is
  // offered on the menu instead, so say which ones before Done.
  const over = new Set(alwaysSkills(entries).over.map((s) => s.slug));

  return (
    <>
      <div className="bd-section-heading bd-section-heading--actions">
        <div>
          <h3>Skills</h3>
          <p className="bd-muted">
            Reusable instructions Rita can match to a question. An <strong>Always on</strong> skill is sent in full with every message: keep those short (
            {MAX_ALWAYS_SKILL_CHARS.toLocaleString("en-US")} characters in all).
          </p>
        </div>
        <button type="button" className="bd-button bd-button--primary" onClick={onCreate}>
          Create skill
        </button>
      </div>

      {sorted.length === 0 ? (
        <div className="bd-empty">
          <h4>No skills yet</h4>
        </div>
      ) : (
        <div className="bd-list">
          {sorted.map((entry) => (
            <div key={entry.slug} className="bd-list-row">
              <div className="bd-row-copy">
                <h4>{entry.slug}</h4>
                <p className="bd-muted">{entry.description}</p>
                {over.has(entry.slug) ? (
                  <p className="bd-muted" role="note">
                    Over the always-on limit: Rita is offered this skill by description instead.
                  </p>
                ) : null}
              </div>
              <PreferencePill
                label="Enabled"
                checked={entry.enabled}
                ariaLabel={`Enabled ${entry.slug}`}
                onChange={(enabled) => onSetEnabled(entry, enabled)}
              />
              <PreferencePill
                label="Always on"
                checked={entry.always === true}
                disabled={!entry.enabled}
                ariaLabel={`Always on ${entry.slug}`}
                onChange={(always) => onSetAlways(entry, always)}
              />
              <button
                type="button"
                className="bd-button bd-button--ghost"
                aria-label={`Edit ${entry.slug}`}
                onClick={() => onEdit(entry)}
              >
                Edit
              </button>
              <button
                type="button"
                className="bd-button bd-button--danger"
                aria-label={`Remove ${entry.slug}`}
                onClick={() => onRemove(entry)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
