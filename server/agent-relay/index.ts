// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Starts the agent relay from the environment:
 *
 *   BDOBB_RELAY_APP_TOKEN      the app's token (24+ characters)
 *   BDOBB_RELAY_AGENT_TOKENS   name=token,name=token (each token 24+ characters)
 *   BDOBB_RELAY_HOST           default 127.0.0.1; 0.0.0.0 inside a container
 *   BDOBB_RELAY_PORT           default 8787
 *
 * It serves plain HTTP. Put it behind the tailnet or a TLS proxy: the tokens
 * travel in a header, and a web app served over https can only reach an https
 * relay.
 */
import { createRelay, parseAgents } from "./relay";

const appToken = process.env.BDOBB_RELAY_APP_TOKEN ?? "";
const agents = parseAgents(process.env.BDOBB_RELAY_AGENT_TOKENS ?? "");
const host = process.env.BDOBB_RELAY_HOST ?? "127.0.0.1";
const port = Number(process.env.BDOBB_RELAY_PORT ?? "8787");

try {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("BDOBB_RELAY_PORT must be a port number");
  const relay = createRelay({ appToken, agents, log: (line) => console.log(`${new Date().toISOString()} ${line}`) });
  relay.server.listen(port, host, () => console.log(`bdobb agent relay listening on http://${host}:${port} for ${agents.map((a) => a.name).join(", ")}`));
  const stop = () => void relay.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} catch (err) {
  // Never echo a token: the message names the variable and the rule only.
  console.error(`bdobb agent relay: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
}
