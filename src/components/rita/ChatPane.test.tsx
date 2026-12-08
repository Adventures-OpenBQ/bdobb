// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { widget } from "../../test/fixtures";
import { DEFAULT_SETTINGS } from "../../lib/settingsFile";
import { __resetAgentDiscoveryForTests } from "../../stores/agentDiscoveryStore";
import { useChatStore } from "../../stores/chatStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useWidgetRegistryStore } from "../../stores/widgetRegistryStore";
import { ChatPane } from "./ChatPane";

const fetchAgentsJson = vi.fn();
const exportChat = vi.fn();
const sendToTarget = vi.fn();
vi.mock("../../lib/agent/agents-json", () => ({ fetchAgentsJson: (...a: unknown[]) => fetchAgentsJson(...a) }));
vi.mock("../../lib/chatExportFile", () => ({ exportChat: (...a: unknown[]) => exportChat(...a) }));
vi.mock("../../lib/shareSend", () => ({ sendToTarget: (...a: unknown[]) => sendToTarget(...a) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../../lib/plotly", () => ({
  renderPlot: () => Promise.resolve(),
  purgePlot: () => {},
  resizePlot: () => {},
  REGISTERED_TRACE_TYPES: new Set(["scatter"]),
}));

const send = vi.fn(async () => {});
const abort = vi.fn();
const clear = vi.fn(async () => {});
const resolveTool = vi.fn();
const answerQuestion = vi.fn();
const unqueue = vi.fn();

beforeEach(() => {
  __resetAgentDiscoveryForTests();
  fetchAgentsJson.mockReset().mockResolvedValue({
    rita: {
      id: "rita",
      name: "Rita",
      description: "",
      queryPath: "/v1/query",
      features: { model: { kind: "select", label: "Model", default: "openai:nemotron-3.5-lightning", options: [] } },
    },
  });
  exportChat.mockReset().mockResolvedValue("/tmp/x.md");
  sendToTarget.mockReset().mockResolvedValue(undefined);
  send.mockClear();
  abort.mockClear();
  clear.mockClear();
  resolveTool.mockClear();
  answerQuestion.mockClear();
  unqueue.mockClear();
  useSettingsStore.setState({
    settings: {
      ...DEFAULT_SETTINGS,
      ritaUrl: "https://rita.example",
      shareTargets: [{ id: "n", name: "Notes", kind: "file", url: "/vault", template: "{}" }],
      mcpServers: [],
    },
  });
  useWidgetRegistryStore.setState({ widgets: [] });
  useChatStore.setState({
    messages: [{ role: "human", content: "hi" }, { role: "ai", content: "hello" }],
    calls: [],
    turnCalls: [],
    trail: [],
    citations: [],
    suggestions: ["Tell me more"],
    running: false,
    error: null,
    hasUnread: false,
    paneOpen: false,
    pinned: false,
    send,
    abort,
    clear,
    pendingTool: null,
    resolveTool,
    pendingQuestion: null,
    answerQuestion,
    queued: [],
    unqueue,
  });
});

