// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The relay and the app's own client and store, joined over real HTTP: an
 * MCP client on one side, the app's store on the other, nothing mocked but
 * the tools' effects where a test says so.
 */
import type { AddressInfo } from "node:net";
import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRelay } from "../../server/agent-relay/relay";
import { resetAgentRelayStore, setAgentRelayDeps, useAgentRelayStore } from "./agentRelayStore";
import { useDashboardStore } from "./dashboardStore";

const APP = "app-token-0123456789abcdefgh";
const CC = "claude-code-token-0123456789";
let base = "";
let close: () => Promise<void> = async () => {};
const store = () => useAgentRelayStore.getState();

beforeEach(async () => {
  const relay = createRelay({ appToken: APP, agents: [{ name: "claude-code", token: CC }], keepaliveMs: 0 });
  await new Promise<void>((resolve) => relay.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(relay.server.address() as AddressInfo).port}`;
  close = relay.close;
});
afterEach(async () => {
  resetAgentRelayStore();
  setAgentRelayDeps(null);
  await close();
});

type RpcResult = { protocolVersion: string; instructions: string; tools: unknown[]; content: { type: string; text: string }[]; isError: boolean };
/** A JSON-RPC answer as these tests read it: whichever of result and error the relay sent. */
type RpcBody = { result: RpcResult; error: { code: number; message: string } };

let rpcId = 0;
async function mcp(method: string, params: unknown, session?: string) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CC}`, "Content-Type": "application/json", ...(session ? { "Mcp-Session-Id": session } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return { session: res.headers.get("mcp-session-id"), body: (await res.json()) as RpcBody };
}

describe("an MCP client reaching the app through the relay", () => {
  it("connects, asks, is allowed, lists the tools and reads the dashboards", async () => {
    useDashboardStore.setState({ dashboards: [{ id: "d1", name: "Macro", tabs: [{ id: "t1", name: "Overview", cards: [] }] }], activeId: "d1" });
    store().start(base, APP);
    await waitFor(() => expect(store().status).toBe("online"));

    const init = await mcp("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code-cli" } });
    const session = init.session!;
    await waitFor(() => expect(store().sessions).toEqual([{ id: session, agent: "claude-code", client: "claude-code-cli", state: "pending" }]));

    const tools = (await mcp("tools/list", {}, session)).body.result.tools as { name: string }[];
    expect(tools.map((t) => t.name).slice(0, 2)).toEqual(["list_dashboards", "get_dashboard"]);
    expect(tools.map((t) => t.name)).toContain("add_widget");
    expect(tools.map((t) => t.name)).not.toContain("ask_user");

    // The call waits at the relay until the user answers in the app.
    const pending = mcp("tools/call", { name: "list_dashboards", arguments: {} }, session);
    await new Promise((r) => setTimeout(r, 50));
    await store().decide(session, true);
    const result = (await pending).body.result;
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.content[0].text)).toEqual({ on_screen: "Macro", dashboards: [{ name: "Macro", tabs: [{ tab_id: "t1", name: "Overview", cards: 0 }] }] });
  });

  it("returns a tool's refusal as an MCP tool error", async () => {
    setAgentRelayDeps({ runTool: async () => ({ error: { code: "UNKNOWN_CARD", message: "no such card" } }) });
    store().start(base, APP);
    await waitFor(() => expect(store().status).toBe("online"));
    const session = (await mcp("initialize", {})).session!;
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide(session, true);
    const result = (await mcp("tools/call", { name: "remove_widget", arguments: { text: "x" } }, session)).body.result;
    expect(result.isError).toBe(true);
    expect((JSON.parse(result.content[0].text) as { error: { code: string } }).error.code).toBe("UNKNOWN_CARD");
  });

  it("a denied agent gets an error and the tool never runs; revoking stops an allowed one", async () => {
    let ran = 0;
    setAgentRelayDeps({ runTool: async () => { ran++; return {}; } });
    store().start(base, APP);
    await waitFor(() => expect(store().status).toBe("online"));
    const denied = (await mcp("initialize", {})).session!;
    await waitFor(() => expect(store().sessions).toHaveLength(1));
    await store().decide(denied, false);
    expect((await mcp("tools/call", { name: "add_tab", arguments: { name: "x" } }, denied)).body.result.content[0].text).toContain("Access was denied");

    const allowed = (await mcp("initialize", {})).session!;
    await waitFor(() => expect(store().sessions).toHaveLength(2));
    await store().decide(allowed, true);
    expect((await mcp("tools/call", { name: "add_tab", arguments: { name: "x" } }, allowed)).body.result.isError).toBe(false);
    await store().decide(allowed, false);
    expect((await mcp("tools/call", { name: "add_tab", arguments: { name: "y" } }, allowed)).body.result.isError).toBe(true);
    expect(ran).toBe(1);
  });

  it("the app refuses the relay's token mix-up: an agent token cannot open the app's stream", async () => {
    store().start(base, CC);
    await waitFor(() => expect(store().status).toBe("error"));
    expect(store().message).toBe("The relay refused the app token.");
  });
});
