// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { readBinding, type BaseTraits } from "./traits";

const base = { data: 1, params: {}, theme: {}, config: {}, state: null, capabilities: ["bound:symbol"], boundParams: ["symbol"] } as BaseTraits;

test("boundParams is not a trait binding; capabilities is", () => {
  expect(readBinding("boundParams", base)).toBeUndefined();
  expect(readBinding("capabilities", base)).toEqual(["bound:symbol"]);
});
