// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "vitest";
import {
  AFM_VERSION,
  COMMAND_ERRORS,
  CommandError,
  MAX_EXPORT_BYTES,
  MAX_GUEST_MESSAGE_BYTES,
  RUNTIME_VERSION,
  SHELL_PORT,
  SHELL_READY,
  approximateSize,
  checkGuestMessage,
} from "./protocol";
import * as limits from "./limits";

const ok = (m: unknown) => checkGuestMessage(m).ok;

describe("constants", () => {
  test("values", () => {
    expect([SHELL_READY, SHELL_PORT, RUNTIME_VERSION, AFM_VERSION]).toEqual([
      "ws-shell-ready",
      "ws-shell-port",
      1,
      "0.11",
    ]);
    expect(MAX_GUEST_MESSAGE_BYTES).toBe(1024 * 1024);
    expect(MAX_EXPORT_BYTES).toBe(25 * 1024 * 1024);
    expect(limits.MAX_STATE_BYTES).toBe(64 * 1024);
    expect(limits.MAX_CONFIG_BYTES).toBe(32 * 1024);
    expect(limits.GUEST_MESSAGE_RATE).toEqual({ perSecond: 100, burst: 200 });
    expect(limits.EXPORT_TIMEOUTS_MS.exportData).toBe(60_000);
    expect(limits.LINK_PROTOCOLS).toEqual(["https:", "mailto:"]);
  });
  test("CommandError carries its code", () => {
    expect(COMMAND_ERRORS).toHaveLength(8);
    const e = new CommandError("too_large", "big");
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe("too_large");
    expect(e.message).toBe("big");
  });
});

