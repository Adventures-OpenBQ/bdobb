// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import manifest from "../../../plugins/day-charts/plugin.json";
import type { DayChartData } from "../../../plugins/day-charts/entry";
import { FRAME_SANDBOX, pluginFrameSrc } from "../../lib/plugins/frame";
import { startPluginHost, type PluginHostHandle } from "../../lib/plugins/host";
import { CommandError } from "../../lib/plugins/protocol";

// Quote frames never re-send history or image bytes.
function traits({tiles,quotes,logos,...data}: DayChartData) {
  return {data,tiles,quotes,logos};
}

export function BundledDayChartFrame({ data, onIntent, mode, bundle }: {
  bundle: {entry: string; css: string}; data: DayChartData; onIntent(value: unknown): void; mode: "light" | "dark";
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<PluginHostHandle | null>(null);
  const latest = useRef({ data, onIntent, mode });
  latest.current = { data, onIntent, mode };
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const win = frame.current?.contentWindow;
    if (!win) return;
    const widget = manifest.contributes.widgets[0];
    const handle = startPluginHost(win, {
      module: new TextEncoder().encode(bundle.entry).buffer,
      styles: [bundle.css], initialTraits: traits(latest.current.data),
      permissions: widget.permissions,
      writable: Object.entries(widget.model.traits).filter(([,v]) => v.access === "readwrite").map(([k]) => k),
      onWrite(written) { latest.current.onIntent(written.intent); return { intent: null }; },
      async onInvoke() { throw new CommandError("not_granted", "Day Charts has no command permissions"); },
      onError: (_phase, message) => setError(message), onLoaded() {}, onLog() {}, onCsp() {},
    });
    host.current = handle;
    handle.setScheme(latest.current.mode);
    return () => { handle.dispose(); host.current = null; };
  }, [bundle]);
  const sent = useRef(traits(data));
  useEffect(() => {
    const next = traits(data);
    const changes: Record<string,unknown> = {};
    for (const key of ["data","tiles","quotes","logos"] as const) {
      if (key === "data" ? JSON.stringify(sent.current.data) !== JSON.stringify(next.data) : sent.current[key] !== next[key]) changes[key] = next[key];
    }
    sent.current = next;
    if (Object.keys(changes).length) host.current?.pushTraits(changes);
  }, [data]);
  useEffect(() => { host.current?.setScheme(mode); }, [mode]);
  return error ? <p role="alert">{error}</p> : <iframe ref={frame} title={manifest.name}
    className="widget-frame" sandbox={FRAME_SANDBOX} src={pluginFrameSrc()} referrerPolicy="no-referrer" />;
}
