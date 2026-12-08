// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { create } from "zustand";
import { capContent } from "../lib/agent/execute";
import { LOCAL_TOOLS, executeLocalTool } from "../lib/agent/localTools";
import {
  RelayHttpError,
  readRelayEvents,
  relayBase,
  relayDecide,
  relayHello,
  relayResult,
  relayTools,
  type RelayCall,
  type RelayEvent,
  type RelaySession,
} from "../lib/agent/relayClient";
import { RELAY_READ_TOOLS, runRelayReadTool } from "../lib/agent/relayReadTools";
import { isRecord } from "../lib/isRecord";
import { logError } from "../lib/logger";
import { keyMaintBackendIds } from "../lib/providerKeys";
import { useBackendsStore } from "./backendsStore";
import { useDashboardStore } from "./dashboardStore";
import { useWidgetRegistryStore } from "./widgetRegistryStore";

/**
 * Outside agents: the app's connection to the agent relay, the sessions
 * agents have opened, and which of them the user has allowed.
 *
 * The app is the authority on who may call its tools. `allowed` is this
 * app's own memory of the sessions the user said yes to, kept only while the
 * app runs: a call for any other session is refused here, whatever the relay
 * believes. So an approval ends with the app, and a session the relay still
 * lists as allowed after a restart is asked about again.
 */
export type RelayStatus = "off" | "connecting" | "online" | "error";

type State = {
  status: RelayStatus;
  /** Why the status is "error", in words for the Agents tab. */
  message: string | null;
  sessions: RelaySession[];
  /** The relay this store is connected (or connecting) to; "" when off. */
  url: string;
  start: (url: string, token: string) => void;
  stop: () => void;
  /** Allow or deny a session; denying an allowed one revokes it. */
  decide: (id: string, allow: boolean) => Promise<void>;
};

/** The wait before reconnecting, by failed attempt. */
export const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];

type Deps = {
  fetchImpl: typeof fetch;
  runTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};

const defaults: Deps = {
  fetchImpl: (...args) => fetch(...args),
  // A local tool of the same name wins (relayTools), so the reading tools
  // are tried only for a name the local tools do not have.
  runTool: async (name, args) => {
    if (!LOCAL_TOOLS.some((t) => t.name === name)) {
      const read = runRelayReadTool(name, args, {
        dashboards: useDashboardStore.getState().dashboards,
        activeId: useDashboardStore.getState().activeId,
        findWidget: useWidgetRegistryStore.getState().find,
        backendName: (id) => useBackendsStore.getState().backends.find((b) => b.id === id)?.name,
        keyMaintBackends: keyMaintBackendIds(useWidgetRegistryStore.getState().widgets),
      });
      if (read !== null) return read;
    }
    return executeLocalTool(name, args);
  },
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    }),
};
let deps: Deps = defaults;
/** Tests substitute the network, the tool runner and the clock. */
export function setAgentRelayDeps(next: Partial<Deps> | null): void {
  deps = next === null ? defaults : { ...defaults, ...next };
}

type Connection = { base: string; token: string; controller: AbortController };
let connection: Connection | null = null;
const isCurrent = (candidate: Connection) => connection === candidate && !candidate.controller.signal.aborted;
const allowed = new Set<string>();
/** Calls run one at a time, in arrival order: each edits the same stores. */
let queue: Promise<void> = Promise.resolve();