describe("checkGuestMessage", () => {
  test("accepts a well-formed hello", () => {
    const r = checkGuestMessage({ t: "hello", runtime: 1, afm: "0.11", canary: [{ name: "sandbox", ok: true }] });
    expect(r.ok).toBe(true);
  });
  test("rejects non-objects and an unknown t", () => {
    expect(ok({ t: "nope" })).toBe(false);
    expect(ok(null)).toBe(false);
    expect(ok("hello")).toBe(false);
    expect(ok([])).toBe(false);
  });
  test("rejects hello with a 17-char afm", () => {
    expect(ok({ t: "hello", runtime: 1, afm: "x".repeat(17), canary: [] })).toBe(false);
  });
  test("hello canary bounds", () => {
    const base = { t: "hello", runtime: 1, afm: "0.11" };
    expect(ok({ ...base, canary: Array(32).fill({ name: "a", ok: true }) })).toBe(true);
    expect(ok({ ...base, canary: Array(33).fill({ name: "a", ok: true }) })).toBe(false);
    expect(ok({ ...base, canary: [{ name: "x".repeat(65), ok: true }] })).toBe(false);
    expect(ok({ ...base, canary: [{ name: "a", ok: true, detail: "d".repeat(301) }] })).toBe(false);
    expect(ok({ ...base, canary: [{ name: "a", ok: true, detail: "d".repeat(300) }] })).toBe(true);
    expect(ok({ ...base, canary: [{ name: "a", ok: "yes" }] })).toBe(false);
    expect(ok({ ...base, runtime: "1", canary: [] })).toBe(false);
  });
  test("loaded", () => {
    expect(ok({ t: "loaded", exports: ["exportData"] })).toBe(true);
    expect(ok({ t: "loaded", exports: Array(17).fill("a") })).toBe(false);
    expect(ok({ t: "loaded", exports: ["x".repeat(65)] })).toBe(false);
    expect(ok({ t: "loaded" })).toBe(false);
  });
  test("error", () => {
    expect(ok({ t: "error", phase: "render", message: "x" })).toBe(true);
    expect(ok({ t: "error", phase: "boot", message: "x" })).toBe(false);
    expect(ok({ t: "error", phase: "load", message: "x".repeat(2001) })).toBe(false);
  });
  test("write", () => {
    expect(ok({ t: "write", traits: { a: 1, b: { c: 2 } } })).toBe(true);
    expect(ok({ t: "write", traits: ["a"] })).toBe(false);
    expect(ok({ t: "write", traits: { ["k".repeat(81)]: 1 } })).toBe(false);
    expect(ok({ t: "write", traits: { ["k".repeat(80)]: 1 } })).toBe(true);
  });
  test("invoke", () => {
    expect(ok({ t: "invoke", id: 0, name: "core:ui:notify", msg: {} })).toBe(true);
    expect(ok({ t: "invoke", id: 0, name: "n", msg: {}, buffers: [new ArrayBuffer(1)] })).toBe(true);
    expect(ok({ t: "invoke", id: 0, name: "core:ui:notify", msg: {}, buffers: Array(9).fill(new ArrayBuffer(1)) })).toBe(false);
    expect(ok({ t: "invoke", id: -1, name: "n", msg: {} })).toBe(false);
    expect(ok({ t: "invoke", id: 1.5, name: "n", msg: {} })).toBe(false);
    expect(ok({ t: "invoke", id: 0, name: "x".repeat(65), msg: {} })).toBe(false);
    expect(ok({ t: "invoke", id: 0, name: "n", msg: {}, buffers: ["no"] })).toBe(false);
  });
  test("export-result", () => {
    expect(ok({ t: "export-result", id: 3, ok: true, value: [1] })).toBe(true);
    expect(ok({ t: "export-result", id: 3, ok: false, error: { name: "E", message: "m" } })).toBe(true);
    expect(ok({ t: "export-result", id: 3, ok: false, error: { name: "E".repeat(65), message: "m" } })).toBe(false);
    expect(ok({ t: "export-result", id: 3, ok: false, error: { name: "E", message: "m".repeat(2001) } })).toBe(false);
    expect(ok({ t: "export-result", id: -1, ok: true })).toBe(false);
    expect(ok({ t: "export-result", id: 1 })).toBe(false);
  });
  test("pong", () => {
    expect(ok({ t: "pong", seq: -2 })).toBe(true);
    expect(ok({ t: "pong", seq: 1.5 })).toBe(false);
  });
  test("csp", () => {
    expect(ok({ t: "csp", directive: "connect-src", origin: "https://x" })).toBe(true);
    expect(ok({ t: "csp", directive: "d".repeat(33), origin: "o" })).toBe(false);
    expect(ok({ t: "csp", directive: "d", origin: "o".repeat(256) })).toBe(false);
  });
  test("log", () => {
    expect(ok({ t: "log", level: "warn", text: "hi" })).toBe(true);
    expect(ok({ t: "log", level: "trace", text: "hi" })).toBe(false);
    expect(ok({ t: "log", level: "info", text: "x".repeat(2001) })).toBe(false);
  });
  test("disposed", () => {
    expect(ok({ t: "disposed" })).toBe(true);
    expect(ok({ t: "disposed", extra: 1 })).toBe(true);
    expect(checkGuestMessage({ t: "pong" }).ok).toBe(false);
  });
  test("accepted message carries only known keys", () => {
    const r = checkGuestMessage({ t: "disposed", extra: 1 });
    expect(r.ok && r.msg).toEqual({ t: "disposed" });
  });
  test("failure gives a reason", () => {
    const r = checkGuestMessage({ t: "nope" });
    expect(!r.ok && r.reason.length).toBeGreaterThan(0);
  });
});

describe("approximateSize", () => {
  test("string is length*2", () => expect(approximateSize("abc")).toBe(6));
  test("primitives are 8", () => {
    expect(approximateSize(1)).toBe(8);
    expect(approximateSize(true)).toBe(8);
    expect(approximateSize(null)).toBe(8);
    expect(approximateSize(undefined)).toBe(8);
  });
  test("object counts keys*2 plus values", () => {
    expect(approximateSize({ ab: "c" })).toBe(4 + 2);
    expect(approximateSize({ a: 1 })).toBe(2 + 8);
  });
  test("ArrayBuffer and views use byteLength", () => {
    expect(approximateSize(new ArrayBuffer(10))).toBe(10);
    expect(approximateSize(new Uint32Array(4))).toBe(16);
    expect(approximateSize(new DataView(new ArrayBuffer(7)))).toBe(7);
  });
  test("Blob uses size", () => expect(approximateSize(new Blob(["hello"]))).toBe(5));
  test("cycles terminate and count once", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(approximateSize(a)).toBe(8);
  });
  test("stops past the limit", () => {
    expect(approximateSize("x".repeat(2_000_000), 100)).toBeGreaterThan(100);
    const wide = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, "xxxxxxxxxx"]));
    expect(approximateSize(wide, 100)).toBeLessThan(approximateSize(wide, 1e9));
  });
});
