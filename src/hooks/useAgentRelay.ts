// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect } from "react";
import { relayBase } from "../lib/agent/relayClient";
import { useAgentRelayStore } from "../stores/agentRelayStore";
import { useMcpTokensStore } from "../stores/mcpTokensStore";
import { useSettingsStore } from "../stores/settingsStore";

/**
 * Keeps the app connected to the agent relay named in Settings, in the main
 * window only: a viewer window has no tools to offer, and two windows on one
 * relay would take the stream from each other.
 *
 * Reads the COMMITTED setting, not the AI Library's draft: nothing connects
 * until the user chooses Done. The token is the one stored for the relay's
 * URL with the MCP tokens.
 */
export function useAgentRelay(enabled: boolean): void {
  const url = useSettingsStore((s) => relayBase(s.settings.agentRelayUrl));
  const token = useMcpTokensStore((s) => (url === "" ? "" : (s.tokens[url]?.token ?? "")));
  useEffect(() => {
    const { start, stop } = useAgentRelayStore.getState();
    if (!enabled || url === "") stop();
    else start(url, token);
  }, [enabled, url, token]);
  useEffect(() => () => useAgentRelayStore.getState().stop(), []);
}
