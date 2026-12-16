// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useRef, useState } from "react";
import { acquisitionParams } from "../lib/widgetData/sources";
import type { BackendAcquisition } from "../lib/widgetData/chartRecipes/financialEvidence";
import { backendScope, currentBackendScope, tagBackendResult } from "../lib/linkedSql/trust";
import { fetchesData } from "../lib/builtins";
import { peekWidgetCalendars } from "../lib/calendars/bundles";
import { fetchWidgetData, retryAfterSeconds, requestsTheme } from "../lib/dataClient";
import type { AnswerProvenance } from "../lib/dataClient";
import { fetchStatementData } from "../lib/statementSource";
import { cronMatches, cronNext, parseCron, type Cron } from "../lib/cron";
import { logError } from "../lib/logger";
import { paramsKey, wireParams } from "../lib/params";
import { dataBounds } from "../lib/dataBounds";
import { isPeriodType, namesBounds } from "../lib/dateExpressions";
import type { BackendConfig, Dashboard, DashboardCard, WidgetDef } from "../lib/types";
import { isBackendTable } from "../lib/tableExecution/eligibility";
import { tableExecutionStore, type BackendRequest, type RunQuestion } from "../stores/tableExecutionStore";
import { useBackendsStore } from "../stores/backendsStore";
import { useDashboardStore } from "../stores/dashboardStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useWidgetRegistryStore } from "../stores/widgetRegistryStore";
import { msToNextMinute, useMinuteTick } from "./useMinuteTick";
import { useResolvedTheme } from "./useResolvedTheme";
import type { TradingCalendars } from "./useTradingCalendar";

type Status = "loading" | "ready" | "error" | "unresolved" | "incomplete";

/**
 * Params the endpoint refuses to answer without (`optional: false`) that
 * have no value yet. Fetching with one empty only earns a 422 per refresh —
 * the intrinio reported-financials widget logged 26 in one session — so the
 * card waits for the user instead. Hidden params carry their own values.
 */
export function missingRequiredParams(
  widget: { params: Array<{ paramName: string; label?: string; optional?: boolean; show?: boolean }> },
  params: Record<string, string>,
): string[] {
  return widget.params
    .filter((p) => p.optional === false && p.show !== false && (params[p.paramName] ?? "") === "")
    .map((p) => p.label ?? p.paramName);
}

/**
 * setTimeout stores its delay in a signed 32-bit int: anything above this
 * overflows and fires immediately, so "every 35 days" would become a hot
 * loop. Clamping is the safe direction — the card refreshes sooner than the
 * manifest asked, never in a spin.
 */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * How long between automatic refreshes, in milliseconds, or undefined for
 * "do not poll". The widget's own `refetchInterval` wins whenever it is a
 * positive number — only 1 of the 287 widgets on the reference backend
 * declares one, and 26 declare `false`. `false` is a boolean, so the
 * `typeof === "number"` test rejects it outright and it falls through to the
 * setting; nothing here ever sees a NaN.
 */
export function refreshIntervalMs(
  widget: WidgetDef,
  autoRefreshMinutes: number | undefined,
): number | undefined {
  // A cron schedule replaces the interval outright: neither the manifest's
  // number nor the user's setting applies (see the cron timer below).
  if (widget.refetchCron !== undefined) return undefined;
  if (typeof widget.refetchInterval === "number" && widget.refetchInterval > 0) {
    return Math.min(widget.refetchInterval, MAX_TIMEOUT_MS);
  }
  // An explicit `false` is the manifest's only way to say "do not poll this":
  // it opts the widget out of the user's interval too. Manual Refresh and
  // refresh-all are unaffected.
  if (widget.refetchInterval === false) return undefined;
  if (autoRefreshMinutes === undefined) return undefined;
  return Math.min(autoRefreshMinutes * 60_000, MAX_TIMEOUT_MS);
}

/** An agent read uses the table owner's wire safeguards when a dashboard owns the source. */
export type ArmedRequest = Pick<RunQuestion, "params" | "fiscalYearEnd"> & { progress?: RunQuestion["progress"] };
/** Other Run-button widgets publish their request for the lifetime of the mount. */
const armedRequests = new Map<string, ArmedRequest>();
export function armedRequestOf(card: DashboardCard, widget: WidgetDef, backend: BackendConfig | undefined, dashboardId?: string): ArmedRequest | undefined {
  if (widget.runButton !== true) return undefined;
  if (dashboardId !== undefined && isBackendTable(card)) {
    return tableExecutionStore.readArmedBackendRequest(dashboardId, card, backend, widget);
  }
  return armedRequests.get(card.id);
}

/**
 * Backend tables keep their last Run in the dashboard runtime across tab handoffs.
 *
 * `runButton` is the widget manifest's own flag, passed straight through: with
 * it, the hook stops keying the fetch on the live params and keys it on the
 * ones the user last ran. `=== true` because the manifest is untrusted JSON
 * and only a literal `true` opts a widget out of automatic execution.
 */
