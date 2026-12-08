// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useState } from "react";
import { advertisesFeedback } from "../../lib/agent/feedback";
import { pickAgent } from "../../lib/agent/workspaceOptions";
import type { AgentsJson } from "../../lib/agent/types";
import { turnTraceJson } from "../../lib/agent/traceExport";
import { chatFilename, chatTitle, chatToMarkdown } from "../../lib/chatExport";
import { exportChat } from "../../lib/chatExportFile";
import { logError } from "../../lib/logger";
import { sendToTarget } from "../../lib/shareSend";
import type { ShareTarget } from "../../lib/shareTargets";
import { useAgentDiscovery } from "../../stores/agentDiscoveryStore";
import { MAX_QUEUED_MESSAGES, useChatStore } from "../../stores/chatStore";
import { useDashboardStore } from "../../stores/dashboardStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useWidgetRegistryStore } from "../../stores/widgetRegistryStore";
import { LockGlyph } from "../LockGlyph";
import { ChatMessages } from "./ChatMessages";
import { Sources, citedWidgets } from "./Sources";
import { StatusTrail } from "./StatusTrail";

type Presence = "unknown" | "online" | "offline";
/**
 * The model Rita will answer with: the app sends none, so it is the first
 * agent's advertised default (see AgentsTab's MODEL_NOTE). "" when the
 * descriptor has no model select.
 */
export function defaultModel(agents: AgentsJson): string {
  for (const agent of Object.values(agents)) {
    const model = agent.features.model;
    if (model?.kind === "select") return model.default;
  }
  return "";
}

const PRESENCE_LABEL: Record<Presence, string> = { unknown: "Checking Rita", online: "Rita online", offline: "Rita offline" };