describe("ChatPane", () => {
  // Back-port of dev b1e6612 (#91): an external MCP tool call waits for the user.
  it("asks before an external tool runs, naming server, tool and arguments, with Run and Deny", async () => {
    useChatStore.setState({
      running: true,
      pendingTool: { label: "Notes", url: "https://mcp.example/notes", tool: "create_note", args: { title: "Buy" } },
    });
    render(<ChatPane onInputFocus={() => {}} />);
    const box = screen.getByRole("group", { name: "Confirm tool call" });
    expect(box).toHaveTextContent("create_note");
    expect(box).toHaveTextContent("Notes");
    expect(box).toHaveTextContent("https://mcp.example/notes");
    expect(box).toHaveTextContent('"title": "Buy"');
    await userEvent.click(within(box).getByRole("button", { name: "Run" }));
    expect(resolveTool).toHaveBeenLastCalledWith(true);
    await userEvent.click(within(box).getByRole("button", { name: "Deny" }));
    expect(resolveTool).toHaveBeenLastCalledWith(false);
  });

  it("puts a sendToAgent row in the draft and sends only when the user does (review U3)", async () => {
    useChatStore.setState({ pendingMessage: "Analyze ACME" });
    render(<ChatPane onInputFocus={() => {}} />);
    const box = screen.getByRole("textbox", { name: "Message Rita" }) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("Analyze ACME"));
    expect(useChatStore.getState().pendingMessage).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await userEvent.type(box, "{Enter}");
    expect(send).toHaveBeenCalledWith("Analyze ACME");
  });

  it("shows no confirmation when nothing is pending", () => {
    render(<ChatPane onInputFocus={() => {}} />);
    expect(screen.queryByRole("group", { name: "Confirm tool call" })).toBeNull();
  });

  it("cites a widget whose mcp_tool matches a call in the latest turn", () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, mcpServers: [{ id: "s1", name: "Financial Data", url: "https://mcp.example/mcp", enabled: true }] },
    });
    useWidgetRegistryStore.setState({
      widgets: [widget({ id: "rev", name: "Revenue", mcpTool: { mcpServer: "Financial Data", toolId: "get_company_revenue_data" } })],
    });
    useChatStore.setState({ turnCalls: [{ kind: "agent_tool", server_id: "s1", tool: "get_company_revenue_data", narrated: "Calling" }] });
    render(<ChatPane onInputFocus={() => {}} />);
    expect(screen.getByRole("button", { name: "Revenue" })).toBeTruthy();
  });

  it("cites nothing when the latest turn made no matching call", () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, mcpServers: [{ id: "s1", name: "Financial Data", url: "https://mcp.example/mcp", enabled: true }] },
    });
    useChatStore.setState({ turnCalls: [{ kind: "agent_tool", server_id: "s1", tool: "get_other_data", narrated: "Calling" }] });
    useWidgetRegistryStore.setState({
      widgets: [widget({ id: "rev", name: "Revenue", mcpTool: { mcpServer: "Financial Data", toolId: "get_company_revenue_data" } })],
    });
    render(<ChatPane onInputFocus={() => {}} />);
    expect(screen.queryByRole("button", { name: "Revenue" })).toBeNull();
  });

  it("marks the pane open while mounted and shows the online dot", async () => {
    const { unmount } = render(<ChatPane onInputFocus={() => {}} />);
    expect(useChatStore.getState().paneOpen).toBe(true);
    await waitFor(() => expect(screen.getByRole("img", { name: "Rita online" })).toBeInTheDocument());
    expect(fetchAgentsJson).toHaveBeenCalledWith("https://rita.example");
    expect(screen.getByRole("heading", { name: /openai:nemotron/ })).toBeInTheDocument();
    unmount();
    expect(useChatStore.getState().paneOpen).toBe(false);
  });

  it("shows offline when discovery fails", async () => {
    fetchAgentsJson.mockRejectedValue(new TypeError("fetch failed"));
    render(<ChatPane onInputFocus={() => {}} />);
    await waitFor(() => expect(screen.getByRole("img", { name: "Rita offline" })).toBeInTheDocument());
  });

  it("sends on Enter, keeps Shift+Enter as a newline, and reports focus", async () => {
    const onInputFocus = vi.fn();
    render(<ChatPane onInputFocus={onInputFocus} />);
    const box = screen.getByRole("textbox", { name: "Message Rita" });
    await userEvent.click(box);
    expect(onInputFocus).toHaveBeenCalledWith(true);
    await userEvent.type(box, "line one{Shift>}{Enter}{/Shift}line two");
    expect(send).not.toHaveBeenCalled();
    await userEvent.type(box, "{Enter}");
    expect(send).toHaveBeenCalledWith("line one\nline two");
    expect((box as HTMLTextAreaElement).value).toBe("");
    await userEvent.tab();
    expect(onInputFocus).toHaveBeenCalledWith(false);
  });

  it("offers Stop while running and Send otherwise", async () => {
    useChatStore.setState({ running: true });
    render(<ChatPane onInputFocus={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(abort).toHaveBeenCalled();
    act(() => useChatStore.setState({ running: false }));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("ignores Enter during IME composition", async () => {
    render(<ChatPane onInputFocus={() => {}} />);
    await waitFor(() => expect(fetchAgentsJson).toHaveBeenCalled());
    const box = screen.getByRole("textbox", { name: "Message Rita" });
    fireEvent.change(box, { target: { value: "line one" } });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends a suggestion chip on click", async () => {
    render(<ChatPane onInputFocus={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Tell me more" }));
    expect(send).toHaveBeenCalledWith("Tell me more");
  });

  it("hides the suggestions row when agentPromptSuggestions is off, even with suggestions in the store", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, agentPromptSuggestions: false } }));
    render(<ChatPane onInputFocus={() => {}} />);
    await waitFor(() => expect(fetchAgentsJson).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Tell me more" })).not.toBeInTheDocument();
  });

  it("exports, sends to a target with a notice, and clears from the menu", async () => {
    render(<ChatPane onInputFocus={() => {}} />);
    await userEvent.click(screen.getByLabelText("Chat menu"));
    await userEvent.click(screen.getByRole("button", { name: "Export…" }));
    expect(exportChat).toHaveBeenCalledTimes(1);
    expect(String(exportChat.mock.calls[0][0])).toContain("# hi");
    await userEvent.click(screen.getByRole("button", { name: "Send to Notes" }));
    expect(sendToTarget).toHaveBeenCalledTimes(1);
    expect(sendToTarget.mock.calls[0][0]).toMatchObject({ name: "Notes" });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Sent to Notes"));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(clear).toHaveBeenCalled();
  });

  it("renders the error line and pins", async () => {
    useChatStore.setState({ error: "Rita offline. fetch failed (https://rita.example)" });
    render(<ChatPane onInputFocus={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Rita offline.");
    await userEvent.click(screen.getByRole("button", { name: "Lock" }));
    expect(useChatStore.getState().pinned).toBe(true);
    expect(screen.getByRole("button", { name: "Lock" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Lock keeps the pane open and the icon shows the opposite action", async () => {
    render(<ChatPane onInputFocus={() => {}} />);
    const lock = screen.getByRole("button", { name: "Lock" });
    expect(lock).toHaveAttribute("aria-pressed", "false");
    expect(lock).toHaveAttribute("title", "Lock");
    expect(lock.querySelector("svg")?.getAttribute("data-glyph")).toBe("lock-closed");
    await userEvent.click(lock);
    expect(lock).toHaveAttribute("aria-pressed", "true");
    expect(lock).toHaveAttribute("title", "Unlock");
    expect(lock.querySelector("svg")?.getAttribute("data-glyph")).toBe("lock-open");
  });

  it("shows feedback buttons when the agent advertises feedback", async () => {
    fetchAgentsJson.mockResolvedValue({ rita: { id: "rita", name: "Rita", description: "", queryPath: "/v1/query", features: { feedback: { kind: "boolean", value: true } } } });
    render(<ChatPane onInputFocus={() => {}} />);
    expect(await screen.findByRole("button", { name: "Good response" })).toBeInTheDocument();
  });

  it("renders no feedback buttons when the agent does not advertise feedback", async () => {
    render(<ChatPane onInputFocus={() => {}} />);
    await screen.findByRole("img", { name: "Rita online" });
    expect(screen.queryByRole("button", { name: "Good response" })).toBeNull();
  });

  describe("Rita's question (ask_user)", () => {
    const question = { question: "Which recession?", options: ["2008", "2020"], allowText: true };

    it("shows the question with its choices and Skip, and answers with the choice clicked", async () => {
      useChatStore.setState({ running: true, pendingQuestion: question });
      render(<ChatPane onInputFocus={() => {}} />);
      const card = screen.getByRole("group", { name: "Rita's question" });
      expect(within(card).getByText("Which recession?")).toBeInTheDocument();
      await userEvent.click(within(card).getByRole("button", { name: "2020" }));
      expect(answerQuestion).toHaveBeenCalledWith("2020");
      await userEvent.click(within(card).getByRole("button", { name: "Skip" }));
      expect(answerQuestion).toHaveBeenLastCalledWith(null);
    });

    it("takes what is typed in the message box as the answer, not as a new message", async () => {
      useChatStore.setState({ running: true, pendingQuestion: question });
      render(<ChatPane onInputFocus={() => {}} />);
      const box = screen.getByRole("textbox", { name: "Message Rita" });
      expect(box).toHaveAttribute("placeholder", "Answer Rita…");
      await userEvent.type(box, "the 2001 one{Enter}");
      expect(answerQuestion).toHaveBeenCalledWith("the 2001 one");
      expect(send).not.toHaveBeenCalled();
      expect((box as HTMLTextAreaElement).value).toBe("");
    });

    it("keeps typed text in the box when the question takes only its choices", async () => {
      useChatStore.setState({ running: true, pendingQuestion: { ...question, allowText: false } });
      render(<ChatPane onInputFocus={() => {}} />);
      expect(screen.queryByText(/type your answer below/)).toBeNull();
      const box = screen.getByRole("textbox", { name: "Message Rita" });
      await userEvent.type(box, "something else{Enter}");
      expect(answerQuestion).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect((box as HTMLTextAreaElement).value).toBe("something else");
    });

    it("shows no question card when nothing is pending", () => {
      render(<ChatPane onInputFocus={() => {}} />);
      expect(screen.queryByRole("group", { name: "Rita's question" })).toBeNull();
    });
  });

  describe("queued messages", () => {
    it("offers a touch Queue action while running, submits the draft and keeps Stop", async () => {
      useChatStore.setState({ running: true });
      render(<ChatPane onInputFocus={() => {}} />);
      const queue = screen.getByRole("button", { name: "Queue" });
      expect(queue).toBeDisabled();
      const input = screen.getByRole("textbox", { name: "Message Rita" });
      await userEvent.type(input, "touch follow-up");
      await userEvent.click(queue);
      expect(send).toHaveBeenCalledWith("touch follow-up");
      expect(input).toHaveValue("");
      expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    });

    it("disables touch Queue at capacity and preserves the draft", async () => {
      useChatStore.setState({ running: true, queued: ["1", "2", "3", "4", "5"] });
      render(<ChatPane onInputFocus={() => {}} />);
      const input = screen.getByRole("textbox", { name: "Message Rita" });
      await userEvent.type(input, "keep this draft");
      const queue = screen.getByRole("button", { name: "Queue" });
      expect(queue).toBeDisabled();await userEvent.click(queue);
      expect(send).not.toHaveBeenCalled();expect(input).toHaveValue("keep this draft");
    });

    it("offers touch Answer for a text question even when the ordinary queue is full", async () => {
      useChatStore.setState({ running: true, queued: ["1", "2", "3", "4", "5"], pendingQuestion: { question: "Which?", options: [], allowText: true } });
      render(<ChatPane onInputFocus={() => {}} />);
      const answer = screen.getByRole("button", { name: "Answer" });expect(answer).toBeDisabled();
      await userEvent.type(screen.getByRole("textbox", { name: "Message Rita" }), "typed choice");
      await userEvent.click(answer);
      expect(answerQuestion).toHaveBeenCalledWith("typed choice");expect(send).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Queue" })).not.toBeInTheDocument();
    });

    it("does not offer touch submission for an options-only pending question", () => {
      useChatStore.setState({ running: true, pendingQuestion: { question: "Which?", options: ["Blue", "Green"], allowText: false } });
      render(<ChatPane onInputFocus={() => {}} />);
      expect(screen.queryByRole("button", { name: "Queue" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Answer" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Green" })).toBeInTheDocument();
    });

    it("queues on Enter while a turn runs and clears the box", async () => {
      useChatStore.setState({ running: true });
      render(<ChatPane onInputFocus={() => {}} />);
      const box = screen.getByRole("textbox", { name: "Message Rita" });
      expect(box).toHaveAttribute("placeholder", "Queue a follow-up…");
      await userEvent.type(box, "and unemployment{Enter}");
      expect(send).toHaveBeenCalledWith("and unemployment");
      expect((box as HTMLTextAreaElement).value).toBe("");
    });

    it("lists what is queued and removes one on ✕", async () => {
      useChatStore.setState({ running: true, queued: ["first", "second"] });
      render(<ChatPane onInputFocus={() => {}} />);
      const list = screen.getByRole("list", { name: "Queued messages" });
      expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["first✕", "second✕"]);
      await userEvent.click(within(list).getByRole("button", { name: "Remove queued message 2" }));
      expect(unqueue).toHaveBeenCalledWith(1);
    });

    it("keeps the draft when the queue is full", async () => {
      useChatStore.setState({ running: true, queued: ["1", "2", "3", "4", "5"] });
      render(<ChatPane onInputFocus={() => {}} />);
      const box = screen.getByRole("textbox", { name: "Message Rita" });
      expect(box).toHaveAttribute("placeholder", "Queue is full…");
      await userEvent.type(box, "sixth{Enter}");
      expect(send).not.toHaveBeenCalled();
      expect((box as HTMLTextAreaElement).value).toBe("sixth");
    });

    it("shows no queue list when nothing is queued", () => {
      render(<ChatPane onInputFocus={() => {}} />);
      expect(screen.queryByRole("list", { name: "Queued messages" })).toBeNull();
    });
  });

  describe("Copy trace", () => {
    const trail = [{ eventType: "INFO" as const, message: "Reading prices" }];

    it("copies the latest turn's steps, calls and messages as JSON and says so", async () => {
      const writeText = vi.fn(async (_text: string) => {});
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
      useChatStore.setState({ trail, turnCalls: [{ kind: "agent_tool", server_id: "s1", tool: "quote", narrated: "" }] });
      render(<ChatPane onInputFocus={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Copy trace" }));
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Trace copied"));
      const copied = JSON.parse(writeText.mock.calls[0][0]) as { steps: unknown; calls: Array<{ tool: string }>; messages: Array<{ content: string }> };
      expect(copied.steps).toEqual(trail);
      expect(copied.calls[0].tool).toBe("quote");
      expect(copied.messages.map((m) => m.content)).toEqual(["hi", "hello"]);
      vi.unstubAllGlobals();
    });

    it("says so when the clipboard is unavailable", async () => {
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
      useChatStore.setState({ trail });
      render(<ChatPane onInputFocus={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Copy trace" }));
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copy unavailable"));
      vi.unstubAllGlobals();
    });

    it("is not offered while the turn is still running", () => {
      useChatStore.setState({ trail, running: true });
      render(<ChatPane onInputFocus={() => {}} />);
      expect(screen.queryByRole("button", { name: "Copy trace" })).toBeNull();
    });
  });
});
