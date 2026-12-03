// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import { parseSettingsDescription, type SettingsField } from "../settingsForm";
import { MAX_CONFIG_BYTES } from "./limits";
import type { SettingsSchema } from "./manifest";
import { pluginSettingsToForm } from "./settingsTranslate";

function fields(schema: SettingsSchema, defaults: Record<string, unknown>, config: Record<string, unknown>): Record<string, SettingsField> {
  const parsed = parseSettingsDescription(pluginSettingsToForm(schema, defaults, config));
  if (!parsed.ok) throw new Error(`form did not parse: ${JSON.stringify(parsed)}`);
  return Object.fromEntries(parsed.section.fields.map((f) => [f.id, f]));
}

describe("pluginSettingsToForm", () => {
  test("string → text, integer → number, enum → select", () => {
    const form = pluginSettingsToForm(
      { properties: { name: { type: "string", default: "x" }, n: { type: "integer", minimum: 0, maximum: 9 }, mode: { enum: ["a", "b"] } } },
      {},
      { mode: "b" },
    );
    const parsed = parseSettingsDescription(form);
    expect(parsed.ok).toBe(true);
    const f = fields({ properties: { name: { type: "string", default: "x" }, n: { type: "integer", minimum: 0, maximum: 9 }, mode: { enum: ["a", "b"] } } }, {}, { mode: "b" });
    expect(f.name).toMatchObject({ type: "text", value: "x" });
    expect(f.n).toMatchObject({ type: "number", min: 0, max: 9 });
    expect(f.mode).toMatchObject({ type: "select", value: "b", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }] });
  });

  test("title → label, description → help, boolean → boolean", () => {
    const f = fields({ properties: { on: { type: "boolean", title: "Enabled", description: "Turns it on" } } }, {}, {});
    expect(f.on).toMatchObject({ type: "boolean", label: "Enabled", help: "Turns it on", value: false });
  });

  test("config overrides defaults overrides schema default", () => {
    const schema: SettingsSchema = { properties: { a: { type: "string", default: "s" }, b: { type: "string", default: "s" }, c: { type: "string", default: "s" } } };
    const f = fields(schema, { a: "d", b: "d" }, { a: "c" });
    expect([f.a.value, f.b.value, f.c.value]).toEqual(["c", "d", "s"]);
  });

  test("a select value is always one of its options", () => {
    const schema: SettingsSchema = { properties: { m: { enum: [1, 2, 3], default: 9 }, k: { enum: ["x", "y"], default: "y" } } };
    const f = fields(schema, { m: 7 }, { m: "nope", k: 42 });
    // Nothing in the chain is an option: the first enum value; else the first chain value that is.
    expect(f.m.value).toBe(1);
    expect(f.k.value).toBe("y");
    for (const field of [f.m, f.k]) expect(field.options!.some((o) => o.value === field.value)).toBe(true);
  });

  test("a value of the wrong type falls back down the chain and still parses", () => {
    const f = fields({ properties: { n: { type: "number", default: 3 }, t: { type: "string" } } }, {}, { n: "five", t: 7 });
    expect(f.n.value).toBe(3);
    expect(f.t.value).toBe("");
  });

  test("a config over MAX_CONFIG_BYTES is not drawn; the defaults are", () => {
    const f = fields({ properties: { t: { type: "string", default: "s" }, big: { type: "string" } } }, {}, { t: "c", big: "x".repeat(MAX_CONFIG_BYTES) });
    expect(f.t.value).toBe("s");
    expect(f.big.value).toBe("");
  });
});
