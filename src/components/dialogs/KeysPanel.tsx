// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchWidgetData, putProviderKey, testProviderKey } from "../../lib/dataClient";
import { logError } from "../../lib/logger";
import { seedParams } from "../../lib/params";
import { deriveProvider, type View } from "../../lib/providerAvailability";
import type { KeyCheck } from "../../lib/providerKeys";
import { useBackendsStore } from "../../stores/backendsStore";
import { useWidgetRegistryStore } from "../../stores/widgetRegistryStore";
import { ProviderDashboard } from "../keys/ProviderDashboard";
import { ProviderDetailsDialog } from "../keys/ProviderDetailsDialog";
import { ErrorState } from "../renderers/ErrorState";
import { isKeysPayload, keysRows, type DiagnosticCode } from "../renderers/KeysRenderer";

type Status = "loading" | "ready" | "error";

/**
 * Provider-key management as a Settings section. Discovers the key-maint
 * backend as the one serving a `keys`-type widget. (providerKeysStore finds
 * the same service by a different handle — the `provider_api_keys` table
 * widget id — because key-maint serves both.) Fetches status cheaply on
 * mount, and only contacts vendors (`run_tests=true`) on an explicit Refresh
 * (ProviderDashboard's "Check all") or after a successful key submit.
 *
 * Renders ProviderDashboard (the summary tiles + card grid) in place of the
 * v3 `.keys-table`, with per-provider detail in ProviderDetailsDialog. v3's
 * providerKeysStore has no applyKeyMaintRows hand-off -- that Library badge
 * bridge is a v4 feature -- so a probed row never leaves this component.
 *
 * Since v3.0.3 the panel is bound to ONE backend, chosen by the Settings
 * dialog (serviceSettingsEntries in src/lib/settingsSections.ts): a settings
 * widget with `ui: { app: "keys" }`, or on an older stack the `keys` widget
 * itself, names the backend, and this panel reads that backend's `keys`
 * widget. Several key-maint backends therefore give one panel each, where
 * the panel used to show only the first one found. With no key-maint
 * backend there is no Keys section at all.
 */
