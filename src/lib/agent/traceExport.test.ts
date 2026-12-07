// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { MAX_TRACE_STRING_CHARS, latestTurn, turnTrace, turnTraceJson } from "./traceExport";
import type { AgentCall, AgentStatus } from "./types";

const trail: AgentStatus[] = [{ eventType: "INFO", message: "Reading prices" }, { eventType: "ERROR", message: "quote failed — timeout" }];
const calls: AgentCall[] = [{ kind: "agent_tool", server_id: "s1", tool: "quote", narrated: "Tool call failed", ok: false, error: "timeout: x" }];
const messages = [
  { role: "human", content: "first" },
  { role: "ai", content: "answer one" },
  { role: "human", content: "second" },
  { role: "ai", content: { function: "execute_agent_tool", input_arguments: { server_id: "s1", tool_name: "quote" } } },
  { role: "tool", function: "execute_agent_tool", data: [{ items: [{ type: "text", text: "x".repeat(MAX_TRACE_STRING_CHARS + 5) }] }] },
  { role: "ai", content: "answer two" },
];

describe("the turn trace", () => {
  it("takes the messages from the last human message on", () => {
    expect(latestTurn(messages).map((m) => m.role)).toEqual(["human", "ai", "tool", "ai"]);
    expect(latestTurn([{ role: "ai" }])).toEqual([]);
    expect(latestTurn([])).toEqual([]);
  });

  it("carries the steps, the calls and the latest turn, with the time it was made", () => {
    const trace = turnTrace(messages, trail, calls, "2026-12-07T13:00:00.000Z");
    expect(trace.exportedAt).toBe("2026-12-07T13:00:00.000Z");
    expect(trace.steps).toEqual(trail);
    expect(trace.calls).toEqual(calls);
    expect((trace.messages as { content?: unknown }[])[0].content).toBe("second");
    expect((trace.messages as unknown[]).length).toBe(4);
  });

  it("cuts a long string and says how long it was, leaving short ones alone", () => {
    const trace = turnTrace(messages, trail, calls, "t");
    const tool = (trace.messages as Array<{ data?: Array<{ items: Array<{ text: string }> }> }>)[2];
    const text = tool.data![0].items[0].text;
    expect(text.startsWith("x".repeat(MAX_TRACE_STRING_CHARS))).toBe(true);
    expect(text.endsWith(`… [cut: ${MAX_TRACE_STRING_CHARS + 5} characters in all]`)).toBe(true);
    expect((trace.messages as { content?: unknown }[])[3].content).toBe("answer two");
  });

  it("does not change the messages it was given", () => {
    const before = JSON.stringify(messages);
    turnTrace(messages, trail, calls, "t");
    expect(JSON.stringify(messages)).toBe(before);
  });

  it("serializes as indented JSON that parses back to the trace", () => {
    const json = turnTraceJson(messages, trail, calls, "t");
    expect(json).toContain("\n  ");
    expect(JSON.parse(json)).toEqual(turnTrace(messages, trail, calls, "t"));
  });
});
