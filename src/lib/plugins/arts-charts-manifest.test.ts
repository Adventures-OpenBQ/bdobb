// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import { capabilitiesTrait } from "./commands";
import manifestJson from "./arts-charts-2.0.0.plugin.json";
import { readManifest } from "./manifest";
import { buildTraitState, type BaseTraits } from "./traits";

// arts-charts-2.0.0.plugin.json is the manifest only (the bundle is BUSL code, not kept here): refresh it from the
// widget build's staged plugin.json (client/dist/package/arts-charts/2.0.0/) whenever the widget's manifest changes.
const result = readManifest(manifestJson);
if (!result.ok) throw new Error(result.errors.join("\n"));
const [widget, ...rest] = result.plugin.widgets;

describe("the Art's Charts 2.0.0 manifest", () => {
  test("is accepted by the host with one widget", () => {
    expect(result.plugin).toMatchObject({ id: "arts-charts", version: "2.0.0" });
    expect(rest).toEqual([]);
    expect(widget.handles).toEqual([{ type: "arts-charts" }]);
  });

  test("asks only for permissions the host implements", () => {
    // capabilitiesTrait drops the host's UNIMPLEMENTED permissions (core:proxy:call, core:presets, ...).
    expect(capabilitiesTrait(widget.permissions)).toEqual(["core:default", ...widget.permissions].sort());
  });

  test("binds only traits the host serves, and writes only what it declares", () => {
    const base: BaseTraits = { data: {}, widgetData: undefined, definition: {}, params: { symbol: "AAPL" }, theme: {}, config: {}, state: {}, capabilities: [] };
    const { state, writable } = buildTraitState(widget, base);
    const traits = widget.model?.traits ?? {};
    expect(Object.keys(traits).filter((t) => state[t] === undefined)).toEqual([]);
    expect(writable.sort()).toEqual(Object.keys(traits).filter((t) => traits[t].access === "readwrite").sort());
  });
});
