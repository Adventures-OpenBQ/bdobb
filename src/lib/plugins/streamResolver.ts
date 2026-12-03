// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Maps a stream name to the ticketed socket address the relay opens. Its errors reach the frame verbatim, so they
// never carry a URL, host, ticket or credential.
import { applyAuthQuery, buildWidgetWsUrl, joinUrl, ticketedWsUrl } from "../dataClient";
import type { BackendConfig, WidgetDef } from "../types";
import { TA_SNAPSHOT_PARAMS } from "./commands";
import { COMMAND_TIMEOUT_MS } from "./limits";
import { CommandError } from "./protocol";
import type { StreamResolver } from "./streams";

// Below COMMAND_TIMEOUT_MS: a timed-out open command must not leave a socket opening behind it in one of the card's slots.
const RESOLVE_TIMEOUT_MS = COMMAND_TIMEOUT_MS - 2000;

export type StreamResolverDeps = {
  cardBackend: () => BackendConfig | undefined;
  findChartStreamBackend: () => { backend: BackendConfig; widget: WidgetDef } | undefined;
};

// ticketedWsUrl takes no signal (its own deadline equals COMMAND_TIMEOUT_MS), so the wait is raced here instead.
async function ticketed(backend: BackendConfig, url: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CommandError("unavailable", "The stream is not available")), RESOLVE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([ticketedWsUrl(backend, url), expired]);
  } finally {
    clearTimeout(timer);
  }
}

export function createStreamResolver(deps: StreamResolverDeps): StreamResolver {
  return async (name, params) => {
    try {
      return await resolveStream(deps, name, params);
    } catch (err) {
      // A malformed backend URL throws a platform error that may quote the URL; the frame sees a fixed message instead.
      throw err instanceof CommandError ? err : new CommandError("unavailable", "The stream is not available");
    }
  };
}

async function resolveStream({ cardBackend, findChartStreamBackend }: StreamResolverDeps, name: string, params: Record<string, string>) {
  if (name === "chart-stream") {
    // The view goes in the subscribe frame, so params are not read here.
    const found = findChartStreamBackend();
    const url = found && buildWidgetWsUrl(found.backend, found.widget);
    if (!found || !url) throw new CommandError("unavailable", "No live chart backend is online");
    return { url: await ticketed(found.backend, url), twoWay: true };
  }
  if (name === "study-series") {
    const backend = cardBackend();
    if (!backend) throw new CommandError("unavailable", "The chart has no connected backend");
    const target = new URL(joinUrl(backend.baseUrl, "ta_series_ws"));
    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    for (const [key, value] of Object.entries(params)) {
      if (!TA_SNAPSHOT_PARAMS.includes(key)) throw new CommandError("invalid_args", "Unexpected stream parameter");
      if (value !== "") target.searchParams.set(key, value);
    }
    return { url: await ticketed(backend, applyAuthQuery(target, backend).toString()), twoWay: false };
  }
  throw new CommandError("out_of_scope", "Unknown stream");
}
