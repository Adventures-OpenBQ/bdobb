// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../lib/settingsFile";
import { resetAgentRelayStore, useAgentRelayStore } from "../stores/agentRelayStore";
import { useMcpTokensStore } from "../stores/mcpTokensStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useAgentRelay } from "./useAgentRelay";

const start = vi.fn();
const stop = vi.fn();

beforeEach(() => {
  start.mockClear();
  stop.mockClear();
  useAgentRelayStore.setState({ start, stop });
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, draft: null });
  useMcpTokensStore.setState({ tokens: {} });
});
afterEach(() => {
  useAgentRelayStore.setState(useAgentRelayStore.getInitialState());
  resetAgentRelayStore();
});

const setRelay = (agentRelayUrl: string) => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, agentRelayUrl } });

describe("useAgentRelay", () => {
  it("stays stopped with no address", () => {
    renderHook(() => useAgentRelay(true));
    expect(start).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });

  it("starts with the committed address and the token stored for it", () => {
    setRelay("https://relay.example/");
    useMcpTokensStore.setState({ tokens: { "https://relay.example": { token: "app-token" }, "https://other.example": { token: "not this" } } });
    renderHook(() => useAgentRelay(true));
    expect(start).toHaveBeenLastCalledWith("https://relay.example", "app-token");
  });

  it("does not connect on a staged address: only Done commits it", () => {
    useSettingsStore.getState().beginDraft();
    useSettingsStore.getState().stageDraft({ agentRelayUrl: "https://relay.example" });
    renderHook(() => useAgentRelay(true));
    expect(start).not.toHaveBeenCalled();
  });

  it("restarts when the token arrives or the address changes, and stops when the address is cleared", () => {
    setRelay("https://relay.example");
    renderHook(() => useAgentRelay(true));
    expect(start).toHaveBeenLastCalledWith("https://relay.example", "");
    act(() => useMcpTokensStore.setState({ tokens: { "https://relay.example": { token: "app-token" } } }));
    expect(start).toHaveBeenLastCalledWith("https://relay.example", "app-token");
    act(() => setRelay("https://second.example"));
    expect(start).toHaveBeenLastCalledWith("https://second.example", "");
    stop.mockClear();
    act(() => setRelay(""));
    expect(stop).toHaveBeenCalled();
  });

  it("never connects in a viewer window, and stops on unmount", () => {
    setRelay("https://relay.example");
    const { unmount } = renderHook(() => useAgentRelay(false));
    expect(start).not.toHaveBeenCalled();
    stop.mockClear();
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
