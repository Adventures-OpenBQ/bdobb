// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetAgentRelayStore, useAgentRelayStore } from "../../stores/agentRelayStore";
import { AgentAccessPrompt } from "./AgentAccessPrompt";

afterEach(() => resetAgentRelayStore());

describe("AgentAccessPrompt", () => {
  it("renders nothing when no session is waiting", () => {
    useAgentRelayStore.setState({ sessions: [{ id: "s1", agent: "claude-code", client: "cli", state: "allowed" }, { id: "s2", agent: "codex", client: "cli", state: "denied" }] });
    const { container } = render(<AgentAccessPrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it("asks once per waiting session, naming the agent and what allowing means", () => {
    useAgentRelayStore.setState({
      sessions: [
        { id: "s1", agent: "claude-code", client: "claude-code-cli", state: "pending" },
        { id: "s2", agent: "codex", client: "codex-cli", state: "pending" },
        { id: "s3", agent: "old", client: "x", state: "allowed" },
      ],
    });
    render(<AgentAccessPrompt />);
    const first = screen.getByRole("group", { name: "Access request from claude-code" });
    expect(first).toHaveTextContent("claude-code (claude-code-cli) wants to use this app's tools: read your dashboards and change them. Its changes can be undone.");
    expect(screen.getByRole("group", { name: "Access request from codex" })).toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(2);
  });

  it("Allow and Deny decide that session", async () => {
    const decide = vi.fn(async () => {});
    useAgentRelayStore.setState({ decide, sessions: [{ id: "s1", agent: "claude-code", client: "cli", state: "pending" }] });
    render(<AgentAccessPrompt />);
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    await userEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(decide.mock.calls).toEqual([["s1", true], ["s1", false]]);
  });

  it("shows at most three bars and says how many more are waiting", () => {
    useAgentRelayStore.setState({ sessions: Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, agent: `agent-${i}`, client: "cli", state: "pending" as const })) });
    render(<AgentAccessPrompt />);
    expect(screen.getAllByRole("group")).toHaveLength(3);
    expect(screen.getByText("2 more waiting. Answer them in AI Library → Agents.")).toBeInTheDocument();
  });
});
