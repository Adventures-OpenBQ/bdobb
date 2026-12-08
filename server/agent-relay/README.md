# Agent relay

Lets an outside agent (Claude Code, Codex, or any MCP client) use a running BDOBB's tools: read the dashboards, add and arrange cards, change parameters.

BDOBB's tools run inside the app, under your own session, and the app cannot accept connections: a browser tab and an iPad never can. So both sides connect out to this small service, which you run next to Rita:

```
agent  --POST /mcp (MCP Streamable HTTP, Bearer agent token)-->  relay
app    --GET /app/events + POST /app/* (Bearer app token)----->  relay
```

The relay holds no dashboard state and runs no tool. It forwards a tool call to the app and returns the app's answer.

## What an agent can and cannot do

- It gets `list_dashboards` and `get_dashboard` to read layout, then Rita's dashboard editing tools (`add_widget`, `set_widget_params`, `move_widget`, and the rest).
- Rita's conversation and data tools (`ask_user`, `read_result`, `describe_table`, `arrange_table`) are not exposed. The table tools return source samples or calculated rows, so they stay inside Rita's context-sharing controls.
- It cannot read the data inside a card. This version exposes layout and editing only.
- Every change lands in the app's Undo bar, as Rita's changes do.
- Tools that would point a card at a web address still need a confirmation only Rita's pane can show, so they refuse here.

## Who is allowed

Three checks, in order:

1. **The agent's token.** Each agent has its own, named in the relay's configuration. The name is what the app shows.
2. **Your answer in the app.** Each MCP session an agent opens appears in BDOBB as a prompt: Allow or Deny. Nothing runs until you allow it; the agent's first call waits up to two minutes for your answer.
3. **The app's own memory.** BDOBB keeps the sessions you allowed in memory and refuses a call for any other, whatever the relay says. An approval ends when the app closes, and you can revoke one at any time in **AI Library → Agents**.

A relay that is compromised can therefore send the app tool calls only for sessions you allowed in this run of the app, and only the tools the app offers.

## Run it

Build the single-file bundle from the repository root, then run it with Node 22 or later:

```sh
pnpm agent-relay:build
BDOBB_RELAY_APP_TOKEN=<24+ characters> \
BDOBB_RELAY_AGENT_TOKENS=claude-code=<24+ characters>,codex=<24+ characters> \
node server/agent-relay/dist/relay.mjs
```

| Variable | Meaning |
|---|---|
| `BDOBB_RELAY_APP_TOKEN` | The token BDOBB uses. At least 24 characters. |
| `BDOBB_RELAY_AGENT_TOKENS` | `name=token` pairs, comma separated. Each token at least 24 characters, all different. |
| `BDOBB_RELAY_HOST` | Address to listen on. Default `127.0.0.1`; the container image sets `0.0.0.0`. |
| `BDOBB_RELAY_PORT` | Default `8787`. |

Generate tokens with `openssl rand -base64 32`. The relay refuses to start on a short, repeated or missing token, and never prints one.

As a container:

```sh
pnpm agent-relay:build
docker build -t bdobb-agent-relay server/agent-relay
docker run -d --name bdobb-agent-relay -p 8787:8787 \
  -e BDOBB_RELAY_APP_TOKEN=... -e BDOBB_RELAY_AGENT_TOKENS=claude-code=... \
  bdobb-agent-relay
```

The relay serves plain HTTP. Put it on the tailnet or behind a TLS proxy: the tokens travel in a header, and a BDOBB served over https can only reach an https relay. `GET /health` answers without a token and says whether the app is connected.

## Connect BDOBB

**AI Library → Agents → Outside agents**: enter the relay's address, choose Done, then enter the app token. The status reads Connected once the app holds its stream. One BDOBB connects at a time; a second one takes the stream and the first says so.

## Connect an agent

Point the MCP client at `<relay address>/mcp` over HTTP with the header `Authorization: Bearer <that agent's token>`. For a client that reads an `.mcp.json`:

```json
{
  "mcpServers": {
    "bdobb": {
      "type": "http",
      "url": "https://relay.example/mcp",
      "headers": { "Authorization": "Bearer <agent token>" }
    }
  }
}
```

Check your client's own documentation for where this goes. BDOBB must be open for a call to succeed: with the app closed, the agent is told so.

## Develop

```sh
pnpm agent-relay:test        # the relay over real HTTP, and the relay joined to the app's client
pnpm agent-relay:typecheck
```