export function ChatPane({ onInputFocus }: { onInputFocus: (focused: boolean) => void }) {
  const ritaUrl = useSettingsStore((s) => s.settings.ritaUrl);
  const shareTargets = useSettingsStore((s) => s.settings.shareTargets);
  const promptSuggestions = useSettingsStore((s) => s.settings.agentPromptSuggestions);
  const mcpServers = useSettingsStore((s) => s.settings.mcpServers);
  const registry = useWidgetRegistryStore((s) => s.widgets);
  const { messages, calls, turnCalls, trail, citations, suggestions, running, error, pinned, pendingTool, pendingMessage, pendingQuestion, queued } = useChatStore();
  // The dashboard object, not a fresh array: a selector returning a new array re-renders forever under zustand 5.
  const dashboard = useDashboardStore((s) => s.activeDashboard());
  const { send, abort, clear, setPaneOpen, togglePinned, resolveTool, answerQuestion, unqueue } = useChatStore.getState();
  const [draft, setDraft] = useState("");
  const queueFull = queued.length >= MAX_QUEUED_MESSAGES;
  const discovery = useAgentDiscovery(ritaUrl);
  const presence: Presence = discovery.state === "online" ? "online" : discovery.state === "offline" ? "offline" : "unknown";
  const model = discovery.state === "online" ? defaultModel(discovery.agents) : "";
  // Context Sharing does not gate this: only the rated prompt and reply go, on a click.
  const feedbackUrl = discovery.state === "online" && advertisesFeedback(pickAgent(discovery.agents, ritaUrl)) ? ritaUrl : null;
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPaneOpen(true);
    return () => setPaneOpen(false);
  }, [setPaneOpen]);

  // A sendToAgent click lands in the draft; the user reads it and presses send.
  useEffect(() => {
    if (pendingMessage === null) return;
    setDraft(pendingMessage);
    useChatStore.setState({ pendingMessage: null });
  }, [pendingMessage]);

  useEffect(() => {
    if (notice === null) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const submit = () => {
    const text = draft.trim();
    if (text === "") return;
    // Rita is waiting on a question: what is typed here is the answer to it,
    // unless the question takes only its own choices.
    if (pendingQuestion !== null) {
      if (!pendingQuestion.allowText) return;
      setDraft("");
      answerQuestion(text);
      return;
    }
    // While a turn runs, send() queues the message; a full queue keeps the draft.
    if (running && queueFull) return;
    setDraft("");
    void send(text);
  };

  const copyTrace = async () => {
    try {
      await navigator.clipboard.writeText(turnTraceJson(messages, trail, turnCalls, new Date().toISOString()));
      setNotice("Trace copied");
    } catch {
      setNotice("Copy unavailable; use Export… instead");
    }
  };

  const exportVars = () => {
    const exportedAt = new Date().toISOString();
    const title = chatTitle(messages);
    return { markdown: chatToMarkdown(messages, calls, exportedAt), title, filename: chatFilename(title, exportedAt), exportedAt };
  };

  const doExport = async () => {
    const vars = exportVars();
    try {
      const path = await exportChat(vars.markdown, vars.filename);
      if (path !== null) setNotice(`Exported to ${path}`);
    } catch (err) {
      setNotice(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const doSend = async (target: ShareTarget) => {
    try {
      await sendToTarget(target, exportVars());
      setNotice(`Sent to ${target.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setNotice(`Could not send to ${target.name}: ${message}`);
      void logError(`share target ${target.name}: ${message}`);
    }
  };

  return (
    <div className="chat-pane">
      <header className="chat-header">
        <span className={`chat-presence chat-presence-${presence}`} role="img" aria-label={PRESENCE_LABEL[presence]} />
        <h3>
          Rita
          {model !== "" ? (
            <span className="chat-model" title="Model Rita answers with">
              {model}
            </span>
          ) : null}
        </h3>
        <button
          type="button"
          className="card-action chat-pin"
          aria-label="Lock"
          aria-pressed={pinned}
          title={pinned ? "Unlock" : "Lock"}
          onClick={togglePinned}
        >
          <LockGlyph locked={pinned} />
        </button>
        <details className="chat-menu">
          <summary aria-label="Chat menu">⋯</summary>
          <button type="button" onClick={() => void doExport()}>
            Export…
          </button>
          {shareTargets.map((t) => (
            <button key={t.id} type="button" onClick={() => void doSend(t)}>
              Send to {t.name}
            </button>
          ))}
          <button type="button" onClick={() => void clear()}>
            Clear
          </button>
        </details>
      </header>
      {notice !== null ? (
        <p className="chat-notice" role="status">
          {notice}
        </p>
      ) : null}
      <div className="chat-body">
        <ChatMessages messages={messages} feedbackUrl={feedbackUrl} running={running} />
        <StatusTrail trail={trail} running={running} onCopy={() => void copyTrace()} />
        {pendingTool !== null ? (
          <div className="chat-bubble chat-confirm" role="group" aria-label="Confirm tool call">
            <p>
              Run <code>{pendingTool.tool}</code> on <strong>{pendingTool.label}</strong> ({pendingTool.url})?
            </p>
            <pre>{JSON.stringify(pendingTool.args, null, 2)}</pre>
            <button type="button" onClick={() => resolveTool(true)}>
              Run
            </button>
            <button type="button" onClick={() => resolveTool(false)}>
              Deny
            </button>
          </div>
        ) : null}
        {pendingQuestion !== null ? (
          <div className="chat-bubble chat-confirm chat-question" role="group" aria-label="Rita's question">
            <p>{pendingQuestion.question}</p>
            {pendingQuestion.options.map((option) => (
              <button key={option} type="button" onClick={() => answerQuestion(option)}>
                {option}
              </button>
            ))}
            {pendingQuestion.allowText ? <p className="chat-question-hint">Or type your answer below and press Enter.</p> : null}
            <button type="button" onClick={() => answerQuestion(null)}>
              Skip
            </button>
          </div>
        ) : null}
        <Sources citations={citations} cards={dashboard?.tabs.flatMap((t) => t.cards) ?? []} widgets={citedWidgets(turnCalls, mcpServers, registry)} />
        {promptSuggestions && suggestions.length > 0 ? (
          <div className="chat-suggestions">
            {suggestions.map((s) => (
              <button key={s} type="button" disabled={running} onClick={() => void send(s)}>
                {s}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <footer className="chat-footer">
        {error !== null ? (
          <p className="chat-error" role="alert">
            {error}
          </p>
        ) : null}
        {queued.length > 0 ? (
          <ul className="chat-queued" aria-label="Queued messages">
            {queued.map((text, i) => (
              <li key={`${i}:${text}`}>
                <span title="Sends when Rita finishes this answer">{text}</span>
                <button type="button" aria-label={`Remove queued message ${i + 1}`} onClick={() => unqueue(i)}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <textarea
          aria-label="Message Rita"
          placeholder={pendingQuestion !== null && pendingQuestion.allowText ? "Answer Rita…" : running ? (queueFull ? "Queue is full…" : "Queue a follow-up…") : "Ask Rita…"}
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => onInputFocus(true)}
          onBlur={() => onInputFocus(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {running ? (
          <>
            {pendingQuestion === null || pendingQuestion.allowText ? (
              <button type="button" disabled={draft.trim() === "" || (pendingQuestion === null && queueFull)} onClick={submit}>
                {pendingQuestion === null ? "Queue" : "Answer"}
              </button>
            ) : null}
            <button type="button" onClick={abort}>
              Stop
            </button>
          </>
        ) : (
          <button type="button" disabled={draft.trim() === ""} onClick={submit}>
            Send
          </button>
        )}
      </footer>
    </div>
  );
}
