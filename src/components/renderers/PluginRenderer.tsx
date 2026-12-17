// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Draws a widget type no native renderer handles with an installed FINOS Workspace plugin, in an
// opaque-origin frame served from the bdobb-plugin: scheme.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { logError } from "../../lib/logger";
import { FRAME_SANDBOX, pluginFrameSrc } from "../../lib/plugins/frame";
import { startPluginHost, type PluginHostHandle } from "../../lib/plugins/host";
import { canRunPlugins } from "../../lib/plugins/platform";
import { openStream } from "../../lib/plugins/dataStream";
import { buildWidgetStreamUrl, ticketedWsUrl } from "../../lib/dataClient";
import { capabilitiesTrait, dispatchCommand, RateLimiter, type CommandContext } from "../../lib/plugins/commands";
import { validateDefinition } from "../../lib/plugins/definition";
import { usePluginHandles } from "../../lib/plugins/exports";
import { NOTIFY_RATE, pluginWriteFits, SERVER_CALL_RATE } from "../../lib/plugins/limits";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import { BundleIntegrityError, loadBundle, type VerifiedBundle } from "../../lib/plugins/packages";
import { isPlotlyFigure } from "../../lib/chartShapes";
import { isLibreFinraChart, pluginFinraFigure } from "../../lib/libreFinra";
import { pluginTheme } from "../../lib/plugins/theme";
import { buildTraitState } from "../../lib/plugins/traits";
import { MapResourceClient } from "../../lib/plugins/mapResources";
import { CommandError } from "../../lib/plugins/protocol";
import type { BackendConfig, DashboardCard, WidgetDef } from "../../lib/types";
import { useDashboardStore } from "../../stores/dashboardStore";
import { useResolvedTheme } from "../../hooks/useResolvedTheme";
import { PluginSettingsForm } from "./PluginSettingsForm";

const NOTICE_MS = 8000;

type Props = {
  widget: WidgetDef;
  data: unknown;
  card: DashboardCard;
  resolved: ResolvedPluginWidget;
  /** The handle type being drawn, when it is not the widget's own type (the PortWatch chart's imf-portwatch-map). */
  handleType?: string;
  /** Used only by host resource transport; never included in model traits. */
  backend?: BackendConfig;
  /** Already merged with the card's live parameter groups. */
  params: Record<string, string>;
  /** Names linked to dashboard groups; values and credentials stay host-owned. */
  boundParams?: readonly string[];
  onApplyParams: (edits: Record<string, string>) => Promise<void>;
  /** The card's Parameters panel while it is open and editable: where the plugin's settings form draws. */
  settingsHost?: HTMLElement | null;
};

const isStringRecord = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

