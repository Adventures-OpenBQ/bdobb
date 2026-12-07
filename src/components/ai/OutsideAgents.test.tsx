// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: () => Promise.resolve("/fake/appdata"),
  join: (...parts: string[]) => Promise.resolve(parts.join("/")),
}));

import { __resetJsonStoreForTests } from "../../lib/jsonStore";
import { __resetLoggerForTests } from "../../lib/logger";
import { DEFAULT_SETTINGS } from "../../lib/settingsFile";
import { __reset } from "../../test/memfs";
import { resetAgentRelayStore, useAgentRelayStore } from "../../stores/agentRelayStore";
import { useMcpTokensStore } from "../../stores/mcpTokensStore";
import { selectEffective, useSettingsStore } from "../../stores/settingsStore";
import { OutsideAgents } from "./OutsideAgents";

const RELAY = "https://relay.example";
const staged = () => selectEffective(useSettingsStore.getState()).agentRelayUrl;

beforeEach(() => {
  __reset();
  __resetJsonStoreForTests();
  __resetLoggerForTests();
  resetAgentRelayStore();
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, draft: null });
  // The AI Library opens a draft on mount; stageDraft does nothing without one.
  useSettingsStore.getState().beginDraft();
  useMcpTokensStore.setState({ tokens: {} });
});
afterEach(() => resetAgentRelayStore());

function withRelay(overrides: Partial<ReturnType<typeof useAgentRelayStore.getState>> = {}) {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, agentRelayUrl: RELAY }, draft: null });
  useSettingsStore.getState().beginDraft();
  useAgentRelayStore.setState({ status: "online", message: null, url: RELAY, sessions: [], ...overrides });
}

describe("the Outside agents section", () => {
  it("is off with no address: no token row, no sessions", () => {
    render(<OutsideAgents />);
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByLabelText("Relay app token")).toBeNull();
    expect(screen.queryByRole("list", { name: "Agent sessions" })).toBeNull();
  });

  it("stages a typed address without the trailing slash, and says it connects on Done", async () => {
    render(<OutsideAgents />);
    await userEvent.type(screen.getByLabelText("Agent relay address"), "https://relay.example/{Enter}");
    expect(staged()).toBe(RELAY);
    // Staged, not committed: nothing has connected.
    expect(useSettingsStore.getState().settings.agentRelayUrl).toBe("");
    expect(screen.getByRole("status")).toHaveTextContent("Connects when you choose Done");
    expect(useAgentRelayStore.getState().status).toBe("off");
  });

  it("refuses an address that is not http(s) and stages nothing", async () => {
    render(<OutsideAgents />);
    await userEvent.type(screen.getByLabelText("Agent relay address"), "javascript:alert(1){Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an http(s) URL.");
    expect(staged()).toBe("");
  });

  it("clearing the address stages off", async () => {
    withRelay();
    render(<OutsideAgents />);
    await userEvent.clear(screen.getByLabelText("Agent relay address"));
    await userEvent.tab();
    expect(staged()).toBe("");
  });

  it("saves the token for the relay's address at once, never shows it, and can remove it", async () => {
    withRelay();
    render(<OutsideAgents />);
    const field = screen.getByLabelText("Relay app token");
    expect(field).toHaveAttribute("type", "password");
    await userEvent.type(field, "app-token-0123456789abcdefgh{Enter}");
    await waitFor(() => expect(useMcpTokensStore.getState().tokens[RELAY]).toEqual({ token: "app-token-0123456789abcdefgh" }));
    expect((field as HTMLInputElement).value).toBe("");
    expect(document.body.textContent).not.toContain("app-token-0123456789abcdefgh");
    expect(screen.getByText(/A token is saved for this relay/)).toBeInTheDocument();
    // The token is not a setting: nothing was staged for it.
    expect(useSettingsStore.getState().draft?.patch).toEqual({});
    await userEvent.click(screen.getByRole("button", { name: "Remove token" }));
    await waitFor(() => expect(useMcpTokensStore.getState().tokens[RELAY]).toBeUndefined());
  });

  it("shows the connection: connected, connecting, and the reason when it is not", () => {
    withRelay();
    const { rerender } = render(<OutsideAgents />);
    expect(screen.getByRole("status")).toHaveTextContent("Connected");
    useAgentRelayStore.setState({ status: "connecting" });
    rerender(<OutsideAgents />);
    expect(screen.getByRole("status")).toHaveTextContent("Connecting…");
    useAgentRelayStore.setState({ status: "error", message: "The relay refused the app token." });
    rerender(<OutsideAgents />);
    expect(screen.getByRole("status")).toHaveTextContent("The relay refused the app token.");
  });

  it("lists each session with the choices its state allows, and passes the choice on", async () => {
    const decide = vi.fn(async () => {});
    withRelay({
      decide,
      sessions: [
        { id: "s1", agent: "claude-code", client: "claude-code-cli", state: "pending" },
        { id: "s2", agent: "codex", client: "codex-cli", state: "allowed" },
        { id: "s3", agent: "other", client: "x", state: "denied" },
      ],
    });
    render(<OutsideAgents />);
    const rows = within(screen.getByRole("list", { name: "Agent sessions" })).getAllByRole("listitem");
    expect(rows.map((r) => within(r).getAllByRole("button").map((b) => b.textContent))).toEqual([["Allow", "Deny"], ["Revoke"], ["Allow"]]);
    expect(rows[0]).toHaveTextContent("claude-code-cli · Waiting for you");
    expect(rows[1]).toHaveTextContent("Allowed until this app closes");
    await userEvent.click(screen.getByRole("button", { name: "Allow claude-code" }));
    await userEvent.click(screen.getByRole("button", { name: "Revoke codex" }));
    expect(decide.mock.calls).toEqual([["s1", true], ["s2", false]]);
  });
});
