// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BundledDayChartFrame } from "./BundledDayChartFrame";
import { startPluginHost } from "../../lib/plugins/host";
import { readManifest } from "../../lib/plugins/manifest";
import manifest from "../../../plugins/day-charts/plugin.json";

vi.mock("../../lib/plugins/host", () => ({startPluginHost: vi.fn()}));

it("accepts the bundled manifest and sends only quotes when a live price changes", () => {
  expect(readManifest(manifest).ok).toBe(true);
  const handle = { pushTraits:vi.fn(), dispose:vi.fn(), setScheme:vi.fn(), callExport:vi.fn(), sendEvent:vi.fn() };
  vi.mocked(startPluginHost).mockReturnValue(handle);
  const bundle = {entry:"export default {}", css:""};
  const data = {params:{symbol:"AAPL"}, tiles:{}, logos:{AAPL:"data:image/png;base64,QA"},
    quotes:{}, quoteStatus:"live", selectable:true, reorderable:true, colors:{}};
  const onIntent = vi.fn();
  const {rerender} = render(<BundledDayChartFrame bundle={bundle} mode="dark" data={data} onIntent={onIntent}/>);
  const quotes = {AAPL:{price:123, change:1, change_percent:0.82, at:42}};
  rerender(<BundledDayChartFrame bundle={bundle} mode="dark" data={{...data,quotes}} onIntent={onIntent}/>);
  expect(startPluginHost).toHaveBeenCalledTimes(1);
  expect(handle.pushTraits.mock.calls).toEqual([[{quotes}]]);
});