export function KeysPanel({ backendId }: { backendId: string }) {
  const widget = useWidgetRegistryStore((s) =>
    s.widgets.find((w) => w.type === "keys" && w.backendId === backendId),
  );
  const backend = useBackendsStore((s) => s.backends.find((b) => b.id === backendId));

  const [status, setStatus] = useState<Status>("loading");
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [view, setView] = useState<View>({ filter: "all", sort: "name-asc" });
  const [detailsId, setDetailsId] = useState<string | null>(null); // Provider.id, not env_var

  // A post-submit status read belongs to the same connected panel as its PUT.
  const readOwner = useRef<{
    backend: typeof backend;
    widget: typeof widget;
    controller?: AbortController;
    tests: Map<string, symbol>;
  } | null>(null);
  // Whether ANY load has ever reached "ready". Only the first load has
  // nothing to fall back to — see the catch branch below.
  const hasLoaded = useRef(false);

  const load = useCallback(
    async (runTests: boolean) => {
      const owner = readOwner.current;
      if (!widget || !backend || !owner || owner.backend !== backend || owner.widget !== widget) return;
      owner.tests.clear();
      owner.controller?.abort();
      const controller = new AbortController();
      owner.controller = controller;
      const { signal } = controller;
      const params = { ...seedParams(widget), run_tests: runTests ? "true" : "false" };
      try {
        const payload = await fetchWidgetData(backend, widget, params, undefined, { signal });
        if (signal.aborted) return;
        setData(payload);
        setStatus("ready");
        setError(null);
        setRefreshFailed(false);
        hasLoaded.current = true;
      } catch (err) {
        if (signal.aborted) return;
        void logError(`keys status fetch failed for ${widget.id} on ${backend.name}: ${err}`);
        // Only the FIRST load has nothing to fall back to. A refresh/re-probe
        // that fails leaves the last-good rows on screen: tearing the panel
        // down after a successful PUT would hide the restart notice for a
        // key that WAS written.
        if (!hasLoaded.current) {
          setError(err instanceof Error ? err.message : String(err));
          setStatus("error");
        } else {
          setRefreshFailed(true);
        }
      }
    },
    [widget, backend],
  );

  // Plain GET /keys: key-maint reads its own environment, no vendor is
  // contacted. Re-runs (fresh) if the key-maint backend changes while open.
  useEffect(() => {
    const owner: NonNullable<typeof readOwner.current> = { backend, widget, tests: new Map() };
    readOwner.current = owner;
    hasLoaded.current = false;
    setStatus("loading");
    void load(false);
    return () => {
      readOwner.current = null;
      owner.controller?.abort();
    };
  }, [backend, load, widget]);

  // Re-tests exactly one row (GET {endpoint}/{envVar}/test) and merges only
  // that row's test result in place, so Details' Test/Retest never fans out
  // to every other vendor the way a full probe does. Carries kind/code/
  // checked_at through (I2), not just result/detail, so a fresh Test's
  // diagnostic reaches ProviderDetailsDialog's connectivity block.
  async function testKey(envVar: string) {
    const owner = readOwner.current;
    if (!widget || !backend || !owner || owner.backend !== backend || owner.widget !== widget) return;
    owner.controller?.abort();
    const request = Symbol();
    owner.tests.set(envVar, request);
    const current = () => readOwner.current === owner && owner.tests.get(envVar) === request;
    try {
      const reply = (await testProviderKey(backend, widget, envVar)) as {
        result?: string;
        detail?: string;
        kind?: "credential" | "connectivity";
        code?: string;
        checked_at?: string;
        test?: unknown;
        checks?: unknown;
      };
      if (!current()) return;
      // key-maint answers {checks, test}; an older backend answered one flat
      // check. Either way only this row changes.
      const flat = typeof reply.test === "object" && reply.test !== null ? (reply.test as typeof reply) : reply;
      const checks = Array.isArray(reply.checks)
        ? (reply.checks.filter((c) => typeof c === "object" && c !== null) as KeyCheck[])
        : undefined;
      setData((prev: unknown) => {
        if (!current() || !isKeysPayload(prev)) return prev;
        return {
          ...prev,
          rows: (keysRows(prev) ?? []).map((row) =>
            row.env_var === envVar
              ? {
                  ...row,
                  test: {
                    result: flat.result ?? "",
                    detail: flat.detail ?? "",
                    kind: flat.kind,
                    // An unrecognised code is dropped by deriveProvider's guard, so
                    // this cast never widens a bad value onto the screen.
                    code: flat.code as DiagnosticCode | undefined,
                    checked_at: flat.checked_at,
                  },
                  // A flat reply carries no checks: keep the row's, as before.
                  ...(checks !== undefined ? { checks } : {}),
                }
              : row,
          ),
        };
      });
    } catch (err) {
      await logError(`key test failed for ${envVar}: ${err}`);
    }
  }

  // PUT {endpoint}/{envVar} with the value in the body (never a query
  // param, never logged), then re-probes so the row reflects the new key.
  // The submitted value itself never appears in any log line here — only
  // envVar (a variable name, not a secret) and the caught error, whose
  // message dataClient already builds solely from the server's own response.
  async function submitKey(envVar: string, value: string): Promise<{ restart_required?: boolean }> {
    if (!widget || !backend) throw new Error("key-maint backend is not connected");
    const owner = readOwner.current;
    try {
      const result = (await putProviderKey(backend, widget, envVar, value)) as {
        restart_required?: boolean;
      };
      if (readOwner.current === owner) await load(true);
      return result;
    } catch (err) {
      await logError(`key submit failed for ${envVar}: ${err}`);
      throw err;
    }
  }

  // Cheap and safe on null data: keysRows(null) returns null → []. Computed
  // here, before the early returns below, because hooks must never run after
  // a conditional return.
  const rows = useMemo(() => keysRows(data) ?? [], [data]);
  const tier = isKeysPayload(data) ? data.tier : 0;
  const detailsProvider = useMemo(
    () => (detailsId === null ? null : rows.map(deriveProvider).find((p) => p.id === detailsId) ?? null),
    [rows, detailsId],
  );

  // The dialog only builds a Keys section for a configured backend that
  // serves a keys widget (serviceSettingsEntries), so this is reachable only
  // for the one render between a discovery change and the dialog dropping
  // the section -- there is nothing to say, so nothing is drawn.
  if (!widget || !backend) return null;
  if (status === "loading") return <p className="empty-state">Loading…</p>;
  if (status === "error") {
    return <ErrorState message={error ?? "Request failed"} onRetry={() => void load(false)} />;
  }
  return (
    <>
      {refreshFailed ? (
        <p className="keys-refresh-error" role="status">
          Refresh failed. Showing the last known key status.
        </p>
      ) : null}
      <ProviderDashboard
        rows={rows}
        view={view}
        onViewChange={setView}
        onProbe={() => void load(true)}
        onOpenDetails={(p) => setDetailsId(p.id)}
      />
      {detailsProvider !== null ? (
        <ProviderDetailsDialog
          provider={detailsProvider}
          tier={tier}
          backendName={backend.name}
          onClose={() => setDetailsId(null)}
          onTest={(envVar) => void testKey(envVar)}
          onSubmit={submitKey}
        />
      ) : null}
    </>
  );
}