export function PluginRenderer({ widget, data, card, resolved, handleType, backend, params, boundParams, onApplyParams, settingsHost }: Props) {
  const onPlatform = canRunPlugins();
  // Upstream's "definition": the widget's data[type], checked against the handle's schema before the frame starts.
  const type = handleType ?? widget.type;
  const definition = widget.pluginData?.[type];
  const handle = resolved.widget.handles.find((h) => h.type === type);
  // An add-in that never reads `definition` (older ones read the raw widgetData) is not refused for having one.
  const readsDefinition = !resolved.widget.model || Object.values(resolved.widget.model.traits).some((t) => t.bind === "definition");
  const definitionErrors = useMemo(
    () =>
      handle?.definition
        ? validateDefinition(definition ?? {}, handle.definition)
        : definition === undefined || !readsDefinition
          ? []
          : [{ path: "", message: "this plugin takes no configuration for the type" }],
    [handle, definition, readsDefinition],
  );
  const mode = useResolvedTheme();
  const theme = useMemo(() => pluginTheme(mode), [mode]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const hostRef = useRef<PluginHostHandle | null>(null);
  // The host once its frame has loaded the module: events sent before then are dropped.
  const [running, setRunning] = useState<PluginHostHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  const displayData = useMemo(() => isLibreFinraChart(widget) && isPlotlyFigure(data)
    ? pluginFinraFigure(data, mode) : data, [data, mode, widget]);
  const traits = useMemo(
    () =>
      buildTraitState(resolved.widget, {
        data: displayData,
        widgetData: widget.pluginData,
        definition: definition ?? {},
        params,
        boundParams,
        theme,
        config: card.plugin?.config ?? {},
        state: card.plugin?.state,
        capabilities: capabilitiesTrait(resolved.widget.permissions, boundParams),
      }),
    [resolved.widget, displayData, widget.pluginData, definition, params, boundParams, card.plugin, theme],
  );
  // Read by the host's callbacks, which outlive the render that created them.
  const latest = useRef({ card, traits, mode, resolved, widget, params, onApplyParams, backend });
  latest.current = { card, traits, mode, resolved, widget, params, onApplyParams, backend };
  const resourceClient = useRef<MapResourceClient | null>(null);
  const resourceParamsKey = JSON.stringify(params);
  // Invalidate before a guest can invoke again. UI-only state writes keep the
  // same input key, while changed data/params/auth cancel every old resource.
  useLayoutEffect(() => {
    if (!onPlatform || !backend) return;
    const client = new MapResourceClient({ backend, widgetData: widget.pluginData });
    resourceClient.current = client;
    return () => {
      client.dispose();
      if (resourceClient.current === client) resourceClient.current = null;
    };
  }, [onPlatform, backend, widget.pluginData, resourceParamsKey, data, resolved.plugin.id, resolved.plugin.version, resolved.widget.id]);
  // resolvePluginType returns a fresh wrapper per call: the host restarts only when the plugin itself changes,
  // since the frame posts ws-shell-ready once per load and a restarted host would never hear it again.
  const { id: pluginId, version } = resolved.plugin;
  const widgetId = resolved.widget.id;
  const seeded = useRef(traits);
  // loadBundle answers the same object per installed version, so this does not restart the host below.
  // Kept with its id@version so a card switched to another version never starts with the old bytes.
  const [loaded, setLoaded] = useState<{ key: string; bundle: VerifiedBundle } | null>(null);
  const bundleKey = `${pluginId}@${version}`;
  const bundle = loaded?.key === bundleKey ? loaded.bundle : null;
  useEffect(() => {
    if (!onPlatform) return;
    let live = true;
    const plugin = latest.current.resolved.plugin;
    loadBundle(plugin).then(
      (b) => live && setLoaded({ key: `${plugin.id}@${plugin.version}`, bundle: b }),
      (err: unknown) => {
        if (!live) return;
        if (!(err instanceof BundleIntegrityError)) void logError(`failed to load plugin ${plugin.id} ${plugin.version}: ${err}`);
        setError(err instanceof BundleIntegrityError ? `Plugin ${plugin.id} cannot load: ${err.message}.` : `Plugin ${plugin.id} could not be loaded.`);
      },
    );
    return () => {
      live = false;
    };
  }, [onPlatform, pluginId, version]);

  // A layout effect, so the host listens before the frame can post ws-shell-ready.
  useLayoutEffect(() => {
    const frameWindow = frameRef.current?.contentWindow;
    if (!onPlatform || !bundle || !frameWindow) return;
    const start = latest.current;
    seeded.current = start.traits;
    const commands: CommandContext = {
      plugin: start.resolved.plugin,
      get backend() { return latest.current.backend; },
      get widget() { return latest.current.widget; },
      get params() { return latest.current.params; },
      permissions: start.resolved.widget.permissions,
      routes: start.resolved.widget.routes ?? [],
      notifyLimiter: new RateLimiter(NOTIFY_RATE.perSecond, NOTIFY_RATE.burst),
      queryLimiter: new RateLimiter(SERVER_CALL_RATE.perSecond, SERVER_CALL_RATE.burst),
      notify: (level: string, text: string, label: string) => setNotice(`${label}${level === "info" ? "" : ` ${level}`}: ${text}`),
      cancelMapResource: (requestId:string) => resourceClient.current?.cancel(requestId)??false,
      mapResource: (request: Record<string, unknown>,requestId?:string) => {
        const client = resourceClient.current;
        if (!client) return Promise.reject(new CommandError("unavailable", "Map resources are not available for this card"));
        return client.fetch(request,requestId);
      },
    };
    const handle = startPluginHost(frameWindow, {
      // A copy per mount: load transfers the buffer, which would detach the caller's.
      module: bundle.entry.slice(0),
      styles: bundle.styles,
      initialTraits: start.traits.state,
      writable: start.traits.writable,
      permissions: start.resolved.widget.permissions,
      onInvoke: (name, msg, buffers) => dispatchCommand(commands, name, msg, buffers),
      onWrite: (written) => {
        const { card: current, resolved: live, widget: definition, params: effective, onApplyParams: applyParams } = latest.current;
        const bindings = live.widget.model?.traits ?? {};
        const declared = new Set(definition.params.map((p) => p.paramName));
        let params = effective;
        const edits: Record<string, string> = {};
        const parameterTraits: string[] = [];
        const accepted: Record<string, unknown> = {};
        const plugin: { config?: Record<string, unknown>; state?: unknown } = {};
        const stored: string[] = [];
        // A param the widget declares multiSelect may be written as an array of strings (FINOS's shape);
        // it is stored joined with commas, as every list here is. Any other non-string value is refused.
        const multi = new Set((latest.current.widget.params ?? []).filter((p) => p.multiSelect === true).map((p) => p.paramName));
        const joined = (value: unknown): unknown =>
          typeof value === "object" && value !== null && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).map(([key, v]) =>
                [key, multi.has(key) && Array.isArray(v) && v.every((x) => typeof x === "string") ? v.join(",") : v]))
            : value;
        for (const [name, raw] of Object.entries(written)) {
          const bind = bindings[name]?.bind;
          const value = bind === "params" ? joined(raw) : raw;
          if (bind === "params" && isStringRecord(value)) {
            const allowed = Object.fromEntries(Object.entries(value).filter(([key]) => declared.has(key)));
            if (Object.keys(allowed).length) {
              params = { ...params, ...allowed };
              Object.assign(edits, allowed);
              parameterTraits.push(name);
            }
          } else if (bind?.startsWith("param:") && declared.has(bind.slice(6)) && typeof value === "string") {
            const key = bind.slice(6);
            params = { ...params, [key]: value };
            edits[key] = value;
            parameterTraits.push(name);
          } else if (bind === "state") {
            plugin.state = value;
            stored.push(name);
          } else if (bind === "config" && typeof value === "object" && value !== null && !Array.isArray(value)) {
            plugin.config = value as Record<string, unknown>;
            stored.push(name);
          } else if (bind?.startsWith("config:")) {
            plugin.config = { ...(plugin.config ?? current.plugin?.config), [bind.slice(7)]: value };
            stored.push(name);
          }
        }
        // An oversized config/state write is refused whole: nothing is saved and the host echoes the old values.
        if (stored.length && pluginWriteFits(plugin)) {
          for (const name of stored) accepted[name] = written[name];
          // The card prop lags the store until the next render; a second write before it must build on this one.
          latest.current.card = { ...current, plugin: { ...current.plugin, ...plugin } };
          void useDashboardStore
            .getState()
            .patchCardField(current.id, "plugin", plugin)
            .catch((err: unknown) => logError(`failed to save plugin state for card ${current.id}: ${err}`));
        }
        for (const name of parameterTraits) {
          const bind = bindings[name].bind;
          accepted[name] = bind === "params" ? params : params[bind.slice(6)];
        }
        if (Object.keys(edits).length) {
          latest.current.params = params;
          void applyParams(edits)
            .catch((err: unknown) => logError(`failed to apply plugin params for card ${current.id}: ${err}`));
        }
        return accepted;
      },
      onError: (_phase, message) => setError(message),
      // Shared with the card's Export menu, which calls the module's exports on this running frame.
      onLoaded: (exports) => {
        usePluginHandles.setState((s) => ({ live: { ...s.live, [start.card.id]: { handle, exports } } }));
        setRunning(handle);
      },
      onLog: () => {},
      onCsp: () => {},
      // The host's own navigation of the frame: served where a reload the frame starts itself is refused (ON-12 W2).
      reload: () => {
        if (frameRef.current) frameRef.current.src = pluginFrameSrc();
      },
    });
    handle.setScheme(start.mode);
    hostRef.current = handle;
    return () => {
      setRunning(null);
      handle.dispose();
      hostRef.current = null;
      usePluginHandles.setState((s) => {
        if (s.live[start.card.id]?.handle !== handle) return s;
        const { [start.card.id]: _gone, ...live } = s.live;
        return { live };
      });
    };
  }, [onPlatform, bundle, pluginId, version, widgetId]);

  // Live updates go to the running frame; the frame is never remounted for them.
  useEffect(() => {
    if (traits !== seeded.current) hostRef.current?.pushTraits(traits.state);
  }, [traits]);

  // core:data:stream (upstream PluginWidget): one host-owned socket per card while its frame runs, reopened when the
  // address (the widget's params) changes. The ticket is asked per connect; nothing credential-bearing reaches the frame.
  const streamUrl = useMemo(() => {
    if (!backend || !resolved.widget.permissions.includes("core:data:stream")) return null;
    try {
      return buildWidgetStreamUrl(backend, widget, params);
    } catch {
      return null; // a malformed saved backend URL: no stream, the widget polls
    }
  }, [backend, widget, params, resolved.widget.permissions]);
  useEffect(() => {
    if (!streamUrl || !running) return;
    const opened = openStream(
      () => (latest.current.backend ? ticketedWsUrl(latest.current.backend, streamUrl) : Promise.reject(new Error("no backend"))),
      {
        onMessages: (messages) => running.sendEvent({ kind: "workspace-event", name: "stream", messages }),
        onState: (state, retryIn) => running.sendEvent({ kind: "workspace-event", name: "stream-status", state, retryIn }),
        // BDOBB's own event, not FINOS's: when this page's display refreshed (see dataStream.ts, onRefresh).
        onRefresh: () => running.sendEvent({ kind: "workspace-event", name: "refresh" }),
      },
    );
    return () => opened.close();
  }, [streamUrl, running]);

  useEffect(() => {
    hostRef.current?.setScheme(mode);
  }, [mode]);

  if (!onPlatform) return <p className="empty-state">This widget type is not available here.</p>;
  if (definitionErrors.length)
    return (
      <p className="empty-state">
        This widget's {type} configuration does not match what {resolved.plugin.name} expects:{" "}
        {definitionErrors.slice(0, 5).map((e) => `data.${type}${e.path}: ${e.message}`).join("; ")}
      </p>
    );
  if (error) return <p className="empty-state">{error}</p>;
  // The frame posts ws-shell-ready once per load, so it is mounted only once the host can start with it.
  if (!bundle) return null;
  return (
    <>
      {settingsHost && resolved.widget.settings ? createPortal(<PluginSettingsForm card={card} settings={resolved.widget.settings} />, settingsHost) : null}
      {notice ? (
        <p className="card-notice" role="status">
          {notice}
        </p>
      ) : null}
      <iframe
        ref={frameRef}
        className="widget-frame"
        sandbox={FRAME_SANDBOX}
        src={pluginFrameSrc()}
        referrerPolicy="no-referrer"
        title={resolved.widget.id}
      />
    </>
  );
}
