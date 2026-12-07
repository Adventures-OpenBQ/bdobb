// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useId, useState } from "react";
import { relayBase } from "../../lib/agent/relayClient";
import { logError } from "../../lib/logger";
import { safeUrl } from "../../lib/safeUrl";
import { useAgentRelayStore } from "../../stores/agentRelayStore";
import { useMcpTokensStore } from "../../stores/mcpTokensStore";
import { selectEffective, useSettingsStore } from "../../stores/settingsStore";
import { ServiceStatus } from "../services/ServiceStatus";

const logTokenFailure = (err: unknown) => void logError(`agent relay: could not save the token: ${err instanceof Error ? err.message : String(err)}`);

/**
 * The Agents tab's section for outside agents: the relay's address, the
 * app's token for it, whether the app is connected, and the agents that have
 * opened a session.
 *
 * The address is staged with the rest of the dialog and takes effect on
 * Done. The token is saved at once, with the MCP tokens and never in
 * settings.json, and is never shown again once saved.
 */
export function OutsideAgents() {
  const staged = useSettingsStore((s) => relayBase(selectEffective(s).agentRelayUrl));
  const committed = useSettingsStore((s) => relayBase(s.settings.agentRelayUrl));
  const stage = useSettingsStore((s) => s.stageDraft);
  const hasToken = useMcpTokensStore((s) => staged !== "" && (s.tokens[staged]?.token ?? "") !== "");
  const status = useAgentRelayStore((s) => s.status);
  const message = useAgentRelayStore((s) => s.message);
  const sessions = useAgentRelayStore((s) => s.sessions);
  const decide = useAgentRelayStore((s) => s.decide);
  const [draft, setDraft] = useState(staged);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState("");
  const tokenId = useId();
  const hintId = useId();

  // A commit elsewhere (or a load) wins over an uncommitted draft.
  useEffect(() => setDraft(staged), [staged]);

  function commitUrl() {
    const trimmed = relayBase(draft);
    if (trimmed !== "" && safeUrl(trimmed) === null) {
      setUrlError("Enter an http(s) URL.");
      return;
    }
    setUrlError(null);
    if (trimmed !== staged) stage({ agentRelayUrl: trimmed });
  }

  function saveToken() {
    const value = tokenDraft.trim();
    if (value === "" || staged === "") return;
    setTokenDraft("");
    void useMcpTokensStore.getState().setToken(staged, value).catch(logTokenFailure);
  }

  const live =
    staged === "" ? (
      // Not a live region: Off is the resting state, not news.
      <ServiceStatus state="unchecked" text="Off" />
    ) : staged !== committed ? (
      <ServiceStatus state="unchecked" text="Connects when you choose Done" live />
    ) : status === "online" ? (
      <ServiceStatus state="online" text="Connected" live />
    ) : status === "connecting" ? (
      <ServiceStatus state="checking" text="Connecting…" live />
    ) : (
      <ServiceStatus state="offline" text={message ?? "Not connected"} live />
    );

  return (
    <section aria-label="Outside agents">
      <div className="bd-row">
        <div className="bd-row-copy">
          <div className="bd-row-title">Outside agents</div>
          <p id={hintId} className="bd-muted">
            Let an MCP client such as Claude Code or Codex use this app's tools through an agent relay you run. Each agent asks here before it can do
            anything, and its changes go to the Undo bar. Leave the address empty to keep this off.
          </p>
          {live}
        </div>
        <input
          className="bd-input"
          type="url"
          aria-label="Agent relay address"
          aria-describedby={hintId}
          value={draft}
          placeholder="https://relay.example"
          onChange={(e) => {
            setDraft(e.target.value);
            setUrlError(null);
          }}
          onBlur={commitUrl}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitUrl();
          }}
        />
      </div>
      {urlError !== null ? (
        <p className="bd-notice bd-notice--error" role="alert">
          {urlError}
        </p>
      ) : null}
      {staged !== "" ? (
        <div className="bd-row">
          <div className="bd-row-copy">
            <label className="bd-row-title" htmlFor={tokenId}>
              Relay app token
            </label>
            <p className="bd-muted">{hasToken ? "A token is saved for this relay. Enter a new one to replace it." : "The relay's BDOBB_RELAY_APP_TOKEN. Saved on this device, apart from settings."}</p>
          </div>
          <span className="bd-inline">
            <input
              id={tokenId}
              className="bd-input"
              type="password"
              autoComplete="off"
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
              onBlur={saveToken}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveToken();
              }}
            />
            {hasToken ? (
              <button type="button" className="bd-button bd-button--ghost" onClick={() => void useMcpTokensStore.getState().removeToken(staged).catch(logTokenFailure)}>
                Remove token
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
      {sessions.length > 0 ? (
        <ul className="bd-list" aria-label="Agent sessions">
          {sessions.map((session) => (
            <li key={session.id} className="bd-list-row">
              <div className="bd-row-copy">
                <div className="bd-row-title">{session.agent}</div>
                <p className="bd-muted">
                  {session.client} · {session.state === "allowed" ? "Allowed until this app closes" : session.state === "denied" ? "Denied" : "Waiting for you"}
                </p>
              </div>
              {session.state !== "allowed" ? (
                <button type="button" className="bd-button bd-button--ghost" aria-label={`Allow ${session.agent}`} onClick={() => void decide(session.id, true)}>
                  Allow
                </button>
              ) : null}
              {session.state !== "denied" ? (
                <button type="button" className="bd-button bd-button--ghost" aria-label={`${session.state === "allowed" ? "Revoke" : "Deny"} ${session.agent}`} onClick={() => void decide(session.id, false)}>
                  {session.state === "allowed" ? "Revoke" : "Deny"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