export function useWidgetData(
  card: DashboardCard,
  params: Record<string, string>,
  runButtonOpt?: boolean,
  fiscalYearEnd?: Record<string, number>,
  calendars?: TradingCalendars & { intent?: string },
  /** v5.4.0: the dashboard's exchange, carried into every wireParams this hook runs. */
  exchange?: string,
  backendTableDashboard?: Pick<Dashboard, "id" | "groups" | "groupsDisabled">,
  /** Card headers may own their age tick separately; other embeddings retain it. */
  timeUpdates = true,
) {
  // The explicit descriptor owns acquisition, even when imported card metadata
  // still names a backend widget. Derived cards only signal their runtime here.
  const linked = card.linkedSource !== undefined || card.linkedSql !== undefined;
  const runButton = !linked && runButtonOpt === true;
  const widget = useWidgetRegistryStore((s) => linked ? undefined : s.find(card.backendId, card.widgetId));
  // The RESOLVED widget's backend, not the card's stored one. They differ for
  // exactly one card: an imported one still carrying UNRESOLVED_BACKEND_ID,
  // which names no BackendConfig at all — without this it would resolve its
  // widget and then fail with "Backend not configured" forever.
  const backend = useBackendsStore((s) =>
    linked ? undefined : s.backends.find((b) => b.id === (widget?.backendId ?? card.backendId)),
  );
  const backendStatus = useBackendsStore((s) => linked ? undefined : s.statuses[card.backendId]);
  const autoRefreshMinutes = useSettingsStore((s) => s.settings.autoRefreshMinutes);
  // Listed in the fetch effect's deps below: one bump refetches every card
  // that is currently MOUNTED, which is exactly the active tab's cards.
  const refreshEpoch = useDashboardStore((s) => s.refreshEpoch);
  const intervalMs = widget ? refreshIntervalMs(widget, autoRefreshMinutes) : undefined;
  /**
   * A themed widget's answer depends on the theme: buildWidgetUrl puts the
   * RESOLVED theme on the query string for widgets whose endpoint accepts it,
   * so the backend draws that fragment or that chart for dark or for light.
   * Nothing re-asked when the OS flipped, and the card kept the old rendering
   * until something unrelated happened to refetch it.
   *
   * Read here rather than passed down from WidgetCard: the hook is the only
   * thing that needs it, and threading it through a prop would put a value
   * with no other purpose on every renderer's path.
   *
   * "" for every other type, so this is a constant in their dependency list
   * and a flip costs them nothing: their request carries no theme, and
   * refetching would ask exactly the same question twice.
   */
  const resolved = useResolvedTheme();
  const themeKey = widget && requestsTheme(widget) ? resolved : "";

  const tableDashboardId = backendTableDashboard?.id;
  const [completedRequest, setCompletedRequest] = useState<BackendRequest>();
  const [status, setStatus] = useState<Status>("unresolved");
  const [{ data, acquisition }, setPayload] = useState<{ data: unknown; acquisition?: BackendAcquisition }>({ data: null });
  /** The bounds of the last answer to a request sent WITHOUT bounds. See `bounds`. */
  const [heldBounds, setHeldBounds] = useState<{ min: Date; max: Date } | undefined>(undefined);
  // OBBject warnings from the last successful fetch (e.g. a truncated result).
  const [warnings, setWarnings] = useState<string[]>([]);
  // What the last successful answer said of its own sources and date (an answer envelope); undefined when it said nothing.
  const [provenance, setProvenance] = useState<AnswerProvenance | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  /**
   * The provider's retry wait: Date.now() before which this card's AUTOMATIC
   * triggers send nothing, set when a failed fetch's message ends with the
   * provider's "Retry after N s." (see retryAfterSeconds) and cleared by the
   * next answer or by the countdown below. Per card, deliberately: the
   * provider holds the key for every caller, so each card only needs to know
   * its own answer. Not in the fetch effect's dependencies -- the end of a
   * wait must not be a trigger.
   */
  const [retryNotBefore, setRetryNotBefore] = useState<number | null>(null);
  /** Whole seconds left of that wait, for the Retry button; undefined when there is none. */
  const [retryIn, setRetryIn] = useState<number | undefined>(undefined);
  /** Date.now() of the last successful fetch; null until there is one. */
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  /** The widget's staleTime has passed since fetchedAt. Always false without one. */
  const [dataStale, setDataStale] = useState(false);
  const staleTime = widget?.staleTime;
  /**
   * Date.now() of the last COMPLETED request, success or error — the effect
   * below already tracks this privately to re-arm its timer; it is lifted
   * into state so the header's timer control can colour itself and say how
   * long ago. null until the first completion.
   */
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  // Keep last-good rows only within one connection. Reset before rendering
  // children so an old result cannot be handed back to the table store.
  const backendId = backend?.id ?? card.backendId;
  const generation = useBackendsStore(() => backendScope(backendId).generation);
  const [owner, setOwner] = useState({ backendId, generation });
  if (owner.backendId !== backendId || owner.generation !== generation) {
    setOwner({ backendId, generation });
    setCompletedRequest(undefined);
    setPayload({ data: null });
    setHeldBounds(undefined);
    setError(undefined);
    setWarnings([]);
    setFetchedAt(null);
    setCompletedAt(null);
    setDataStale(false);
    setStatus("loading");
  }
  /**
   * A once-a-minute tick, only so `stalePastInterval` and the "ago" text are
   * re-read while nothing else about the card changes. On the minute
   * boundary (useMinuteTick), so every card's "ago" moves at the same
   * instant. Local/linked tables with no completion time have no age to
   * display. A clock renderer owns its own tick. Keep the existing tick for
   * every other type: date expressions also depend on the current day.
   */
  const noMinuteDisplay = linked || widget?.type === "local_table" ||
    widget?.type === "linked_table" || widget?.type === "clock";
  const minuteTick = useMinuteTick(timeUpdates && (completedAt !== null || !noMinuteDisplay));
  /**
   * runButton only: the params the fetch is keyed on. `null` means "nothing
   * armed yet", and the line below arms it on the first render where the
   * widget has RESOLVED — deliberately not on mount.
   *
   * The distinction decides what a grouped card asks on load. The registry
   * starts empty and is filled by an async discovery sweep, so every card's
   * first renders have no widget; effectiveParams cannot let a group's value
   * win without the widget's declared param list, so `params` on those renders
   * is the card's own stored value — which paramGroups.ts itself calls stale by
   * definition for a grouped param. Arming that would spend the one
   * fetch-on-load on the wrong question and show the card stale before the
   * user had touched anything.
   *
   * The fiscal map is armed WITH the params, in the same places and never
   * apart. WidgetCard derives the map from the live params (a `fy_end`
   * sibling, or a year end templated on the live symbol), so a map that
   * followed the live values would, on its own, refetch the armed params
   * under a year end computed for an un-run edit: a request nobody ran, whose
   * params and map disagree. Armed together, a live map change sends nothing
   * until Run, and what Run sends always pairs the params with the map
   * computed for them. Meaningful only while `armedParams` is non-null.
   *
   * One exception: a send held on a pending fiscal lookup re-arms the map
   * alone when it is released — see the release effect below the fetch
   * effect.
   */
  // v5.4.0 fix round 2: that release now re-arms the params and the map
  // together, so the rule above holds without the exception.
  const [armed, setArmed] = useState<RunQuestion>();
  const armedParams = armed?.params ?? null;
  const armedFiscalYearEnd = armed?.fiscalYearEnd;
  /**
   * v5.4.0 fix round 2: the intent a send was armed under, recorded wherever
   * one is armed (the first arm, Run) and compared when a held send is
   * released — see the release effect. WidgetCard passes it on the hold
   * object; a caller that passes none gets the live params' key, which is
   * the comparison round 1 made and is exact for any card whose params the
   * fiscal map never relabels.
   */
  const intent = calendars?.intent ?? paramsKey(params);
  const armedIntent = armed?.intent;
  const liveQuestion = useCallback((): RunQuestion => ({
    params, fiscalYearEnd, intent, progress: { wire: null, held: false },
    sourceParams: backendTableDashboard ? acquisitionParams(card, backendTableDashboard) : undefined,
  }), [params, fiscalYearEnd, intent, card, backendTableDashboard]);
  const armRequest = useCallback(() => {
    const next = liveQuestion();
    if (tableDashboardId && armed && !tableExecutionStore.replaceArmedBackendRequest(tableDashboardId, card.id, armed, next)) return;
    setArmed(next);
  }, [liveQuestion, armed, tableDashboardId, card.id]);
  useEffect(() => {
    if (!runButton || tableDashboardId !== undefined || armedParams === null) return;
    const entry: ArmedRequest = { params: armedParams, fiscalYearEnd: armedFiscalYearEnd };
    armedRequests.set(card.id, entry);
    // A newer mount may already have replaced this entry.
    return () => {
      if (armedRequests.get(card.id) === entry) armedRequests.delete(card.id);
    };
  }, [runButton, tableDashboardId, card.id, armedParams, armedFiscalYearEnd]);
  /**
   * runButton only: the WIRE values the last fetch sent, as a fingerprint,
   * and whether a refresh trigger found them moved. An expression (`T`, a
   * `bd` offset) re-resolves on every trigger; when the resolution differs
   * from what was armed, the card goes stale and sends nothing until Run
   * (spec §5) — the extension of v5.2.0's "never send an un-run request" to
   * requests the clock, not the user, would have changed. Shared with the committed question:
   * it is written inside the fetch effect and must not re-run it.
   *
   * It is recorded from exactly what the effect sends — the armed params, the
   * armed fiscal map and the calendars in hand at that moment — so the
   * fingerprint is the resolved wire of the request that went out, never of
   * a live edit.
   */
  const [wireStale, setWireStale] = useState(false);
  /**
   * The calendars are not armed with the params: a calendar only ever
   * ARRIVES, and an arrival that changes the resolution is exactly what the
   * armed-wire comparison above catches. The dependency is useTradingCalendar's
   * `key`, not a fingerprint of every calendar: it moves only when a year the
   * card's resolution CONSULTED changes state (or the calendar it resolved
   * on changes source), or when `pending` flips. So a year landing that the
   * card never read — the up-front years under a literal date or a bare `T`,
   * 2025 under a `T-1bd` already released by 2026 — asks nothing again. A
   * change refetches a card without a run button.
   *
   * On a card WITH a run button the key is never a trigger by itself.
   * WidgetCard hands useTradingCalendar the LIVE params, so the consulted set
   * — and the key — follows edits the user has not run (`T-1bd` to `T`, a
   * literal to `T-1bd`). Keyed on it, such an edit re-ran the fetch effect,
   * the armed wire still compared equal, and the armed request went out
   * again with no trigger behind it. So a run-button card depends on
   * `released` instead: bumped only when a send that a real trigger (Run,
   * ⌘R, ↻, the interval, focus, the first arm) HELD on a pending year can go
   * — the year landed or failed. Without a held send, a calendar change on a
   * run-button card sends nothing and shows no loading; the next real trigger
   * re-resolves on whatever calendars are then in hand.
   */
  const calendarMap = calendars?.calendars;
  const calendarRetry = calendars?.retry;
  const calendarsPending = calendars?.pending === true;
  const calendarsKey = calendars?.key ?? "";
  const calendarTrigger = runButton ? "" : calendarsKey;
  const [released, setReleased] = useState(0);
  // Adjusting state during render, deliberately: React discards this pass and
  // re-renders with the value set BEFORE committing, so the fetch effect below
  // never runs against the unarmed params. Arming from an effect instead would
  // let the fetch effect — declared after it, and running in the same flush
  // with the old closure — issue one request against them first, which is
  // exactly the request a run button exists to prevent. Until then the effect
  // returns early on `!widget` and nothing has been requested at all.
  if (runButton && !backendTableDashboard && armedParams === null && widget) {
    armRequest();
  }

  /**
   * A press, as opposed to a trigger nobody asked for. Every trigger bumps the
   * same `attempt` (or another of the fetch effect's dependencies), so the
   * effect cannot tell a Retry from an interval tick by what re-ran it; `retry`
   * and `run` say so here before they bump. A ref, not state: it is read and
   * cleared inside the fetch effect and must not re-run it. It is cleared where
   * the retry wait is checked rather than at the top of the effect, so a press
   * the calendar hold parked is still a press when the hold releases it.
   */
  const pressedRef = useRef(false);
  /** Private request configuration and parameters for the last GET this card sent. */
  const sentQuestionRef = useRef<string | null>(null);

  const retry = useCallback(() => {
    // An unresolved widget cannot be fixed by re-running the same fetch —
    // there is no fetch to re-run. Kick a discovery sweep so a backend the
    // user just brought back online has a chance to populate the registry;
    // once it does, the effect below picks up the newly resolved widget.
    // A resolved widget whose fetch merely failed skips this: that case
    // just needs `attempt` bumped to refetch the one card.
    if (!linked && !widget) {
      void useBackendsStore.getState().refresh().catch(() => {});
    }
    // A bound card's calendar refusal stands for a minute; Retry asks the provider again (ruling R10a).
    calendarRetry?.();
    pressedRef.current = true;
    setAttempt((n) => n + 1);
  }, [linked, widget, calendarRetry]);

  /**
   * What this card actually fetches. Without a run button it IS `params` — the
   * same object — so every path below behaves exactly as it did before this
   * option existed. With one it is the params the user last ran (or, for the
   * renders before the widget resolves and arms them, the live ones, which
   * nothing fetches).
   */
  const fetchParams = runButton ? (armedParams ?? params) : params;
  /** The map sent with `fetchParams`, chosen by exactly the same rule. */
  const fetchFiscal = runButton && armedParams !== null ? armedFiscalYearEnd : fiscalYearEnd;

  // Depending on this string rather than on `params` itself is the point:
  // effectiveParams (src/lib/paramGroups.ts) returns a fresh object on every
  // call, and WidgetCard's memo can recompute for reasons unrelated to this
  // card's own params (see the comment above that memo). Object identity
  // would refetch on every such churn; a value-derived key does not.
  const key = paramsKey(fetchParams);
  /**
   * The fiscal map is not part of the params — a quarter's label under a
   * new year end is the same stored value asked differently — but it IS part
   * of the question the wire asks, so a change to it refetches. Fingerprinted
   * like `key`, and for the same reason: useFiscalYearEnd keeps identity
   * while content holds, but a string is safer in a dependency list.
   *
   * Derived from `fetchFiscal`, like `key` from `fetchParams`: on a run-button
   * card that is the ARMED map, so a live map change moves nothing until Run.
   */
  const fiscalKey = JSON.stringify(fetchFiscal ?? {});
  // v5.3.0 §3 `data_bounds`, for `earliest` / `latest`: the bounds of what this card
  // has loaded. Only a card that ASKS for them computes them, so no other card pays
  // a pass over its rows or gains a trigger. They work like the fiscal map: part of
  // the question the wire asks, so a change refetches (`boundsKey` below) without
  // clearing the rows. The first request has none and the value DEFERS -- left out
  // of the query, so the provider answers from its own earliest / to its own latest.
  // The answer reports the bounds, and only THAT answer: the refetch that follows
  // asks with them, and a provider that honours an offset ("earliest + 1y") answers
  // a narrower range. Taking bounds from that answer would ask again, narrower
  // still, until the rows ran out and the cycle restarted. So they are held from
  // the deferred request (`heldBounds`), and cleared only with the rows on a new `key`.
  // Only a period-typed param resolves `earliest` / `latest`; a text "latest" (a sort order) is just a word.
  const wantsBounds = Object.entries(fetchParams).some(([key, value]) =>
    isPeriodType(widget?.params.find((p) => p.paramName === key)?.type) && namesBounds(value));
  const bounds = wantsBounds ? heldBounds : undefined;
  const boundsKey = bounds ? `${bounds.min.getTime()}|${bounds.max.getTime()}` : "";

  /**
   * Are there parameter edits the card has not run? Compared through
   * paramsKey, not a separate shallow compare, so the marker and the fetch key
   * can never disagree about whether the question moved. The `runButton &&`
   * short-circuits: a card without one never builds the second key and never
   * reports anything but false.
   *
   * The map counts too, for the same reason: it is part of the question the
   * wire asks, and a map that moved with the params untouched (an endpoint-
   * sourced year end landing) is an answer Run would change. Without it Run
   * would fall through to `retry` and re-send the armed map.
   *
   * `wireStale` is the third way: nothing the user did moved, but the armed
   * params now RESOLVE to different wire values (a `T` that crossed
   * midnight, a calendar that landed). The fetch effect sets it and sends
   * nothing; only Run clears it.
   */
  const stale =
    runButton &&
    (key !== paramsKey(params) || fiscalKey !== JSON.stringify(fiscalYearEnd ?? {}) || wireStale);

  /**
   * Press Run: arm the live params (and the map computed for them), so the
   * effect below re-keys and fetches them. When they are already armed there is no new key to move to — Run on
   * unchanged parameters is the same question asked again — so it falls
   * through to `retry`, which bumps `attempt` AND kicks a discovery sweep for
   * an unresolved widget. Ctrl/Cmd-click reaches `retry` directly — which,
   * on a card whose wire values moved, re-runs the comparison and still sends
   * nothing: only Run adopts a new resolution.
   */
  const run = useCallback(() => {
    if (stale) {
      // Forget the armed wire so the next effect run records what Run sends,
      // and bump `attempt` too: when only the CLOCK moved, the params key is
      // unchanged and nothing else would make the effect re-run.
      setWireStale(false);
      armRequest();
      pressedRef.current = true;
      setAttempt((n) => n + 1);
      return;
    }
    retry();
  }, [stale, armRequest, retry]);

  /**
   * The `key` the payload currently in `data` was fetched under. WidgetCard
   * keeps its renderer mounted through a "loading" pass whenever `data` is
   * non-null — deliberately, so a refetch does not throw away a chart's zoom
   * or a table's scroll. That is only ever right when the SAME question is
   * being asked again. A param or group change makes the held payload an
   * answer to a different question, and leaving it up would put one symbol's
   * numbers under another symbol's parameters.
   */
  const lastKeyRef = useRef(key);

  // v5.4.0 final-review fix: the one way out of "loading" for a run-button
  // card that sends nothing — the release effect's dropped hold and the fetch
  // effect's "wire moved" branch both end here. Nothing is in flight, so the
  // card must not spin: the payload it holds, else the ask for Run. The stale
  // mark either path set stays until Run.
  function settleUnsent() {
    if (data !== null) {
      setStatus("ready");
    } else {
      setStatus("incomplete");
      setError("Parameters changed — press Run to load this widget.");
    }
  }

  useEffect(() => {
    if (linked) {
      setStatus("ready");
      setPayload({ data: null });
      setProvenance(undefined);
      setError(undefined);
      return;
    }
    if (!widget) {
      // A discovery sweep already ran and came back offline for this card's
      // backend: the widget will never resolve until the backend is fixed,
      // so this is a retryable error, not a silent, permanent placeholder.
      // Discovery that simply hasn't run yet ("unknown", or the backend
      // isn't even loaded) stays unresolved.
      if (backendStatus === "offline") {
        setStatus("error");
        setError("Backend is offline");
        return;
      }
      setStatus("unresolved");
      return;
    }

    // Nothing to fetch: an iframe widget's endpoint IS the URL, a built-in
    // has no backend behind it, and a keys card only shows a moved-to-
    // Settings notice. See fetchesData.
    if (!fetchesData(widget)) {
      setStatus("ready");
      setPayload({ data: null });
      setProvenance(undefined);
      setError(undefined);
      return;
    }

    // Capture the owner in this fetch closure. A later render can see the previous
    // payload while its new parameters are waiting to send or complete.
    if (backendTableDashboard) {
      const committed = tableExecutionStore.observeBackendProducer(backendTableDashboard.id, card, backend, widget,
        runButton ? liveQuestion : undefined);
      // Switch to this producer's committed question before any validation,
      // calendar hold or GET can use this mount's editable parameters.
      if (committed !== armed) {
        setArmed(committed);
        lastKeyRef.current = paramsKey(committed?.params ?? params);
        setCompletedRequest(undefined);
        setPayload({ data: null });
        setProvenance(undefined);
        setHeldBounds(committed?.progress.bounds);
        setWireStale(false);
        return;
      }
    }
    const beginRequest = () => backendTableDashboard
      ? tableExecutionStore.beginBackendRequest(backendTableDashboard.id, card, backendTableDashboard, runButton ? armed?.sourceParams : undefined)
      : undefined;
    const missing = missingRequiredParams(widget, fetchParams);
    if (missing.length > 0) {
      setCompletedRequest(beginRequest());
      setStatus("incomplete");
      setPayload({ data: null });
      setProvenance(undefined);
      setError(`Enter ${missing.join(", ")} to load this widget.`);
      return;
    }

    // Only a change of the params (`key`) clears the payload. An `attempt`,
    // `refreshEpoch` or `intervalMs` re-run leaves `key` untouched, so a
    // manual Refresh, a ⌘R and an auto-refresh tick all keep their stale
    // rows on screen; a param change falls back to "Loading…". A change to
    // the fiscal map alone (`fiscalKey`) refetches — it is part of the
    // question the wire asks — but leaves `key` untouched too, so the old
    // rows stay up while the new answer loads.
    //
    // It sits BEFORE the calendar hold below: a render that moves the key and
    // makes a needed year pending at once (a group setting symbol and `d`, a
    // `d` becoming `T-400bd`, Run arming such a key) must not hold the old
    // question's rows up under the new parameters for the whole round trip.
    if (lastKeyRef.current !== key) {
      lastKeyRef.current = key;
      setPayload({ data: null });
      setProvenance(undefined);
      setHeldBounds(undefined);
      // `bounds` is still the cleared rows' -- this render computed it before
      // the clear. Sending now would ask the new question with the old data's
      // bounds, an answer thrown away the moment the clear moves `boundsKey`
      // to "" and re-runs this effect. So send nothing here: that re-run is
      // the first request, deferred like any other. With no bounds held,
      // `boundsKey` does not move and nothing would re-run, so this one sends.
      if (bounds !== undefined) {
        setStatus("loading");
        return;
      }
    }

    // A year this card's resolution needs is still loading: hold the request
    // (the card shows loading) rather than send a value resolved on a
    // calendar about to arrive. The effect re-runs when calendarsKey moves —
    // or, with a run button, when the release effect below bumps `released`.
    if (calendarsPending) {
      setStatus("loading");
      if (runButton && armed) armed.progress.held = true;
      return;
    }
    // A successor may mount after the fiscal/calendar lookup landed. Release
    // its held intent below before resolving any provisional wire parameters.
    if (runButton && armed?.progress.held) return;

    // Review I2: after an un-run edit a card's bundle calendars are the EDIT's (useBundleCalendars reads the live
    // params), so the armed params it re-sends resolve on their own, from the shared cache, as preview showed them:
    // all of a bound card's, and a legacy card's overnight ones laid over its per-year map (2026-10-24).
    const armedCalendars =
      backend && key !== paramsKey(params)
        ? peekWidgetCalendars(backend, widget, fetchParams, exchange, new Date()).calendars
        : undefined;
    const sendMap = !armedCalendars ? calendarMap : widget.calendarBinding ? armedCalendars : { ...calendarMap, ...armedCalendars };

    // runButton: re-resolve, and refuse to send a resolution the user has not
    // run. The comparison is on the WIRE values — what wireParams would put on
    // the query string right now — so a `T` that crossed midnight and a
    // calendar that just landed are both caught, and a literal never is.
    if (runButton && armed) {
      const live = paramsKey(
        wireParams(widget, fetchParams, { fiscalYearEnd: fetchFiscal, calendars: sendMap, exchange, bounds }),
      );
      if (armed.progress.wire !== null && armed.progress.wire !== live) {
        setWireStale(true);
        // A held trigger or a fresh mount has no completed outcome of its own.
        // Show the Run prompt when there are no rows to retain.
        if (status === "loading" || status === "unresolved") settleUnsent();
        return;
      }
      armed.progress.wire = live;
      armed.progress.bounds = bounds;
    }

    const controller = new AbortController();
    const { signal } = controller;
    /** The one timer this card ever has in flight. */
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Date.now() of the last COMPLETED request; 0 while the first is in flight. */
    let completedAt = 0;
    /** The widget's cron refetchInterval; null for every other widget. */
    const cron = widget.refetchCron === undefined ? null : parseCron(widget.refetchCron);

    function clearTimer() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
    }

    function arm(delay: number) {
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        // The same counter a manual Refresh bumps, so the effect re-runs and
        // this whole block (cleanup included) starts over.
        setAttempt((n) => n + 1);
      }, delay);
    }

    // useMinuteTick's scheduling: wake on every minute boundary and refetch
    // on the ones the expression matches. Waking each minute rather than
    // sleeping until the next match keeps every delay far below setTimeout's
    // ceiling, however rare the schedule (a monthly one is ~31 days).
    function armCron(schedule: Cron) {
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        if (cronMatches(schedule, new Date())) setAttempt((n) => n + 1);
        else armCron(schedule);
      }, msToNextMinute());
    }

    // Armed only once a request has FINISHED — success or failure — so the
    // TIMER path can never have two requests for one card in flight: the next
    // one is not scheduled until the last has landed.
    //
    // Manual Refresh, refresh-all, or a change to the resolved interval
    // re-runs the effect immediately, cancelling the previous acquisition.
    function armAfterCompletion() {
      completedAt = Date.now();
      if (!signal.aborted) setCompletedAt(completedAt);
      if (document.hidden) return;
      if (cron) armCron(cron);
      else if (intervalMs !== undefined) arm(intervalMs);
    }

    function onVisibilityChange() {
      if (signal.aborted || (intervalMs === undefined && cron === null)) return;
      if (document.hidden) {
        clearTimer();
        return;
      }
      // Still waiting on the first answer: armAfterCompletion will arm it.
      if (completedAt === 0) return;
      if (cron) {
        // A boundary that matched while hidden is caught up once, as an
        // elapsed interval is below.
        const due = cronNext(cron, new Date(completedAt));
        if (due !== null && due.getTime() <= Date.now()) setAttempt((n) => n + 1);
        else armCron(cron);
        return;
      }
      if (intervalMs === undefined) return;
      const elapsed = Date.now() - completedAt;
      if (elapsed >= intervalMs) setAttempt((n) => n + 1);
      else arm(intervalMs - elapsed);
    }

    function stop() {
      controller.abort();
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }

    document.addEventListener("visibilitychange", onVisibilityChange);

    // The provider's retry wait. The last answer said "Retry after N s." and
    // that has not passed, so a trigger nobody pressed -- the interval or cron
    // timer, the visibility catch-up, a refresh-all, a theme flip -- sends
    // nothing: the provider would only refuse it again. A press (Retry, Run,
    // the header's Refresh) and a new question (a parameter edit) still send;
    // a press costs nothing upstream, because the provider answers a held key
    // without calling EODHD.
    //
    // It does not return bare. The card keeps the error it shows, but the
    // timer that brought us here is spent, so the next automatic trigger is
    // re-armed exactly as a completed request would arm it -- and `completedAt`
    // moves, so the visibility catch-up measures from this skip rather than
    // firing again for the interval that elapsed before it. The wait ending is
    // not itself a trigger (see `retryNotBefore`).
    // A replaced backend/credential or widget endpoint owns a different refusal.
    // This private comparison stays inside the hook; it is never persisted or published.
    const question = JSON.stringify([backend, widget.endpoint, widget.dataKey, key, fiscalKey]);
    const pressed = pressedRef.current;
    pressedRef.current = false;
    //
    // Only while the card still SHOWS that refusal. The branches above set a
    // state of their own -- the calendar hold's "loading", "Backend is
    // offline" -- without ending the wait, and skipping from one of those
    // would freeze it: a spinner with nothing in flight, or an offline notice
    // for a backend that is back.
    if (
      retryNotBefore !== null &&
      Date.now() < retryNotBefore &&
      !pressed &&
      sentQuestionRef.current === question &&
      status === "error" &&
      error !== undefined &&
      retryAfterSeconds(error) !== undefined
    ) {
      completedAt = Date.now();
      if (!document.hidden) {
        if (cron) armCron(cron);
        else if (intervalMs !== undefined) arm(intervalMs);
      }
      return stop;
    }
    sentQuestionRef.current = question;
    // A held automatic trigger owns no GET and must not supersede the table's
    // completed request ticket or its acquisition evidence.
    const request = beginRequest();

    setStatus("loading");

    void (async () => {
      if (!backend) {
        if (signal.aborted) return;
        setStatus("error");
        setCompletedRequest(request);
        setError("Backend not configured");
        // Deliberately NOT armed: no request was ever issued, and a card
        // naming a backend that does not exist cannot be fixed by asking
        // again on a timer — it would only log once per interval, forever.
        await logError(`card ${card.id} names missing backend ${card.backendId}`);
        return;
      }

      // Pair the current workspace session with the connection actually
      // rendered. A callback from an old render must not adopt new credentials.
      const scope = backendScope(backend.id);
      if (scope.generation !== generation) return;
      function superseded() {
        if (signal.aborted) return true;
        if (currentBackendScope(scope)) return false;
        if (backendScope(scope.backendId).generation === generation) {
          // The workspace session ended mid-request. Keep the ordinary
          // refresh schedule alive without publishing its late result.
          setCompletedRequest(undefined);
    setPayload({ data: null });
          setHeldBounds(undefined);
          setWarnings([]);
          setStatus("incomplete");
          setError("Session changed. Refresh to load this widget.");
          armAfterCompletion();
        }
        return true;
      }
      try {
        let received: string[] = [];
        let completedAcquisition: BackendAcquisition | undefined;
        let origins: AnswerProvenance | undefined;
        // A statement card naming several symbols may need one request each (statementSource.ts); anything else is the one request.
        const result = await fetchStatementData(fetchWidgetData, backend, widget, fetchParams, {
          fiscalYearEnd: fetchFiscal,
          // A bound card's map is useBundleCalendars' (useCardRequest), so the GET resolves on what preview showed.
          calendars: sendMap,
          exchange,
          bounds,
        }, signal, (w) => { received = w; }, (context) => { completedAcquisition = context; },
          request ? (url, headers, transport) => tableExecutionStore.identifyBackendRequest(request, url, headers, widget.dataKey, transport) : undefined,
          (said) => { origins = said; });
        if (superseded()) return;
        tagBackendResult(result, scope);
        setCompletedRequest(request);
        setWarnings(received);
        setProvenance(origins);
        setPayload({ data: result, acquisition: completedAcquisition });
        if (wantsBounds && bounds === undefined) {
          const nextBounds = dataBounds(result);
          if (armed) armed.progress.bounds = nextBounds;
          setHeldBounds(nextBounds);
        }
        setFetchedAt(completedAcquisition?.retrievedAt ?? Date.now());
        setError(undefined);
        setStatus("ready");
        setRetryNotBefore(null);
        armAfterCompletion();
      } catch (err) {
        if (superseded()) return;
        setCompletedRequest(request);
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setWarnings([]);
        setProvenance(undefined);
        setStatus("error");
        const wait = retryAfterSeconds(message);
        setRetryNotBefore(wait === undefined ? null : Date.now() + wait * 1000);
        // Before the await, so a slow log write cannot delay the next arm.
        armAfterCompletion();
        // Name, id and backend: the id alone cannot tell two backends'
        // same-named widgets apart when triaging the log.
        await logError(
          `widget "${widget.name}" (${card.widgetId}) on ${backend.name} fetch failed: ${message}`,
        );
      }
    })();

    return stop;
    // Fetch on mount, on param change, on explicit retry, when the resolved
    // auto-refresh interval changes, and on a refreshAll bump. `key`, not
    // `params`, is the dependency: see the comment above `key`. With a run
    // button `key` is derived from the ARMED params, so "on param change"
    // becomes "on Run" — and every other trigger listed here (the interval
    // timer, refreshEpoch, retry) refetches what was last run, never an
    // un-run edit. Nothing in this list changed to make that true. Since
    // v5.3.0 each of those triggers also re-resolves the armed params, and a
    // resolution that moved (see `armed.progress.wire`) marks the card stale and
    // sends nothing — what was last run is the WIRE values, not just the
    // stored ones.
    //
    // `themeKey` is the one dependency that is not a question the user asked:
    // a themed widget's ANSWER changes with the theme, so a flip has to be
    // refetched. It is "" for every other type, which is what keeps a flip
    // free for them. It does not clear the payload either — `key` is
    // untouched — so a themed card keeps its current rendering on screen
    // while the new one is fetched, exactly as a manual Refresh does.
    //
    // `fiscalKey` for the reason on its declaration; with a run button it is
    // the armed map's, so it too refetches only on Run.
    //
    // `calendarsKey` for the reason on its declaration: a calendar arriving
    // that a resolution consulted is part of the question the wire asks; one
    // it did not consult is not a trigger at all. With a run button it is ""
    // (`calendarTrigger`): the key follows un-run edits there, so it is never
    // a trigger by itself, and `released` only lets a HELD send go.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    linked,
    tableDashboardId,
    armed,
    runButton,
    widget,
    backend,
    generation,
    backendStatus,
    card.id,
    card.backendId,
    card.widgetId,
    key,
    fiscalKey,
    boundsKey,
    calendarTrigger,
    released,
    attempt,
    intervalMs,
    refreshEpoch,
    themeKey,
  ]);

  // A first arm or Run can be waiting on a provisional fiscal map. Only a
  // matching pre-relabel intent may adopt the landed params and fiscal map.
  // A refresh of an already-sent question instead compares its original wire.
  // On handoff the pending lookup may already have landed before this mount.
  useEffect(() => {
    if (!runButton || !armed?.progress.held || calendarsPending) return;
    armed.progress.held = false;
    if (armed.progress.wire === null) {
      if (armedIntent !== intent) {
        setWireStale(true);
        // paramsKey always returns a JSON object, so this cannot match any
        // refresh. Only an explicit Run starts a question with a clear wire.
        armed.progress.wire = " dropped";
        settleUnsent();
        return;
      }
      armRequest();
    }
    setReleased((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarsPending, armed, runButton]);

  // The retry wait's countdown. It only counts and, at the end, clears the
  // wait: nothing is sent when a wait ends, so a board of refused cards does
  // not fire as one the moment the limit lifts. The next ordinary trigger,
  // or a press, sends.
  useEffect(() => {
    if (retryNotBefore === null) {
      setRetryIn(undefined);
      return;
    }
    const tick = () => {
      const left = Math.ceil((retryNotBefore - Date.now()) / 1000);
      if (left > 0) setRetryIn(left);
      else setRetryNotBefore(null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [retryNotBefore]);

  // The stale tint (stale-time.md): set once staleTime has passed since the
  // last successful fetch, cleared by the next one.
  useEffect(() => {
    setDataStale(false);
    if (staleTime === undefined || fetchedAt === null) return;
    const timer = setTimeout(() => setDataStale(true), Math.min(staleTime, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [staleTime, fetchedAt]);

  // `attempt` is returned, not just used, so a renderer that fetches its own
  // data can be told a Refresh happened. A multi_file_viewer has no request
  // here to repeat (fetchesData is false), so without this its Refresh button
  // would be the only one on a card that does nothing at all.
  // `run` IS `retry` without a run button — the same identity, not a wrapper —
  // so a caller can wire the header button to `run` unconditionally and get
  // exactly today's Refresh on every other card.
  //
  // `intervalMs` is returned for the same family of renderers, and for the
  // same reason: an rss card polls its own feed, and it must poll on exactly
  // the interval every other card uses. Returning the value already computed
  // above is what makes a second, drifting call site impossible.
  //
  // `retryIn` is the seconds left of the provider's retry wait, for the Retry
  // button's countdown; undefined when this card is not waiting.
  //
  // Read on every render (the minute tick forces one): stale means the
  // widget has an interval and more than that has passed since the answer.
  void minuteTick;
  const stalePastInterval =
    intervalMs !== undefined && completedAt !== null && Date.now() - completedAt > intervalMs;
  return {
    status,
    data,
    completedRequest,
    acquisition: status === "error" ? undefined : acquisition,
    error,
    warnings,
    provenance,
    retry,
    attempt,
    run: runButton ? run : retry,
    stale,
    intervalMs,
    completedAt,
    stalePastInterval,
    dataStale,
    retryIn,
  };
}
