// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import { validateDefinition } from "./definition";

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["lat"],
  properties: {
    lat: { type: "string", maxLength: 8 },
    sources: { type: "array", maxItems: 2, items: { type: "object", additionalProperties: false, properties: { id: { type: "string", pattern: "^[a-z]+$" } } } },
    kind: { enum: ["fill", "line"] },
  },
};

describe("validateDefinition", () => {
  test("no schema: only an absent value passes", () => {
    expect(validateDefinition(undefined, undefined)).toEqual([]);
    expect(validateDefinition({}, undefined)).toEqual([{ path: "", message: "not expected" }]);
  });
  test("a value that matches passes", () => {
    expect(validateDefinition({ lat: "latitude", sources: [{ id: "roads" }], kind: "line" }, schema)).toEqual([]);
  });
  test("reports each problem with its JSON pointer", () => {
    const errors = validateDefinition({ lat: "too long a name", sources: [{ id: "A" }, {}, {}], extra: 1, kind: "dot" }, schema);
    expect(errors).toEqual(expect.arrayContaining([
      { path: "/lat", message: "at most 8 characters" },
      { path: "/sources", message: "at most 2 items" },
      { path: "/sources/0/id", message: "does not match the expected pattern" },
      { path: "/extra", message: "is not a defined key" },
      { path: "/kind", message: "is not one of the allowed values" },
    ]));
    expect(validateDefinition({}, schema)).toEqual([{ path: "/lat", message: "is required" }]);
  });
  test("refuses a keyword it cannot check rather than passing it", () => {
    expect(validateDefinition({}, { type: "object", format: "x" })[0].message).toContain("unsupported keyword");
  });
});
