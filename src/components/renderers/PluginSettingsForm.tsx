// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
// A plugin widget's settings, saved with the card (card.plugin.config): no service round-trip, unlike SettingsForm.
import { useId, useMemo, useState } from "react";
import type { PluginWidgetDef } from "../../lib/plugins/manifest";
import { pluginSettingsToForm } from "../../lib/plugins/settingsTranslate";
import { parseSettingsDescription } from "../../lib/settingsForm";
import type { DashboardCard } from "../../lib/types";
import { useDashboardStore } from "../../stores/dashboardStore";
import { FieldRow } from "../dialogs/settings/SettingsForm";

const NO_CONFIG: Record<string, unknown> = {};

type Props = { card: DashboardCard; settings: NonNullable<PluginWidgetDef["settings"]> };

export function PluginSettingsForm({ card, settings }: Props) {
  const uid = useId();
  const config = card.plugin?.config ?? NO_CONFIG;
  const parsed = useMemo(() => parseSettingsDescription(pluginSettingsToForm(settings.schema, settings.defaults, config)), [settings, config]);
  // A number's draft is the input's text, saved only once it reads as a number.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  if (!parsed.ok) return <p className="empty-state">This plugin's settings cannot be shown.</p>;

  function save(id: string, value: unknown) {
    setError(null);
    useDashboardStore
      .getState()
      .patchCardField(card.id, "plugin", { config: { ...config, [id]: value } })
      .catch((err: unknown) => setError(`Not saved: ${err instanceof Error ? err.message : String(err)}`));
  }
  return (
    <div className="bd-form">
      {parsed.section.fields.map((field) => {
        const draft = Object.hasOwn(drafts, field.id) ? drafts[field.id] : undefined;
        const bad = draft !== undefined && (draft === "" || !Number.isFinite(Number(draft)));
        return (
          <FieldRow
            key={field.id}
            field={field}
            uid={uid}
            draft={draft}
            error={bad ? "Enter a number." : undefined}
            onChange={(value) => {
              if (field.type !== "number") return save(field.id, value);
              setDrafts((d) => ({ ...d, [field.id]: String(value) }));
              if (value !== "" && Number.isFinite(Number(value))) save(field.id, Number(value));
            }}
          />
        );
      })}
      {error ? (
        <p className="bd-notice bd-notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
