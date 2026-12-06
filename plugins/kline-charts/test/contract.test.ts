// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, expectTypeOf, it } from "vitest";
import * as host from "../../../src/lib/chartShapes";
import type { CandleChartHandle as HostHandle } from "../../../src/lib/lwChart";
import type { CandlePaint as HostPaint } from "../../../src/lib/liveChartPaint";
import type { CandleColors as HostColors } from "../../../src/lib/types";
import type { UdfBar as HostBar } from "../../../src/lib/udf";
import * as local from "../src/contract";

// src/contract.ts restates the host contract so the package typechecks on its
// own. Here, where the host is in reach, the two must agree.
describe("the add-in's copy of the host contract", () => {
  it("uses the host's card colour tokens", () => {
    expect(local.CARD_BG).toEqual(host.CARD_BG);
    expect(local.TEXT).toEqual(host.TEXT);
    expect(local.GRID).toEqual(host.GRID);
  });

  it("matches the host's types", () => {
    expectTypeOf<local.UdfBar>().toEqualTypeOf<HostBar>();
    expectTypeOf<local.CandlePaint>().toEqualTypeOf<HostPaint>();
    expectTypeOf<local.CandleColors>().toEqualTypeOf<HostColors>();
    expectTypeOf<local.CandleChartHandle>().toEqualTypeOf<HostHandle>();
  });
});
