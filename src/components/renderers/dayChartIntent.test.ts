// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from "vitest";
import { validDayOrder } from "./dayChartIntent";

it("accepts only a permutation of the current watchlist including duplicate positions", () => {
  const current = ["AAPL", "MSFT", "AAPL"];
  expect(validDayOrder("MSFT,AAPL,AAPL", current)).toBe(true);
  expect(validDayOrder("MSFT,MSFT,AAPL", current)).toBe(false);
  expect(validDayOrder("MSFT,AAPL", current)).toBe(false);
});