export const useAgentRelayStore = create<State>((set, get) => {
  const offered = () => new Set(relayTools(RELAY_READ_TOOLS).map((t) => t.name));

  /** What this app holds for a session: the relay's word is not an approval. */
  const local = (s: RelaySession): RelaySession => ({ ...s, state: allowed.has(s.id) ? "allowed" : s.state === "denied" ? "denied" : "pending" });

  async function answer(call: RelayCall, candidate: Connection): Promise<void> {
    if (!isCurrent(candidate)) return;
    let text: string;
    let isError = false;
    if (!allowed.has(call.session)) {
      text = "The user has not allowed this session in BDOBB. Ask them to answer the prompt in the app, then try again.";
      isError = true;
    } else if (!offered().has(call.tool)) {
      text = `unknown tool ${call.tool}`;
      isError = true;
    } else {
      try {
        const result = await deps.runTool(call.tool, call.arguments);
        isError = isRecord(result.error);
        text = capContent(result);
      } catch (err) {
        isError = true;
        text = `The tool failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    if (!isCurrent(candidate)) return;
    try {
      await relayResult(candidate.base, candidate.token, call.id, text, isError, deps.fetchImpl);
    } catch (err) {
      // The relay stopped waiting (a timeout, a revoke) or is gone. The tool
      // has run either way; its change is in the Undo bar.
      void logError(`agent relay: could not return a result: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function onEvent(event: RelayEvent, candidate: Connection): "stop" | void {
    if (!isCurrent(candidate)) return "stop";
    if (event.type === "replaced") {
      connection = null;
      allowed.clear();
      candidate.controller.abort();
      set({ status: "error", message: "Another BDOBB connected to this relay. Turn Outside agents off and on to take over here.", sessions: [] });
      return "stop";
    }
    if (event.type === "ready") {
      const ids = new Set(event.sessions.map((s) => s.id));
      for (const id of [...allowed]) if (!ids.has(id)) allowed.delete(id);
      set({ status: "online", message: null, sessions: event.sessions.map(local) });
    } else if (event.type === "session") {
      set({ sessions: [...get().sessions.filter((s) => s.id !== event.session.id), local(event.session)] });
    } else if (event.type === "session_end") {
      allowed.delete(event.id);
      set({ sessions: get().sessions.filter((s) => s.id !== event.id) });
    } else {
      const call = event.call;
      queue = queue.then(() => answer(call, candidate));
    }
  }

  async function run(candidate: Connection): Promise<void> {
    const { base, token, controller } = candidate;
    const signal = controller.signal;
    let attempt = 0;
    while (isCurrent(candidate)) {
      try {
        set({ status: "connecting" });
        await relayHello(base, token, relayTools(RELAY_READ_TOOLS), deps.fetchImpl, signal);
        if (!isCurrent(candidate)) return;
        await readRelayEvents(
          base,
          token,
          (event) => {
            attempt = 0;
            onEvent(event, candidate);
          },
          signal,
          deps.fetchImpl,
        );
        if (!isCurrent(candidate)) return;
        set({ status: "error", message: "The relay closed the connection. Reconnecting…" });
      } catch (err) {
        if (!isCurrent(candidate)) return;
        const refused = err instanceof RelayHttpError && err.status === 401;
        set({ status: "error", message: err instanceof RelayHttpError ? err.message : `Cannot reach the relay. ${err instanceof Error ? err.message : String(err)}`, sessions: [] });
        // A wrong token will not become right by asking again.
        if (refused) return;
      }
      await deps.sleep(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)], signal);
      attempt++;
    }
  }

  return {
    status: "off",
    message: null,
    sessions: [],
    url: "",

    start: (url, nextToken) => {
      const base = relayBase(url);
      if (base === get().url && nextToken === connection?.token && connection !== null) return;
      get().stop();
      if (base === "") return;
      if (nextToken === "") {
        set({ status: "error", message: "Enter the relay's app token.", url: base });
        return;
      }
      const candidate = { base, token: nextToken, controller: new AbortController() };
      connection = candidate;
      set({ url: base, status: "connecting", message: null, sessions: [] });
      void run(candidate);
    },

    stop: () => {
      connection?.controller.abort();
      connection = null;
      allowed.clear();
      set({ status: "off", message: null, sessions: [], url: "" });
    },

    decide: async (id, allow) => {
      const candidate = connection;
      if (candidate === null || !isCurrent(candidate) || !get().sessions.some((s) => s.id === id)) return;
      // Locally first: from this line on, a call for the session is answered
      // by this decision whether or not the relay hears it.
      if (allow) allowed.add(id);
      else allowed.delete(id);
      set({ sessions: get().sessions.map((s) => (s.id === id ? { ...s, state: allow ? "allowed" : "denied" } : s)) });
      try {
        await relayDecide(candidate.base, candidate.token, id, allow, deps.fetchImpl);
      } catch (err) {
        if (!isCurrent(candidate)) return;
        if (allow) {
          // The relay never heard the yes, so it will not forward anything:
          // show the session as still waiting rather than as allowed.
          allowed.delete(id);
          set({ sessions: get().sessions.map((s) => (s.id === id ? { ...s, state: "pending" } : s)) });
        }
        set({ message: `Could not tell the relay. ${err instanceof Error ? err.message : String(err)}` });
      }
    },
  };
});

/** Tests: back to off, nothing allowed, no queue. */
export function resetAgentRelayStore(): void {
  useAgentRelayStore.getState().stop();
  queue = Promise.resolve();
}

/** Tests: resolves once every call received so far has been answered. */
export const agentRelayIdle = (): Promise<void> => queue;
