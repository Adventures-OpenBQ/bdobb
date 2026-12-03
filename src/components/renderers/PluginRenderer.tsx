// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// Draws a widget type no native renderer handles with an installed FINOS Workspace plugin, in an
// opaque-origin frame served from the bdobb-plugin: scheme.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { logError } from "../../lib/logger";
import { FRAME_SANDBOX, pluginFrameSrc } from "../../lib/plugins/frame";
import { startPluginHost, type PluginHostHandle } from "../../lib/plugins/host";
import { isPluginHostPlatform } from "../../lib/plugins/platform";
import { capabilitiesTrait, dispatchCommand, RateLimiter } from "../../lib/plugins/commands";
import { NOTIFY_RATE } from "../../lib/plugins/limits";
import type { ResolvedPluginWidget } from "../../lib/plugins/manifest";
import { BundleIntegrityError, loadBundle, type VerifiedBundle } from "../../lib/plugins/packages";
import { buildTraitState } from "../../lib/plugins/traits";
import type { DashboardCard, WidgetDef } from "../../lib/types";
import { useDashboardStore } from "../../stores/dashboardStore";
import { useSettingsStore } from "../../stores/settingsStore";

type Props = {
  widget: WidgetDef;
  data: unknown;
  card: DashboardCard;
  resolved: ResolvedPluginWidget;
};

const isStringRecord = (v: unknown): v is Record<string, string> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

export function PluginRenderer({ data, card, resolved }: Props) {
  const onPlatform = isPluginHostPlatform();
  const mode = useSettingsStore((s) => s.settings.theme);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const hostRef = useRef<PluginHostHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const traits = useMemo(
    () =>
      buildTraitState(resolved.widget, {
        data,
        params: card.params,
        theme: { mode },
        config: card.plugin?.config ?? {},
        state: card.plugin?.state,
        capabilities: capabilitiesTrait(resolved.widget.permissions),
      }),
    [resolved.widget, data, card.params, card.plugin, mode],
  );
  // Read by the host's callbacks, which outlive the render that created them.
  const latest = useRef({ card, traits, mode, resolved });
  latest.current = { card, traits, mode, resolved };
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
    const commands = {
      plugin: start.resolved.plugin,
      permissions: start.resolved.widget.permissions,
      notifyLimiter: new RateLimiter(NOTIFY_RATE.perSecond, NOTIFY_RATE.burst),
      notify: (level: string, text: string, label: string) => setNotice(`${label}${level === "info" ? "" : ` ${level}`}: ${text}`),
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
        const { card: current, resolved: live } = latest.current;
        const bindings = live.widget.model?.traits ?? {};
        let params = current.params;
        const accepted: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(written)) {
          const bind = bindings[name]?.bind;
          if (bind === "params" && isStringRecord(value)) {
            params = { ...params, ...value };
            accepted[name] = params;
          } else if (bind?.startsWith("param:") && typeof value === "string") {
            params = { ...params, [bind.slice(6)]: value };
            accepted[name] = value;
          }
          // state/config writes are refused here (Task 10 persists them): the host echoes the old value.
        }
        if (params !== current.params)
          void useDashboardStore
            .getState()
            .applyCardParams(current.id, { cardParams: params, groupEdits: [] })
            .catch((err: unknown) => logError(`failed to apply plugin params for card ${current.id}: ${err}`));
        return accepted;
      },
      onError: (_phase, message) => setError(message),
      onLoaded: () => {},
      onLog: () => {},
      onCsp: () => {},
    });
    handle.setScheme(start.mode);
    hostRef.current = handle;
    return () => {
      handle.dispose();
      hostRef.current = null;
    };
  }, [onPlatform, bundle, pluginId, version, widgetId]);

  // Live updates go to the running frame; the frame is never remounted for them.
  useEffect(() => {
    if (traits !== seeded.current) hostRef.current?.pushTraits(traits.state);
  }, [traits]);
  useEffect(() => {
    hostRef.current?.setScheme(mode);
  }, [mode]);

  if (!onPlatform) return <p className="empty-state">This widget type is not available here.</p>;
  if (error) return <p className="empty-state">{error}</p>;
  // The frame posts ws-shell-ready once per load, so it is mounted only once the host can start with it.
  if (!bundle) return null;
  return (
    <>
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
