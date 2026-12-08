# Agent relay: BDOBB as an MCP server (design)

Date: 2026-12-07

## Goal

Let an outside agent (Claude Code, Codex, any MCP client) operate a running BDOBB through the tools Rita already uses, without the app holding a listening port and without the agent holding the user's credentials.

## Decisions (from the owner)

1. **Relay first, in-app listener later.** A small self-hosted service both sides connect out to, so the web app, the desktop app and the iPad app all work. A localhost listener inside the desktop shell is a later, second transport.
2. **Approve each connection once, then rely on Undo.** The user allows or denies each agent session in the app. An allowed session's changes go to the Undo bar, as Rita's do. No per-call confirmation.
3. **Lands on main and is carried to v6 through v10**, the lines that have Rita's local tools.

## Shape

```
MCP client --POST /mcp, Bearer agent token--> relay <--SSE + POST, Bearer app token-- BDOBB
```

- `server/agent-relay/relay.ts`: Node, standard library only. MCP Streamable HTTP with JSON answers (`initialize`, `tools/list`, `tools/call`, `ping`, notifications, `DELETE`). No server-initiated stream.
- `src/lib/agent/relayClient.ts`: the app's side of the wire. Registers tools, reads the event stream, posts results and decisions. Validates every event's shape.
- `src/stores/agentRelayStore.ts`: connection state, sessions, the allowed set, and the one-at-a-time call queue that runs `executeLocalTool`.
- `src/lib/agent/relayReadTools.ts`: `list_dashboards` and `get_dashboard`. Rita is sent the dashboard with each message; an MCP client is sent nothing, so it needs these to see what exists and learn card ids.
- `src/hooks/useAgentRelay.ts`, `src/components/ai/OutsideAgents.tsx`, `src/components/rita/AgentAccessPrompt.tsx`: wiring and UI.

## Trust

- Tokens: one for the app, one per agent, all at least 24 characters, compared in constant time. The agent's configured name is what the app shows.
- The app is the authority. It keeps the allowed sessions in memory only, refuses a call for any other session, and refuses a tool it does not offer. An approval ends with the app; a session the relay still calls allowed after a restart is asked about again.
- `agentRelayUrl` is set by hand in the AI Library only. It is excluded from the settings bundle and the AI Library file, so a file someone hands the user cannot turn outside agents on or repoint them. The app token is stored with the MCP tokens, never in settings.
- CORS is open because access is by bearer token and never by cookie.
- One app stream at a time. A second BDOBB takes the stream; the first stops and says so rather than trading it back and forth.

## Limits of this version

- No card data: layout and editing only. `get_widget_data` depends on the turn-scoped fetcher in `chatStore` and is left for a follow-up.
- `ask_user` is not offered. Tools that need the Run/Deny prompt (pointing a card at a URL) refuse.
- No per-agent tool restrictions; an allowed session gets every offered tool.
- The relay keeps sessions in memory: restarting it ends them.

## Later

- The in-app localhost listener for the desktop app.
- Card data for outside agents, gated by Context sharing.
- A visible mark on a card while an outside agent is changing it.
