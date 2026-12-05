// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import type { InstalledPlugin } from "../../../lib/plugins/manifest";
import { installPackageFromFolder, installPackageFromZip, listInstalledPlugins, refreshInstalledPlugins, removePlugin } from "../../../lib/plugins/packages";
import { isPluginHostPlatform } from "../../../lib/plugins/platform";

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

// installPackageFromFolder reports a rejected manifest as one message, "plugin.json is not valid: a; b".
const MANIFEST_PREFIX = /^.* is not valid: /;
const reasonsOf = (message: string) => (MANIFEST_PREFIX.test(message) ? message.replace(MANIFEST_PREFIX, "").split("; ") : [message]);

const typesOf = (p: InstalledPlugin) => [...new Set(p.widgets.flatMap((w) => w.handles.map((h) => h.type)))];

export function PluginsSection() {
  const onPlatform = isPluginHostPlatform();
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [installing, setInstalling] = useState(false);
  const [reasons, setReasons] = useState<string[]>([]);

  const reload = useCallback(async () => {
    try {
      setPlugins(await listInstalledPlugins());
    } catch (err) {
      setReasons([`Could not list plugins: ${errorMessage(err)}`]);
    }
  }, []);
  useEffect(() => {
    if (onPlatform) void reload();
  }, [onPlatform, reload]);

  if (!onPlatform) return <p className="bd-muted">Plugins are available in the desktop and iPad apps.</p>;

  async function install(archive: boolean) {
    setReasons([]);
    // recursive: without it the picked package's subfolders fall outside the fs scope.
    setInstalling(true);
    try {
      const path = await open(archive
        ? { multiple: false, filters: [{ name: "Widget extension", extensions: ["zip"] }] }
        : { directory: true, recursive: true });
      if (typeof path !== "string") return;
      if (archive) await installPackageFromZip(path);
      else await installPackageFromFolder(path);
      await refreshInstalledPlugins();
      await reload();
    } catch (err) {
      setReasons(reasonsOf(errorMessage(err)));
    } finally {
      setInstalling(false);
    }
  }

  async function remove(p: InstalledPlugin) {
    const ok = await confirm(`Remove the plugin ${p.name} ${p.version}? No dashboard is changed.`, {
      title: "Remove plugin",
      kind: "warning",
      okLabel: "Remove",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    setReasons([]);
    try {
      await removePlugin(p.id, p.version);
      await refreshInstalledPlugins();
      await reload();
    } catch (err) {
      setReasons([`Could not remove ${p.name}: ${errorMessage(err)}`]);
    }
  }

  // Laid out with the same bd-row rhythm as General, Widget and Layout: copy on
  // the left, controls on the right, a rule between rows. The installed list
  // takes the Connections group label (name plus count badge).
  return (
    <>
      <div className="bd-row">
        <div className="bd-row-copy">
          <div className="bd-row-title">Install a plugin</div>
          <p className="bd-muted">Plugins add widget types. Installing a plugin trusts it: only install packages you got from a source you trust.</p>
        </div>
        <div className="bd-actions">
          {installing ? <span className="bd-muted" role="status">Installing…</span> : null}
          <button type="button" className="bd-button" disabled={installing} onClick={() => void install(true)}>
            Install from file…
          </button>
          {import.meta.env.TAURI_ENV_PLATFORM !== "ios" ? (
            <button type="button" className="bd-button" disabled={installing} onClick={() => void install(false)}>
              Install from folder…
            </button>
          ) : null}
        </div>
      </div>
      {reasons.length > 0 ? (
        <div className="bd-notice bd-notice--error bd-plugin-errors" role="alert">
          <ul>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="bd-group-label">
        Installed <span className="bd-badge">{plugins.length}</span>
      </div>
      {plugins.length === 0 ? (
        <p className="bd-empty bd-muted">No plugins installed.</p>
      ) : (
        <div className="bd-plugin-list">
          {plugins.map((p) => (
            <div key={`${p.id}@${p.version}`} className="bd-row">
              <div className="bd-row-copy">
                <div className="bd-row-title">{p.name}</div>
                {p.description !== "" ? <p className="bd-muted">{p.description}</p> : null}
                <div className="bd-plugin-meta">
                  <code>{`${p.id} ${p.version}`}</code>
                  <span>{`Handles: ${typesOf(p).join(", ")}`}</span>
                </div>
              </div>
              <div className="bd-actions">
                <button type="button" className="bd-button bd-button--danger" aria-label={`Remove ${p.name}`} onClick={() => void remove(p)}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
