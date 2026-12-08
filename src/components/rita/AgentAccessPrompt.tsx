// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useAgentRelayStore } from "../../stores/agentRelayStore";

/** Bars shown at once; the rest are answered in the Agents tab. */
export const MAX_PROMPTS = 3;

/**
 * An outside agent has opened a session through the relay and is waiting to
 * be let in. One bar per waiting session, above the dashboard, where the
 * Undo bar for its changes will appear once it is allowed.
 */
export function AgentAccessPrompt() {
  const waiting = useAgentRelayStore((s) => s.sessions).filter((s) => s.state === "pending");
  const decide = useAgentRelayStore((s) => s.decide);
  if (waiting.length === 0) return null;
  const shown = waiting.slice(0, MAX_PROMPTS);
  return (
    <>
      {shown.map((session) => (
        <div key={session.id} className="agent-edit-bar agent-access-prompt" role="group" aria-label={`Access request from ${session.agent}`}>
          <span role="status">
            <strong>{session.agent}</strong> ({session.client}) wants to use this app's tools: read your dashboards and change them. Its changes can be undone.
          </span>
          <button type="button" onClick={() => void decide(session.id, true)}>
            Allow
          </button>
          <button type="button" onClick={() => void decide(session.id, false)}>
            Deny
          </button>
        </div>
      ))}
      {waiting.length > shown.length ? (
        <div className="agent-edit-bar agent-access-prompt">
          <span role="status">
            {waiting.length - shown.length} more waiting. Answer them in AI Library → Agents.
          </span>
        </div>
      ) : null}
    </>
  );
}
