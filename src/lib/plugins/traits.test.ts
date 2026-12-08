// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { readBinding, type BaseTraits } from "./traits";

const base = { data: 1, widgetData: undefined, definition: {}, params: {}, theme: {}, config: {}, state: null, capabilities: ["bound:symbol"], boundParams: ["symbol"] } as BaseTraits;

// main binds boundParams as a base trait too; a FINOS-valid manifest never names it and reads the bound:<param> capabilities.
test("capabilities is a trait binding and carries bound:<param>", () => {
  expect(readBinding("capabilities", base)).toEqual(["bound:symbol"]);
});
